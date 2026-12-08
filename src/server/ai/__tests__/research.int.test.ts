// AI-15 (proposed) — daily asset research, follow-ups, allocation review and look-through concentration (real Postgres).
import { and, eq, like } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db'
import { actionItems, aiAssetAnalyses, aiFollowUps, aiRecommendations, aiReports, userSettings } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import { POST as reportsPost } from '@/app/api/ai/reports/route'
import { GET as promptGet } from '@/app/api/ai/prompt/route'
import { GET as queueGet } from '@/app/api/ai/research-queue/route'
import { POST as runsPost } from '@/app/api/ai/runs/route'
import { GET as snapshotGet } from '@/app/api/ai/snapshot/route'
import { createTransaction } from '@/server/core/ledger-write'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { evaluate as evaluateWatch } from '@/server/watch/rules'
import { makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { expireFollowUps, listPendingRequests, requestResearchNow } from '../followups'
import { resetRateLimits } from '../http'
import { getInstrumentAnalysis, listAssetRows, saveInstrumentInstruction, saveResearchSettings } from '../research'
import { evaluate as evaluateAi } from '../rules'
import { getAiStatus } from '../status'
import { createApiToken } from '../tokens'

const t = useTestDb()
const BASE = 'http://localhost:3210'
const today = todayBkk()
const rnd = () => Math.random().toString(36).slice(2, 6).toUpperCase()

beforeEach(() => resetRateLimits())

const req = (path: string, tok: string, body?: unknown) =>
  new Request(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

/** US portfolio: NVDA (large) + QQQ; tax portfolio: ThaiESG fund A (+ peer B not held); cash-like MMF. */
async function setup() {
  const userId = await t.user()
  const tok = (await createApiToken(userId, { name: 't', scopes: ['ai:read', 'ai:write'], expiresAt: null })).token
  const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
  const tax = await makePortfolio(userId, { type: 'TAX_FUND' })
  const nvda = await makeInstrument({ symbol: `NV${rnd()}`, market: 'US', currency: 'USD', assetClass: 'EQUITY', sector: 'Technology' })
  const qqq = await makeInstrument({ symbol: `QQ${rnd()}`, market: 'US', currency: 'USD', assetClass: 'ETF' })
  const fundA = await makeInstrument({ symbol: `ESGA-${rnd()}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'THAIESG', taxEligible: true })
  const fundB = await makeInstrument({ symbol: `ESGB-${rnd()}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'THAIESG', taxEligible: true })
  const mmf = await makeInstrument({ symbol: `MMF-${rnd()}`, market: 'TH_FUND', assetClass: 'MONEY_MARKET' })
  const d0 = addDays(today, -200)
  await setFx(d0, 35)
  await setFx(addDays(today, -1), 35)
  for (const [ins, p] of [[nvda, 100], [qqq, 100], [fundA, 10], [fundB, 10], [mmf, 10]] as const) {
    await setPrice(ins.id, d0, p)
    await setPrice(ins.id, addDays(today, -1), p)
  }
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: d0, instrumentId: nvda.id, quantity: 60, price: 100, fxRate: 35 }) // 210k THB
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: d0, instrumentId: qqq.id, quantity: 40, price: 100, fxRate: 35 }) // 140k
  await createTransaction(userId, { portfolioId: tax.id, type: 'BUY', tradeDate: d0, instrumentId: fundA.id, quantity: 10000, price: 10 }) // 100k
  await createTransaction(userId, { portfolioId: tax.id, type: 'BUY', tradeDate: d0, instrumentId: mmf.id, quantity: 5000, price: 10 }) // 50k
  return { userId, tok, us, tax, nvda, qqq, fundA, fundB, mmf }
}

type S = Awaited<ReturnType<typeof setup>>

const daily = (id: string, end: string, analyses: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
  report_id: id,
  type: 'DAILY_ASSET_RESEARCH',
  period: { start: end, end },
  summary: ['สรุปวันนี้'],
  asset_analyses: analyses,
  ...extra,
})

const post = async (s: S, body: unknown) => {
  const res = await reportsPost(req('/api/ai/reports', s.tok, body))
  return { status: res.status, json: await res.json() }
}

const queue = async (s: S) => (await (await queueGet(req('/api/ai/research-queue', s.tok))).json())

