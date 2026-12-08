// AI module — tokens, snapshot, report ingest, accept flow, notes API, AI_STALE rule (real Postgres).
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db'
import { actionItems, aiAuditLogs, aiRecommendations, aiReports, apiTokens, buckets, noteLinks, notePages, transactions, user } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import type { ApiScope } from '@/domain/enums'
import { GET as notesGet } from '@/app/api/ai/notes/[id]/route'
import { POST as notesAppend } from '@/app/api/ai/notes/[id]/append/route'
import { POST as notesCreate } from '@/app/api/ai/notes/route'
import { GET as notesSearch } from '@/app/api/ai/notes/search/route'
import { GET as reportsGet, POST as reportsPost } from '@/app/api/ai/reports/route'
import { GET as snapshotGet } from '@/app/api/ai/snapshot/route'
import { getAction, listActions } from '@/server/core/inbox'
import { confirmTransaction, createTransaction } from '@/server/core/ledger-write'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { decideInboxItem } from '@/server/dashboard/inbox'
import { makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { onAcceptAiAction } from '../accept'
import { resetRateLimits } from '../http'
import { evaluate } from '../rules'
import { createApiToken, revokeApiToken } from '../tokens'
import { getAiViewsFor } from '../views'

// AI-14: spy on the WATCH contract but keep its real behaviour (stub today, implemented in parallel)
const watchSpy = vi.hoisted(() => ({ apply: null as null | ReturnType<typeof vi.fn> }))
vi.mock('@/server/watch/ai-contract', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/server/watch/ai-contract')>()
  const apply = vi.fn(orig.applyAiWatchlistSignals)
  watchSpy.apply = apply
  return { ...orig, applyAiWatchlistSignals: apply }
})

const t = useTestDb()
const BASE = 'http://localhost:3210'
const today = todayBkk()

beforeEach(() => resetRateLimits())

async function token(userId: string, scopes: ApiScope[] = ['ai:read', 'ai:write', 'notes:read', 'notes:write'], expiresAt: Date | null = null) {
  return (await createApiToken(userId, { name: 'test', scopes, expiresAt })).token
}

const req = (path: string, tok: string | null, init: { method?: string; body?: unknown } = {}) =>
  new Request(`${BASE}${path}`, {
    method: init.method ?? 'GET',
    headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
  })

const params = (id: string) => ({ params: Promise.resolve({ id }) })

/** A user with a tax-fund portfolio (slumping ThaiESG A + peer B), a US portfolio with TSLA and a tax bucket. */
async function setup() {
  const userId = await t.user({ name: 'Somchai Jaidee', email: `somchai.${Math.random().toString(36).slice(2)}@example.com` })
  const tax = await makePortfolio(userId, { type: 'TAX_FUND', name: 'กองลดหย่อน บัญชี 123-4-56789-0' })
  const us = await makePortfolio(userId, { type: 'US_STOCK', name: 'หุ้น US ของ Somchai', currency: 'USD' })
  const bucketPf = await makePortfolio(userId, { type: 'SINKING_FUND', name: 'เงินพักลดหย่อน', trackCash: true })
  const fundA = await makeInstrument({ symbol: `TNZ-ESG-${Math.random().toString(36).slice(2, 6)}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'THAIESG', taxEligible: true })
  const fundB = await makeInstrument({ symbol: `TOP-ESG-${Math.random().toString(36).slice(2, 6)}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'THAIESG', taxEligible: true })
  const tsla = await makeInstrument({ symbol: `TSLA${Math.random().toString(36).slice(2, 5)}`, market: 'US', currency: 'USD', assetClass: 'EQUITY' })
  const etf = await makeInstrument({ market: 'SET', assetClass: 'ETF' })
  const d0 = addDays(today, -400)
  await setPrice(fundA.id, d0, 10)
  await setPrice(fundA.id, addDays(today, -1), 8)
  await setPrice(fundB.id, addDays(today, -1), 12.5)
  await setPrice(tsla.id, d0, 200)
  await setPrice(tsla.id, addDays(today, -1), 250)
  await setPrice(etf.id, d0, 10)
  await setPrice(etf.id, addDays(today, -1), 10)
  await createTransaction(userId, { portfolioId: tax.id, type: 'BUY', tradeDate: d0, instrumentId: fundA.id, quantity: 10000, price: 10 })
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: d0, instrumentId: tsla.id, quantity: 10, price: 200, fxRate: 35 })
  await createTransaction(userId, { portfolioId: bucketPf.id, type: 'DEPOSIT', tradeDate: d0, amount: 50000 })
  await createTransaction(userId, { portfolioId: bucketPf.id, type: 'BUY', tradeDate: d0, instrumentId: etf.id, quantity: 3000, price: 10 })
  const [bucket] = await db
    .insert(buckets)
    .values({ userId, portfolioId: bucketPf.id, name: 'ลดหย่อนปลายปี', purpose: 'TAX_FUND', targetAmount: '60000', dueDate: addDays(today, 40) })
    .returning()
  return { userId, tax, us, bucketPf, bucket: bucket!, fundA, fundB, tsla, etf }
}

