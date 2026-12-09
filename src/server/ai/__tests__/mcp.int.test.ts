// AI-16 (proposed) — Portracker as an MCP server for Claude: protocol, scopes, read tools, note / report writes.
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db'
import { actionItems, aiAuditLogs, noteLinks } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import type { ApiScope } from '@/domain/enums'
import { DELETE as mcpDelete, GET as mcpGet, POST as mcpPost } from '@/app/api/mcp/route'
import { createTransaction } from '@/server/core/ledger-write'
import { makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { resetRateLimits } from '../http'
import { createApiToken } from '../tokens'

const t = useTestDb()
const today = todayBkk()
const ALL: ApiScope[] = ['ai:read', 'ai:write', 'notes:read', 'notes:write']

beforeEach(() => resetRateLimits())

async function setup() {
  const userId = await t.user({ name: 'Somchai Jaidee' })
  const us = await makePortfolio(userId, { type: 'US_STOCK', name: 'หุ้น US', currency: 'USD' })
  const nvda = await makeInstrument({ symbol: `NV${Math.random().toString(36).slice(2, 6).toUpperCase()}`, market: 'US', currency: 'USD', assetClass: 'EQUITY' })
  await setPrice(nvda.id, addDays(today, -200), 100)
  await setPrice(nvda.id, addDays(today, -1), 150)
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: addDays(today, -200), instrumentId: nvda.id, quantity: 10, price: 100, fxRate: 35 })
  return { userId, us, nvda }
}

const token = async (userId: string, scopes: ApiScope[] = ALL) => (await createApiToken(userId, { name: 'mcp', scopes, expiresAt: null })).token

let seq = 0
const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: ++seq, method, ...(params === undefined ? {} : { params }) })
const post = (tok: string | null, body: unknown, headers: Record<string, string> = {}) =>
  mcpPost(
    new Request('http://localhost:3210/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...headers },
      body: JSON.stringify(body),
    }),
  )

/** tools/call → the tool's JSON (or the error text when isError). */
async function call(tok: string, name: string, args: unknown): Promise<{ isError: boolean; data: unknown; text: string }> {
  const res = await post(tok, rpc('tools/call', { name, arguments: args }))
  expect(res.status).toBe(200)
  const body = await res.json()
  const text = body.result.content[0].text as string
  const isError = body.result.isError === true
  return { isError, text, data: isError ? null : JSON.parse(text) }
}

describe('MCP protocol (AI-16)', () => {
  it('AI-16: initialize negotiates the version, notifications get 202, GET/DELETE are 405, no token → 401, foreign Origin → 403', async () => {
    const { userId } = await setup()
    const tok = await token(userId)

    const init = await (await post(tok, rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }))).json()
    expect(init.result.protocolVersion).toBe('2025-06-18')
    expect(init.result.capabilities.tools).toBeDefined()
    expect(init.result.serverInfo.name).toBe('portracker')
    expect(init.result.instructions).toContain('create_note')
    const future = await (await post(tok, rpc('initialize', { protocolVersion: '2099-01-01' }))).json()
    expect(future.result.protocolVersion).toBe('2025-11-25')

    const note = await post(tok, { jsonrpc: '2.0', method: 'notifications/initialized' })
    expect(note.status).toBe(202)
    expect(await note.text()).toBe('')

    expect((await post(tok, rpc('ping'))).status).toBe(200)
    expect((await (await post(tok, rpc('nope/method'))).json()).error.code).toBe(-32601)
    expect((await (await post(tok, { hello: 1 })).json()).error.code).toBe(-32600)
    expect((await (await post(tok, rpc('tools/call', { name: 'rm_rf', arguments: {} }))).json()).error.code).toBe(-32602)

    const batch = await (await post(tok, [rpc('ping'), { jsonrpc: '2.0', method: 'notifications/initialized' }, rpc('tools/list')])).json()
    expect(batch).toHaveLength(2)

    expect((await mcpGet()).status).toBe(405)
    expect((await mcpDelete()).status).toBe(405)
    expect((await post(null, rpc('ping'))).status).toBe(401)
    expect((await post(tok, rpc('ping'), { Origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(tok, rpc('ping'), { Origin: 'http://localhost:3210' })).status).toBe(200)

    // NFR-04: the audit log names the tool, not just the URL
    await call(tok, 'list_ai_reports', {})
    const logs = await db.select().from(aiAuditLogs).where(eq(aiAuditLogs.userId, userId))
    expect(logs.some((l) => l.path === '/api/mcp tools/call list_ai_reports')).toBe(true)
  })

  it('AI-16: tools/list shows only the tools the token scopes allow; calling another one is a tool error', async () => {
    const { userId } = await setup()
    const readOnly = await token(userId, ['ai:read'])
    const list = await (await post(readOnly, rpc('tools/list'))).json()
    const names = list.result.tools.map((x: { name: string }) => x.name)
    expect(names).toEqual(['get_portfolio_snapshot', 'get_instrument', 'list_ai_reports', 'get_stock_ideas_context', 'get_goal_context', 'get_open_questions'])
    expect(list.result.tools[1].inputSchema).toMatchObject({ type: 'object', required: ['symbol'] })
    expect(list.result.tools[0].annotations.readOnlyHint).toBe(true)

    const all = await (await post(await token(userId), rpc('tools/list'))).json()
    expect(all.result.tools).toHaveLength(12) // + AI-18: get_open_questions, answer_questions

    const denied = await call(readOnly, 'create_note', { title: 'x', markdown: 'y' })
    expect(denied.isError).toBe(true)
    expect(denied.text).toContain('notes:write')
  })
})