describe('research queue (AI-15)', () => {
  it('AI-15: lists researchable holdings (not cash-like) with depth, frameworks and per-instrument instructions; FULL is capped', async () => {
    const s = await setup()
    await saveResearchSettings(s.userId, { frameworks: { STOCK: 'กรอบของฉัน: ดู moat ก่อน' }, includeWatchlist: false })
    await saveInstrumentInstruction(s.userId, s.nvda.id, 'สนใจเรื่อง supply chain ไต้หวันเป็นพิเศษ')
    let q = await queue(s)
    expect(q.ok).toBe(true)
    expect(q.items.map((i: { symbol: string }) => i.symbol).sort()).toEqual([s.nvda.symbol, s.qqq.symbol, s.fundA.symbol].sort())
    expect(q.items.every((i: { depth: string }) => i.depth === 'FULL')).toBe(true) // never analysed, 3 ≤ 5
    const nv = q.items.find((i: { symbol: string }) => i.symbol === s.nvda.symbol)
    expect(nv).toMatchObject({ kind: 'STOCK', source: 'HOLDING', portfolio_refs: ['us-stock-1'], instructions: 'สนใจเรื่อง supply chain ไต้หวันเป็นพิเศษ', last_action: null })
    expect(q.items.find((i: { symbol: string }) => i.symbol === s.fundA.symbol).kind).toBe('FUND')
    expect(q.frameworks.STOCK).toBe('กรอบของฉัน: ดู moat ก่อน')
    expect(q.frameworks.FUND).toMatch(/AIMC/)

    await saveResearchSettings(s.userId, { maxFullPerRun: 1 })
    q = await queue(s)
    expect(q.items.filter((i: { depth: string }) => i.depth === 'FULL').map((i: { symbol: string }) => i.symbol)).toEqual([s.nvda.symbol]) // largest weight first
  })
})

describe('daily asset research ingest (AI-15, AI-05)', () => {
  it('AI-15: one row per instrument per day; an action change raises one inbox item (no repeat); no daily note page; NEWS keeps the last FULL top-down', async () => {
    const s = await setup()
    const d2 = addDays(today, -2)
    const d1 = addDays(today, -1)

    const r1 = await post(
      s,
      daily(`${d2}-daily`, d2, [
        { symbol: s.nvda.symbol, kind: 'STOCK', depth: 'FULL', action: 'HOLD', headline: 'ถือต่อ', top_down: { stage: 'GROWTH', flow: 'INFLOW', position: 'LEADER', valuation_vs_peers: 'EXPENSIVE', peers: [{ symbol: 'AMD', pe: 100 }] } },
        { symbol: s.qqq.symbol, kind: 'ETF', depth: 'FULL', action: 'HOLD', headline: 'ถือ', composition: { top_holdings: [{ symbol: s.nvda.symbol, weight_pct: 10 }] } },
        { symbol: 'UNKNOWN-XYZ', action: 'HOLD', headline: 'x' },
      ]),
    )
    expect(r1.status).toBe(201)
    expect(r1.json.assets).toMatchObject({ stored: 2, changed: 0 })
    expect(r1.json.assets.ignored).toEqual([{ symbol: 'UNKNOWN-XYZ', reason: expect.any(String) }])
    expect(r1.json.note_page_id).toBeNull()
    expect(r1.json.action_items).toBe(0)

    const r2 = await post(s, daily(`${d1}-daily`, d1, [{ symbol: s.nvda.symbol, depth: 'NEWS', action: 'trim', pct: 20, conviction: 4, headline: 'ราคาแพงเกินพื้นฐาน ลดน้ำหนัก 20%' }]))
    expect(r2.json.assets).toMatchObject({ stored: 1, changed: 1 })
    const items = await db.select().from(actionItems).where(and(eq(actionItems.userId, s.userId), eq(actionItems.source, 'AI')))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'AI_RECOMMENDATION', status: 'OPEN' })
    expect(items[0]!.ref?.href).toBe(`/instruments/${s.nvda.id}`)
    expect(items[0]!.body).toContain('เปลี่ยนจาก "ถือต่อ" เป็น "ลดน้ำหนัก"')
    const [rec] = await db.select().from(aiRecommendations).where(eq(aiRecommendations.actionItemId, items[0]!.id))
    expect(rec).toMatchObject({ kind: 'TRIM', instrumentId: s.nvda.id })
    expect(rec!.target).toMatchObject({ pct: 20 })

    // same day re-run with another report_id, and the next day with the same advice → nothing new
    const r3 = await post(s, daily(`${d1}-daily-rerun`, d1, [{ symbol: s.nvda.symbol, action: 'TRIM', pct: 20, headline: 'ยังควรลด' }]))
    expect(r3.json.assets.changed).toBe(0)
    const r4 = await post(s, daily(`${today}-daily`, today, [{ symbol: s.nvda.symbol, action: 'TRIM', headline: 'ยังควรลด' }]))
    expect(r4.json.assets.changed).toBe(0)
    expect(await db.select().from(actionItems).where(and(eq(actionItems.userId, s.userId), eq(actionItems.source, 'AI')))).toHaveLength(1)
    expect(await db.select().from(aiAssetAnalyses).where(eq(aiAssetAnalyses.instrumentId, s.nvda.id))).toHaveLength(3)

    const view = await getInstrumentAnalysis(s.userId, s.nvda.id)
    expect(view.latest).toMatchObject({ asOf: today, depth: 'NEWS', action: 'TRIM', prevAction: 'TRIM' })
    expect(view.lastFull).toMatchObject({ asOf: d2, topDown: { stage: 'GROWTH', position: 'LEADER' } })
    expect(view.history.map((h) => h.action)).toEqual(['TRIM', 'TRIM', 'HOLD'])

    const { rows } = await listAssetRows(s.userId)
    const row = rows.find((r) => r.instrumentId === s.nvda.id)!
    expect(row.latest?.action).toBe('TRIM')
    expect(row.lastFull?.asOf).toBe(d2)
    expect(rows.find((r) => r.instrumentId === s.fundA.id)?.latest).toBeNull()

    // queue: NVDA got a FULL 2 days ago → NEWS today; last action is carried
    const q = await queue(s)
    expect(q.items.find((i: { symbol: string }) => i.symbol === s.nvda.symbol)).toMatchObject({ depth: 'NEWS', last_action: 'TRIM', last_full_date: d2 })

    // the daily report notifies only for changes and has no note page
    const [stored] = await db.select().from(aiReports).where(and(eq(aiReports.userId, s.userId), eq(aiReports.reportId, `${d1}-daily`)))
    expect(stored!.notePageId).toBeNull()
  })
})