function weeklyReport(s: Awaited<ReturnType<typeof setup>>, reportId = '2026-W49-weekly') {
  return {
    report_id: reportId,
    type: 'WEEKLY_PORTFOLIO_REVIEW',
    period: { start: addDays(today, -6), end: today },
    generated_at: new Date().toISOString(),
    summary: ['ตลาดผันผวน', 'กอง ThaiESG แย่กว่ากลุ่ม', 'เงินพักลดหย่อนมีหุ้นมากไป'],
    market_context: 'ตลาดหุ้นไทยลดลง 2%',
    body_markdown: '## รายละเอียด\n\nวิเคราะห์ **ยาว** พร้อมตาราง\n\n| a | b |\n|---|---|\n| 1 | 2 |',
    portfolio_findings: [{ portfolio_ref: 'tax-fund-1', status: 'YELLOW', finding: 'กอง ThaiESG drawdown 20%', metrics: { drawdown_pct: -20 } }],
    holding_findings: [{ symbol: s.tsla.symbol, market: 'US', signal: 'REVIEW_THESIS', finding: 'ยอดขายลด', sources: ['https://example.com/tsla', 'javascript:alert(1)'] }],
    recommendations: [
      { kind: 'SWITCH_FUND', severity: 'NORMAL', target: { from: s.fundA.symbol, to: s.fundB.symbol, amount_thb: 40000 }, rationale: 'แพ้กลุ่ม 6 เดือน', risks: 'ค่าธรรมเนียม', confidence: 0.7, sources: ['https://example.com/a'] },
      { kind: 'REVIEW_THESIS', target: { symbol: s.tsla.symbol }, rationale: 'thesis อาจไม่จริงแล้ว', confidence: 55 },
      { kind: 'MOVE_BUCKET_TO_SAFE', severity: 'CRITICAL', target: { bucket_ref: s.bucket.id }, rationale: 'ครบกำหนดใน 2 เดือน' },
    ],
    disclaimer: 'ข้อมูลประกอบการตัดสินใจ',
  }
}