describe('MCP read tools (AI-16, AI-01)', () => {
  it('AI-16: get_portfolio_snapshot filters by section and portfolio; get_instrument returns the position, trades and linked notes', async () => {
    const s = await setup()
    const tok = await token(s.userId)

    const snap = (await call(tok, 'get_portfolio_snapshot', { sections: ['totals'] })).data as Record<string, unknown>
    expect(snap.totals).toBeDefined()
    expect(snap.portfolios).toBeUndefined()
    expect(snap.as_of).toBe(today)
    const one = (await call(tok, 'get_portfolio_snapshot', { portfolio: s.us.id, sections: ['portfolios'] })).data as { portfolios: { id: string }[] }
    expect(one.portfolios.map((p) => p.id)).toEqual([s.us.id])
    expect((await call(tok, 'get_portfolio_snapshot', { portfolio: 'nope-1' })).isError).toBe(true)
    expect(JSON.stringify(snap)).not.toContain('Somchai')

    const bad = await call(tok, 'get_instrument', {})
    expect(bad.isError).toBe(true)
    expect(bad.text).toContain('symbol')
    const missing = await call(tok, 'get_instrument', { symbol: 'ZZZ-NOT-THERE' })
    expect(missing.isError).toBe(true)
    expect(missing.text).toContain('NOT_FOUND')

    const ins = (await call(tok, 'get_instrument', { symbol: s.nvda.symbol.toLowerCase() })).data as {
      instrument: { id: string; symbol: string }
      app_path: string
      positions: { portfolio_ref: string; quantity: number }[]
      trades: { side: string; quantity: number }[]
      notes: unknown[]
    }
    expect(ins.instrument.id).toBe(s.nvda.id)
    expect(ins.app_path).toBe(`/instruments/${s.nvda.id}`)
    expect(ins.positions).toHaveLength(1)
    expect(ins.positions[0]!.quantity).toBe(10)
    expect(ins.trades).toEqual([expect.objectContaining({ side: 'BUY', quantity: 10 })])
    expect(ins.notes).toEqual([])

    const noNotes = (await call(await token(s.userId, ['ai:read']), 'get_instrument', { symbol: s.nvda.symbol })).data as { notes: unknown }
    expect(noNotes.notes).toBe('needs notes:read')
  })
})