describe('follow-ups (AI-15)', () => {
  it('AI-15: created from a report (idempotent key, no past dates), due ones force a FULL check, answered with DONE / RESCHEDULE, expired after 14 days', async () => {
    const s = await setup()
    await saveResearchSettings(s.userId, { maxFullPerRun: 0 })
    const r = await post(s, {
      report_id: 'w1',
      type: 'WEEKLY_PORTFOLIO_REVIEW',
      summary: ['s'],
      follow_ups: [
        { key: 'nv-earn', symbol: s.nvda.symbol, due_date: today, task: 'เช็คงบไตรมาส', check_depth: 'FULL' },
        { key: 'fed', due_date: addDays(today, 10), task: 'ดูผลประชุม FOMC' },
        { key: 'old', due_date: addDays(today, -1), task: 'อดีต' },
        { symbol: 'NOPE', due_date: today, task: 'ไม่รู้จัก' },
      ],
    })
    expect(r.json.follow_ups).toMatchObject({ created: 2, resolved: 0 })
    expect(r.json.follow_ups.ignored).toHaveLength(2)

    // same key again: refreshed, not duplicated
    await post(s, { report_id: 'w2', type: 'AD_HOC', summary: ['s'], follow_ups: [{ key: 'fed', due_date: addDays(today, 12), task: 'ดูผลประชุม FOMC (เลื่อน)' }] })
    const rows = await db.select().from(aiFollowUps).where(eq(aiFollowUps.userId, s.userId))
    expect(rows).toHaveLength(2)
    expect(rows.find((x) => x.key === 'fed')).toMatchObject({ dueDate: addDays(today, 12), task: 'ดูผลประชุม FOMC (เลื่อน)' })

    const q = await queue(s)
    const nv = q.items.find((i: { symbol: string }) => i.symbol === s.nvda.symbol)
    expect(nv.depth).toBe('FULL') // forced although maxFullPerRun = 0
    expect(nv.follow_ups_due).toEqual([{ id: expect.any(String), due_date: today, task: 'เช็คงบไตรมาส', check_depth: 'FULL' }])
    expect(q.items.find((i: { symbol: string }) => i.symbol === s.qqq.symbol).depth).toBe('NEWS')
    expect(q.open_follow_ups).toHaveLength(2)

    const nvId = nv.follow_ups_due[0].id
    const done = await post(s, daily(`${today}-d`, today, [], { follow_up_results: [{ id: nvId, status: 'DONE', result: 'รายได้โต 60%' }, { id: 'fed', status: 'RESCHEDULE', new_due_date: addDays(today, 20) }, { id: 'nothing', status: 'DONE' }] }))
    expect(done.json.follow_ups).toMatchObject({ resolved: 2 })
    expect(done.json.follow_ups.ignored).toHaveLength(1)
    const after = await db.select().from(aiFollowUps).where(eq(aiFollowUps.userId, s.userId))
    expect(after.find((x) => x.key === 'nv-earn')).toMatchObject({ status: 'DONE', result: 'รายได้โต 60%' })
    expect(after.find((x) => x.key === 'fed')).toMatchObject({ status: 'OPEN', dueDate: addDays(today, 20) })

    // a closed key is not resurrected
    await post(s, { report_id: 'w3', type: 'AD_HOC', summary: ['s'], follow_ups: [{ key: 'nv-earn', symbol: s.nvda.symbol, due_date: addDays(today, 3), task: 'อีกครั้ง' }] })
    expect((await db.select().from(aiFollowUps).where(eq(aiFollowUps.key, 'nv-earn')))[0]!.status).toBe('DONE')

    await db.insert(aiFollowUps).values({ userId: s.userId, dueDate: addDays(today, -15), task: 'ลืมเช็ค' })
    expect(await expireFollowUps(s.userId, today)).toBe(1)
  })
})