describe('tokens & bearer auth (SET-01, NFR-03, NFR-04)', () => {
  it('SET-01: stores only the SHA-256, rejects missing / unknown / revoked / expired tokens with 401 and missing scope with 403', async () => {
    const { userId } = await setup()
    const good = await token(userId, ['ai:read'])
    const [row] = await db.select().from(apiTokens).where(eq(apiTokens.userId, userId))
    expect(good.startsWith('ptk_')).toBe(true)
    expect(row!.tokenHash).not.toContain(good)
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/)
    expect(row!.prefix).toBe(good.slice(0, 10))

    expect((await snapshotGet(req('/api/ai/snapshot', null))).status).toBe(401)
    expect((await snapshotGet(req('/api/ai/snapshot', 'ptk_not-a-real-token-at-all'))).status).toBe(401)
    expect((await reportsPost(req('/api/ai/reports', good, { method: 'POST', body: {} }))).status).toBe(403)

    const ok = await snapshotGet(req('/api/ai/snapshot', good))
    expect(ok.status).toBe(200)
    const [used] = await db.select().from(apiTokens).where(eq(apiTokens.id, row!.id))
    expect(used!.lastUsedAt).not.toBeNull()

    const expired = await token(userId, ['ai:read'], new Date(Date.now() - 1000))
    const e = await snapshotGet(req('/api/ai/snapshot', expired))
    expect(e.status).toBe(401)
    expect((await e.json()).code).toBe('TOKEN_EXPIRED')

    await revokeApiToken(userId, row!.id)
    const r = await snapshotGet(req('/api/ai/snapshot', good))
    expect(r.status).toBe(401)
    expect((await r.json()).code).toBe('TOKEN_REVOKED')

    // NFR-04: every recognised call is audited with method, path, status and payload size
    const logs = await db.select().from(aiAuditLogs).where(eq(aiAuditLogs.userId, userId))
    expect(logs.map((l) => l.status).sort()).toEqual([200, 401, 401, 403])
    expect(logs.every((l) => l.path.startsWith('/api/ai/') && l.method)).toBe(true)
    expect(logs.find((l) => l.status === 200)!.payloadBytes).toBeGreaterThan(100)
  })
})

describe('snapshot (AI-01)', () => {
  it('AI-01: contains portfolios, holdings, buckets and tax data but no PII', async () => {
    const s = await setup()
    const tok = await token(s.userId)
    const res = await snapshotGet(req('/api/ai/snapshot', tok))
    const text = await res.text()
    const snap = JSON.parse(text)
    expect(snap.version).toBe(1)
    expect(snap.as_of).toBe(today)
    expect(snap.portfolios.map((p: { ref: string }) => p.ref).sort()).toEqual(['sinking-fund-1', 'tax-fund-1', 'us-stock-1'])
    const taxPf = snap.portfolios.find((p: { ref: string }) => p.ref === 'tax-fund-1')
    expect(taxPf.holdings[0]).toMatchObject({ symbol: s.fundA.symbol, quantity: 10000, avg_cost: 10, price: 8, fund_type: 'THAIESG' })
    expect(taxPf.holdings[0].drawdown_pct).toBeLessThan(0)
    expect(snap.buckets[0]).toMatchObject({ id: s.bucket.id, purpose: 'TAX_FUND', portfolio_ref: 'sinking-fund-1' })
    // no name, no e-mail, no account digits
    const [owner] = await db.select().from(user).where(eq(user.id, s.userId))
    expect(text).not.toContain('Somchai')
    expect(text).not.toContain('Jaidee')
    expect(text).not.toContain(owner!.email)
    expect(text).not.toContain('56789')
    expect(text).not.toMatch(/@example\.com/)
  })

  it('AI-01 / WATCH-03 / TAX-06: carries the rule flags as facts (hygiene_flags, switch_reasons) for Claude to decide on', async () => {
    const s = await setup()
    const snap = await (await snapshotGet(req('/api/ai/snapshot', await token(s.userId)))).json()
    const usPf = snap.portfolios.find((p: { ref: string }) => p.ref === 'us-stock-1')
    // TSLA held > 90 days without a thesis
    expect(usPf.hygiene_flags).toEqual([expect.objectContaining({ type: 'THESIS_STALE', overlap_kind: null, symbols: [s.tsla.symbol] })])
    expect(Object.keys(usPf.hygiene_flags[0]).sort()).toEqual(['overlap_kind', 'reason', 'symbols', 'type'])
    const fund = snap.tax.funds.find((f: { symbol: string }) => f.symbol === s.fundA.symbol)
    expect(fund).toMatchObject({ switch_signal: true, switch_reasons: ['DRAWDOWN'] })
  })
})