describe('MCP stock ideas (AI-16, IDEA-06, IDEA-08)', () => {
  it('IDEA-08 / IDEA-06: get_stock_ideas_context returns lens facts; submit_report with type STOCK_IDEAS stores the ideas', async () => {
    const s = await setup()
    const tok = await token(s.userId)
    const ctx = await call(tok, 'get_stock_ideas_context', {})
    expect(ctx.isError).toBe(false)
    const data = ctx.data as { version: number; universe: { symbol: string; lenses: Record<string, unknown> }[]; exclude: string[] }
    expect(data.version).toBe(2)
    expect(data.universe.map((u) => u.symbol)).toEqual([s.nvda.symbol])
    expect(Object.keys(data.universe[0]!.lenses)).toContain('MOMENTUM')
    expect(data.exclude).toEqual([`US:${s.nvda.symbol}`])

    const sent = await call(tok, 'submit_report', {
      report: { report_id: 'mcp-ideas-1', type: 'STOCK_IDEAS', summary: ['a', 'b', 'c'], ideas: [{ symbol: 'COST', market: 'US', headline: 'โตสม่ำเสมอ' }, { symbol: s.nvda.symbol, headline: 'ถืออยู่แล้ว' }] },
    })
    expect(sent.isError).toBe(false)
    expect(sent.data).toMatchObject({ status: 'created', ideas: { stored: 1, ignored: [{ symbol: s.nvda.symbol, reason: 'ALREADY_KNOWN' }] } })
  })
})

describe('MCP write tools (AI-16, AI-11, AI-02)', () => {
  it('AI-16: create_note with symbols lands on the instrument page; search_notes by symbol finds it; append_to_note adds to it', async () => {
    const s = await setup()
    const tok = await token(s.userId)

    const created = await call(tok, 'create_note', { title: `${s.nvda.symbol} — คำถามเฉพาะกิจ`, markdown: '## สรุป\n\n- งบโตดี', symbols: [s.nvda.symbol] })
    expect(created.isError).toBe(false)
    const { id } = created.data as { id: string; app_path: string }
    const links = await db.select().from(noteLinks).where(eq(noteLinks.pageId, id))
    expect(links).toEqual([expect.objectContaining({ entityType: 'INSTRUMENT', entityId: s.nvda.id })])

    const ins = (await call(tok, 'get_instrument', { symbol: s.nvda.symbol })).data as { notes: { id: string }[] }
    expect(ins.notes.map((n) => n.id)).toEqual([id])

    await call(tok, 'create_note', { title: 'อื่น ๆ', markdown: 'ไม่เกี่ยว' })
    const found = (await call(tok, 'search_notes', { symbol: s.nvda.symbol })).data as { id: string }[]
    expect(found.map((r) => r.id)).toEqual([id])

    expect((await call(tok, 'append_to_note', { note_id: id, markdown: '## อัปเดต\n\nราคาแตะเป้า' })).isError).toBe(false)
    const read = (await call(tok, 'read_note', { note_id: id })).data as { markdown: string }
    expect(read.markdown).toContain('งบโตดี')
    expect(read.markdown).toContain('ราคาแตะเป้า')
    expect((await call(tok, 'read_note', { note_id: 'nope' })).isError).toBe(true)
  })

  it('AI-16 / AI-02: submit_report ingests an AD_HOC report — recommendation → inbox item, duplicate report_id creates nothing', async () => {
    const s = await setup()
    const tok = await token(s.userId)
    const report = {
      report_id: `adhoc-${s.nvda.symbol}`,
      type: 'AD_HOC',
      summary: ['NVDA หนักเกินแผน', 'ควรขายออกบางส่วน'],
      recommendations: [{ kind: 'TRIM', target: { symbol: s.nvda.symbol, pct: 20 }, rationale: 'น้ำหนักเกินเพดาน', confidence: 0.6 }],
    }
    const first = await call(tok, 'submit_report', { report })
    expect(first.data).toMatchObject({ ok: true, status: 'created', recommendations: 1, action_items: 1 })
    const again = await call(tok, 'submit_report', { report })
    expect(again.data).toMatchObject({ status: 'duplicate' })
    const items = await db.select().from(actionItems).where(eq(actionItems.userId, s.userId))
    expect(items.filter((i) => i.source === 'AI')).toHaveLength(1)

    const invalid = await call(tok, 'submit_report', { report: { report_id: 'x', type: 'AD_HOC' } })
    expect(invalid.isError).toBe(true)
  })
})