describe('allocation review & concentration (AI-15, WATCH-04)', () => {
  it('AI-15: NOW rotations become recommendations (same-type tax funds → SWITCH_FUND), PREPARE ones become follow-ups', async () => {
    const s = await setup()
    const r = await post(s, {
      report_id: 'w-alloc',
      type: 'WEEKLY_PORTFOLIO_REVIEW',
      summary: ['s'],
      allocation_review: {
        levels: [{ level: 'TOTAL', verdict: 'YELLOW', headline: 'เทคเยอะไป' }],
        rotation_plan: [
          { from: { symbol: s.fundA.symbol }, to: { symbol: s.fundB.symbol }, amount_thb: 40000, reason: 'แพ้กลุ่ม', priority: 'NOW' },
          { from: { symbol: s.nvda.symbol, portfolio_ref: 'us-stock-1' }, to: { symbol: s.qqq.symbol }, amount_thb: 30000, reason: 'ลดกระจุก', priority: 'NOW' },
          { from: { symbol: s.nvda.symbol }, to: { category: 'ETF ทั้งตลาด' }, reason: 'เตรียมไว้', priority: 'PREPARE', trigger: 'NVDA เกิน 25%' },
        ],
      },
    })
    expect(r.status).toBe(201)
    expect(r.json.recommendations).toBe(2)
    const recs = await db.select().from(aiRecommendations).where(eq(aiRecommendations.aiReportId, r.json.id))
    expect(recs.map((x) => x.kind).sort()).toEqual(['REBALANCE', 'SWITCH_FUND'])
    expect(recs.find((x) => x.kind === 'SWITCH_FUND')!.target).toMatchObject({ from: s.fundA.symbol, to: s.fundB.symbol, amount_thb: 40000 })
    const [f] = await db.select().from(aiFollowUps).where(and(eq(aiFollowUps.userId, s.userId), like(aiFollowUps.key, 'rotation:%')))
    expect(f).toMatchObject({ instrumentId: s.nvda.id, dueDate: addDays(today, 7) })
    expect(f!.task).toContain('NVDA เกิน 25%')
  })

  it('WATCH-04: look-through concentration raises a CONCENTRATION card over the threshold and expires it when the line moves', async () => {
    const s = await setup()
    // QQQ holds 50 % NVDA → NVDA = (210k + 70k) / 500k = 56 % of everything
    await post(s, daily(`${today}-comp`, today, [{ symbol: s.qqq.symbol, kind: 'ETF', depth: 'FULL', action: 'HOLD', headline: 'ถือ', composition: { top_holdings: [{ symbol: s.nvda.symbol, weight_pct: 50 }], countries: [{ key: 'US', weight_pct: 100 }] } }]))
    const ctx = async () => {
      const valuation = await computeValuation(s.userId)
      return { userId: s.userId, today, valuation, settings: await getSettings(s.userId) }
    }
    await evaluateWatch(await ctx())
    const cards = await db.select().from(actionItems).where(and(eq(actionItems.userId, s.userId), eq(actionItems.kind, 'CONCENTRATION')))
    const nv = cards.find((c) => c.dedupeKey === `concentration:SINGLE_NAME:${s.nvda.symbol.toUpperCase()}`)
    expect(nv).toBeDefined()
    expect(nv!.status).toBe('OPEN')
    expect(nv!.title).toContain('56')
    expect(nv!.body).toContain(`อยู่ใน ${s.qqq.symbol}`)

    await db.update(userSettings).set({ thresholds: { maxSingleNamePct: 80, maxSectorPct: 100, maxCountryPct: 100, maxCurrencyPct: 100 } }).where(eq(userSettings.userId, s.userId))
    await evaluateWatch(await ctx())
    const [again] = await db.select().from(actionItems).where(eq(actionItems.id, nv!.id))
    expect(again!.status).toBe('EXPIRED')
  })

  it('AI-01/AI-15: the snapshot carries exposures (look-through), open follow-ups and the portfolio framework', async () => {
    const s = await setup()
    await post(s, { report_id: 'fu', type: 'AD_HOC', summary: ['s'], follow_ups: [{ key: 'k', due_date: today, task: 'เช็คข่าว' }] })
    const snap = await (await snapshotGet(req('/api/ai/snapshot', s.tok))).json()
    expect(snap.follow_ups).toEqual([expect.objectContaining({ key: 'k', due: true, task: 'เช็คข่าว', check_depth: 'NEWS' })])
    expect(snap.exposures.levels[0]).toMatchObject({ level: 'TOTAL', portfolio_ref: null })
    expect(snap.exposures.levels.map((l: { portfolio_ref: string | null }) => l.portfolio_ref)).toEqual([null, 'us-stock-1', 'tax-fund-1'])
    expect(snap.exposures.thresholds).toMatchObject({ max_single_name_pct: 15 })
    expect(snap.exposures.unknown_composition.map((u: { symbol: string }) => u.symbol).sort()).toEqual([s.fundA.symbol, s.qqq.symbol].sort())
    expect(snap.allocation_framework).toMatch(/ทีละชั้น/)
  })
})