describe('report ingest (AI-02, AI-03, AI-12, NOTE-08, BR-N3, BR-N4)', () => {
  it('AI-02: a valid report creates 1 AIReport + one action item per recommendation; re-posting the same report_id creates nothing', async () => {
    const s = await setup()
    const tok = await token(s.userId)
    const body = weeklyReport(s)
    const res = await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body }))
    expect(res.status).toBe(201)
    const out = await res.json()
    expect(out).toMatchObject({ ok: true, status: 'created', recommendations: 3, action_items: 3 })

    const reports = await db.select().from(aiReports).where(eq(aiReports.userId, s.userId))
    expect(reports).toHaveLength(1)
    expect(reports[0]!.payload).toEqual(body) // BR-N3: raw kept as received
    expect(reports[0]!.bodyMarkdown).toContain('## รายละเอียด')
    const ai = await listActions(s.userId, { status: ['OPEN'] })
    const aiItems = ai.filter((a) => a.source === 'AI')
    expect(aiItems).toHaveLength(3)
    const sw = aiItems.find((a) => a.kind === 'SWITCH_FUND')!
    expect(sw.title).toContain(s.fundA.symbol)
    expect(sw.body).toContain('ประเภทเดียวกัน') // TAX-06 cautions
    expect(sw.ref.href).toBe(`/ai/${out.id}#rec-1`)
    expect(sw.ref.portfolioId).toBe(s.tax.id)
    expect(sw.payload).toMatchObject({ confidence: 0.7, sameFundType: true, sources: ['https://example.com/a'] })
    expect(aiItems.find((a) => a.title.includes('ทบทวน'))!.kind).toBe('AI_RECOMMENDATION')
    expect(aiItems.find((a) => a.severity === 'CRITICAL')!.ref.bucketId).toBe(s.bucket.id)

    const recs = await db.select().from(aiRecommendations).where(eq(aiRecommendations.aiReportId, out.id))
    expect(recs).toHaveLength(3)
    const swRec = recs.find((r) => r.kind === 'SWITCH_FUND')!
    expect(swRec.instrumentId).toBe(s.fundA.id)
    expect(Number(swRec.priceAtRec)).toBe(8)
    expect(Number(recs.find((r) => r.kind === 'REVIEW_THESIS')!.confidence)).toBe(0.55)

    // NOTE-08: AI_RESEARCH page under "งานวิจัยจาก Claude / <YYYY-MM>", linked to instruments / portfolios / report
    const [page] = await db.select().from(notePages).where(eq(notePages.aiReportId, out.id))
    expect(page!.type).toBe('AI_RESEARCH')
    expect(out.note_page_id).toBe(page!.id)
    const [folder] = await db.select().from(notePages).where(eq(notePages.id, page!.parentId!))
    expect(folder!.title).toBe(today.slice(0, 7))
    const [root] = await db.select().from(notePages).where(eq(notePages.id, folder!.parentId!))
    expect(root!.title).toBe('งานวิจัยจาก Claude')
    const links = await db.select().from(noteLinks).where(eq(noteLinks.pageId, page!.id))
    const linked = links.map((l) => `${l.entityType}:${l.entityId}`)
    expect(linked).toEqual(expect.arrayContaining([`INSTRUMENT:${s.fundA.id}`, `INSTRUMENT:${s.tsla.id}`, `PORTFOLIO:${s.tax.id}`, `AI_REPORT:${out.id}`]))
    expect(page!.contentText).toContain('แพ้กลุ่ม 6 เดือน')
    expect(page!.contentText).toContain('วิเคราะห์')
    expect(page!.contentText).not.toContain('javascript:')

    // repeat → 200, nothing new (BR-N4)
    const again = await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: { ...body, summary: ['changed'] } }))
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ status: 'duplicate', id: out.id, action_items: 3, note_page_id: page!.id })
    expect(await db.select().from(aiReports).where(eq(aiReports.userId, s.userId))).toHaveLength(1)
    expect((await listActions(s.userId, { status: ['OPEN'] })).filter((a) => a.source === 'AI')).toHaveLength(3)
    expect(await db.select().from(notePages).where(and(eq(notePages.userId, s.userId), eq(notePages.type, 'AI_RESEARCH')))).toHaveLength(1)

    const list = await (await reportsGet(req('/api/ai/reports', tok))).json()
    expect(list.reports).toHaveLength(1)

    // WATCH-03 / TAX-06: pages that show rule flags show Claude's call per instrument
    const views = await getAiViewsFor(s.userId, [
      { instrumentId: s.fundA.id, symbol: s.fundA.symbol },
      { instrumentId: s.fundB.id, symbol: s.fundB.symbol },
      { instrumentId: s.tsla.id, symbol: s.tsla.symbol },
      { instrumentId: s.etf.id, symbol: s.etf.symbol },
    ])
    expect(views.get(s.fundA.id)).toEqual({ action: 'SWITCH', counterpart: s.fundB.symbol, asOf: today, href: `/ai/${out.id}#rec-1` })
    expect(views.get(s.fundB.id)).toMatchObject({ action: 'BUY', counterpart: s.fundA.symbol })
    expect(views.get(s.tsla.id)).toMatchObject({ action: 'REVIEW', href: `/ai/${out.id}#rec-2` })
    expect(views.has(s.etf.id)).toBe(false)
  })

  it('AI-02: 422 when report_id, type or summary is missing; 400 on malformed JSON', async () => {
    const { userId } = await setup()
    const tok = await token(userId)
    for (const body of [{ type: 'AD_HOC', summary: ['x'] }, { report_id: 'a', summary: ['x'] }, { report_id: 'a', type: 'AD_HOC' }, { report_id: 'a', type: 'NOPE', summary: ['x'] }]) {
      const res = await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body }))
      expect(res.status).toBe(422)
    }
    const missing = await (await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: { summary: 'x' } }))).json()
    expect(missing.missing).toEqual(['report_id', 'type'])
    expect((await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: '{bad' }))).status).toBe(400)
    expect(await db.select().from(aiReports).where(eq(aiReports.userId, userId))).toHaveLength(0)
  })
})

describe('watchlist signals (AI-14, WATCH-10)', () => {
  it('AI-14: watchlist_signals are passed to the WATCH contract and the counts are returned; the snapshot has a watchlist section', async () => {
    const s = await setup()
    const tok = await token(s.userId)
    const signals = [{ symbol: s.tsla.symbol, market: 'US', condition_id: 'c-1', met: true, value: 22.4, note: 'P/E ต่ำกว่า 25', sources: ['https://example.com/pe', 'bad'] }]
    const res = await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: { report_id: 'wl-1', type: 'WEEKLY_PORTFOLIO_REVIEW', summary: ['x'], watchlist_signals: signals } }))
    expect(res.status).toBe(201)
    const out = await res.json()
    expect(out.watchlist_signals).toEqual({ applied: expect.any(Number), ignored: expect.any(Array) })
    expect(watchSpy.apply).toHaveBeenCalledWith(s.userId, out.id, [
      { symbol: s.tsla.symbol, market: 'US', condition_id: 'c-1', met: true, value: '22.4', note: 'P/E ต่ำกว่า 25', sources: ['https://example.com/pe'] },
    ])
    // invalid met value → 422
    const bad = await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: { report_id: 'wl-2', type: 'AD_HOC', summary: ['x'], watchlist_signals: [{ symbol: 'X', met: 'yes' }] } }))
    expect(bad.status).toBe(422)
    const snap = await (await snapshotGet(req('/api/ai/snapshot', tok))).json()
    expect(Array.isArray(snap.watchlist)).toBe(true)
  })
})