describe('AI-17 (proposed): "ขอให้ AI วิเคราะห์" request queue + run status', () => {
  it('AI-17: a request is idempotent per instrument per day, shows in the cheap pending check and the requested-only queue, and is closed by the report', async () => {
    const s = await setup()
    // fundB is neither held nor followed — asking about it is enough to get it researched
    const first = await requestResearchNow(s.userId, { instrumentId: s.fundB.id, question: 'ค่าธรรมเนียมเทียบกองเดิมเป็นอย่างไร' })
    const again = await requestResearchNow(s.userId, { instrumentId: s.fundB.id })
    expect(again.id).toBe(first.id)
    expect(first).toMatchObject({ createdBy: 'USER', checkDepth: 'FULL', dueDate: today, status: 'OPEN' })
    expect(first.task).toContain('ค่าธรรมเนียมเทียบกองเดิมเป็นอย่างไร')
    await requestResearchNow(s.userId, { instrumentId: null, question: 'ดอกเบี้ยสหรัฐกระทบพอร์ตฉันแค่ไหน' })
    await expect(requestResearchNow(s.userId, { instrumentId: null })).rejects.toMatchObject({ code: 'VALIDATION' })

    const pending = await (await queueGet(req('/api/ai/research-queue?pending=1', s.tok))).json()
    expect(pending).toMatchObject({ ok: true, pending: 2, symbols: [s.fundB.symbol] })

    const only = await (await queueGet(req('/api/ai/research-queue?only=requested', s.tok))).json()
    expect(only.items.map((i: { symbol: string }) => i.symbol)).toEqual([s.fundB.symbol])
    expect(only.items[0]).toMatchObject({ source: 'REQUEST', requested: true, depth: 'FULL' })
    expect(only.items[0].follow_ups_due.map((f: { id: string }) => f.id)).toEqual([first.id])
    expect(only.general_follow_ups_due).toHaveLength(1)
    // the morning queue also carries it, marked, next to everything else
    const full = await (await queueGet(req('/api/ai/research-queue', s.tok))).json()
    expect(full.items.find((i: { symbol: string }) => i.symbol === s.fundB.symbol)).toMatchObject({ requested: true })
    expect(full.items.length).toBeGreaterThan(1)
    expect((await listAssetRows(s.userId)).rows.find((r) => r.instrumentId === s.fundB.id)).toMatchObject({ source: 'REQUEST', requested: true })

    const prompt = await (await promptGet(req('/api/ai/prompt?type=DAILY_ASSET_RESEARCH&only=requested', s.tok))).json()
    expect(prompt.prompt).toContain('/api/ai/research-queue?only=requested')

    const res = await post(
      s,
      daily(`${today}-ask-1430`, today, [{ symbol: s.fundB.symbol, market: 'TH_FUND', kind: 'FUND', depth: 'FULL', action: 'WATCH', headline: 'ค่าธรรมเนียมต่ำกว่ากองเดิม' }], {
        follow_up_results: [{ id: first.id, status: 'DONE', result: 'ค่าธรรมเนียม 1.1% ต่ำกว่ากองเดิม 0.7 จุด' }],
      }),
    )
    expect(res.status).toBe(201)
    expect((await listPendingRequests(s.userId)).map((f) => f.instrumentId)).toEqual([null])
    expect((await getInstrumentAnalysis(s.userId, s.fundB.id)).latest).toMatchObject({ action: 'WATCH', depth: 'FULL' })
    // asking again later the same day reopens the same request instead of failing on the key
    const reopened = await requestResearchNow(s.userId, { instrumentId: s.fundB.id })
    expect(reopened).toMatchObject({ id: first.id, status: 'OPEN', result: null })
  })

  it('AI-10/AI-17: the runner reports its runs — status moves NO_TOKEN → WAITING_REPORT → OK, and a failed run raises an inbox item that a later good run clears', async () => {
    const fresh = await t.user()
    expect((await getAiStatus(fresh)).stage).toBe('NO_TOKEN')

    const s = await setup()
    expect((await getAiStatus(s.userId)).stage).toBe('WAITING_CALL')
    const run = async (body: unknown) => {
      const res = await runsPost(req('/api/ai/runs', s.tok, body))
      return { status: res.status, json: await res.json() }
    }
    expect((await run({ status: 'STARTED', type: 'NOPE' })).status).toBe(422)
    const started = await run({ status: 'STARTED', type: 'ON_DEMAND' })
    expect(started.status).toBe(201)
    let st = await getAiStatus(s.userId)
    expect(st).toMatchObject({ stage: 'WAITING_REPORT', runnerSeen: true, running: { type: 'ON_DEMAND', status: 'RUNNING' } })

    expect((await run({ status: 'FAILED', run_id: started.json.run_id, message: 'Claude Code จบด้วยข้อผิดพลาด (exit 1)' })).status).toBe(200)
    st = await getAiStatus(s.userId)
    expect(st).toMatchObject({ stage: 'FAILED', running: null, lastRun: { status: 'FAILED', message: 'Claude Code จบด้วยข้อผิดพลาด (exit 1)' } })
    // another user's token cannot close this user's run
    const other = await setup()
    expect((await runsPost(req('/api/ai/runs', other.tok, { status: 'OK', run_id: started.json.run_id }))).status).toBe(404)

    const ctx = async () => ({ userId: s.userId, today, valuation: await computeValuation(s.userId), settings: await getSettings(s.userId) })
    await evaluateAi(await ctx())
    const failed = () => db.select().from(actionItems).where(and(eq(actionItems.userId, s.userId), like(actionItems.dedupeKey, 'ai:run-failed:%')))
    expect(await failed()).toMatchObject([{ status: 'OPEN', kind: 'AI_STALE', dedupeKey: `ai:run-failed:ON_DEMAND:${today}` }])
    expect((await failed())[0]!.body).toContain('exit 1')

    const second = await run({ status: 'STARTED', type: 'ON_DEMAND' })
    await run({ status: 'OK', run_id: second.json.run_id })
    await post(s, daily(`${today}-ask-0900`, today, []))
    await evaluateAi(await ctx())
    expect((await failed())[0]!.status).toBe('EXPIRED')
    expect((await getAiStatus(s.userId)).stage).toBe('OK')
  })
})