describe('accept flow (AI-05, BR-08)', () => {
  it('AI-05: accepting SWITCH_FUND drafts a linked SWITCH_OUT / SWITCH_IN pair (PENDING_CONFIRM) and holdings only change after confirm', async () => {
    const s = await setup()
    const tok = await token(s.userId)
    const out = await (await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: weeklyReport(s, 'accept-1') }))).json()
    const sw = (await listActions(s.userId)).find((a) => a.kind === 'SWITCH_FUND' && a.ref.aiReportId === out.id)!

    const res = await decideInboxItem(s.userId, { id: sw.id, decision: 'ACCEPT', note: 'ตกลงสับเปลี่ยน' })
    expect(res.aiDraft).toBe(true)
    expect(res.draftTransactionIds).toHaveLength(2)
    expect((await getAction(s.userId, sw.id)).status).toBe('ACCEPTED')
    const drafts = await db.select().from(transactions).where(eq(transactions.actionItemId, sw.id))
    const outLeg = drafts.find((d) => d.type === 'SWITCH_OUT')!
    const inLeg = drafts.find((d) => d.type === 'SWITCH_IN')!
    expect(drafts.every((d) => d.status === 'PENDING_CONFIRM' && d.source === 'AI_DRAFT' && d.portfolioId === s.tax.id)).toBe(true)
    expect(outLeg.linkGroupId).toBeTruthy()
    expect(inLeg.linkGroupId).toBe(outLeg.linkGroupId)
    // 40,000 THB at NAV 8 → 5,000 units out; 40,000 at NAV 12.5 → 3,200 units in
    expect(Number(outLeg.quantity)).toBe(5000)
    expect(Number(inLeg.quantity)).toBe(3200)

    let v = await computeValuation(s.userId)
    let h = v.portfolios.find((p) => p.id === s.tax.id)!.holdings
    expect(h.map((x) => [x.instrumentId, x.quantity])).toEqual([[s.fundA.id, 10000]])

    // idempotent
    expect((await onAcceptAiAction(s.userId, await getAction(s.userId, sw.id))).draftTransactionIds.sort()).toEqual(res.draftTransactionIds.sort())

    await confirmTransaction(s.userId, inLeg.id)
    v = await computeValuation(s.userId)
    h = v.portfolios.find((p) => p.id === s.tax.id)!.holdings
    expect(Object.fromEntries(h.map((x) => [x.instrumentId, x.quantity]))).toEqual({ [s.fundA.id]: 5000, [s.fundB.id]: 3200 })
  })

  it('AI-05: MOVE_BUCKET_TO_SAFE drafts SELLs of the bucket\'s volatile holdings; REVIEW_THESIS drafts nothing', async () => {
    const s = await setup()
    const tok = await token(s.userId)
    const out = await (await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: weeklyReport(s, 'accept-2') }))).json()
    const items = (await listActions(s.userId)).filter((a) => a.ref.aiReportId === out.id)
    const move = items.find((a) => a.severity === 'CRITICAL')!
    const review = items.find((a) => a.title.includes('ทบทวน'))!
    const m = await decideInboxItem(s.userId, { id: move.id, decision: 'ACCEPT' })
    const sells = await db.select().from(transactions).where(eq(transactions.actionItemId, move.id))
    expect(m.draftTransactionIds).toHaveLength(1)
    expect(sells[0]).toMatchObject({ type: 'SELL', instrumentId: s.etf.id, status: 'PENDING_CONFIRM', portfolioId: s.bucketPf.id })
    expect(Number(sells[0]!.quantity)).toBe(3000)
    const r = await decideInboxItem(s.userId, { id: review.id, decision: 'ACCEPT' })
    expect(r.draftTransactionIds).toEqual([])
  })
})

describe('notes API (AI-11, NOTE-09)', () => {
  it('AI-11: create, append, read and search pages as Markdown with notes:* scopes', async () => {
    const s = await setup()
    const tok = await token(s.userId, ['notes:read', 'notes:write'])
    const readOnly = await token(s.userId, ['notes:read'])
    expect((await notesCreate(req('/api/ai/notes', readOnly, { method: 'POST', body: { title: 'x' } }))).status).toBe(403)
    expect((await notesCreate(req('/api/ai/notes', tok, { method: 'POST', body: { markdown: 'no title' } }))).status).toBe(422)

    const created = await notesCreate(
      req('/api/ai/notes', tok, { method: 'POST', body: { title: 'เจาะลึก TSLA', markdown: '## มุมมอง\n\n- robotaxi ยังไม่ชัด', symbols: [s.tsla.symbol], type: 'research' } }),
    )
    expect(created.status).toBe(201)
    const { id } = await created.json()
    const [page] = await db.select().from(notePages).where(eq(notePages.id, id))
    expect(page!.type).toBe('RESEARCH')

    const app = await notesAppend(req(`/api/ai/notes/${id}/append`, tok, { method: 'POST', body: { markdown: '### อัปเดต\n\nงบออกแล้ว' } }), params(id))
    expect(app.status).toBe(200)

    const got = await (await notesGet(req(`/api/ai/notes/${id}`, tok), params(id))).json()
    expect(got.title).toBe('เจาะลึก TSLA')
    expect(got.markdown).toContain('robotaxi')
    expect(got.markdown).toContain('งบออกแล้ว')
    expect(got.links).toEqual([{ entity_type: 'INSTRUMENT', entity_id: s.tsla.id }])

    const found = await (await notesSearch(req(`/api/ai/notes/search?q=${encodeURIComponent('robotaxi')}`, tok))).json()
    expect(found.results.map((r: { id: string }) => r.id)).toContain(id)
    expect((await notesGet(req('/api/ai/notes/nope', tok), params('nope'))).status).toBe(422)
    expect((await notesGet(req(`/api/ai/notes/${crypto.randomUUID()}`, tok), params(crypto.randomUUID()))).status).toBe(404)
  })
})

describe('AI_STALE rule (AI-10)', () => {
  it('AI-10: warns when an enabled report type is overdue (period + 2 days) and clears once a report arrives', async () => {
    const s = await setup()
    await token(s.userId)
    await db.update(apiTokens).set({ createdAt: new Date(Date.now() - 20 * 86_400_000) }).where(eq(apiTokens.userId, s.userId))
    const ctx = async () => ({ userId: s.userId, today, valuation: await computeValuation(s.userId), settings: await getSettings(s.userId) })
    await evaluate(await ctx())
    let stale = await db.select().from(actionItems).where(and(eq(actionItems.userId, s.userId), eq(actionItems.kind, 'AI_STALE'), eq(actionItems.status, 'OPEN')))
    // weekly (7 + 2 days) is late; the tax review is weekly only in Oct–Dec, monthly (31 + 2) otherwise
    const taxSeason = Number(today.slice(5, 7)) >= 10
    expect(stale.map((a) => a.dedupeKey).sort()).toEqual(
      [...(taxSeason ? ['ai:stale:TAX_FUND_SWITCH_REVIEW:none'] : []), 'ai:stale:WEEKLY_PORTFOLIO_REVIEW:none'].sort(),
    )
    expect(stale.find((a) => a.dedupeKey.includes('WEEKLY'))!.ref.href).toBe('/ai/prompts')

    const tok = await token(s.userId)
    await reportsPost(req('/api/ai/reports', tok, { method: 'POST', body: { report_id: 'w1', type: 'WEEKLY_PORTFOLIO_REVIEW', summary: ['ok'] } }))
    await evaluate(await ctx())
    stale = await db.select().from(actionItems).where(and(eq(actionItems.userId, s.userId), eq(actionItems.kind, 'AI_STALE'), eq(actionItems.status, 'OPEN')))
    expect(stale.map((a) => a.dedupeKey)).toEqual(taxSeason ? ['ai:stale:TAX_FUND_SWITCH_REVIEW:none'] : [])
  })

  it('AI-10: no warning without an active token', async () => {
    const s = await setup()
    await evaluate({ userId: s.userId, today, valuation: await computeValuation(s.userId), settings: await getSettings(s.userId) })
    expect(await db.select().from(actionItems).where(and(eq(actionItems.userId, s.userId), eq(actionItems.kind, 'AI_STALE')))).toHaveLength(0)
  })
})
