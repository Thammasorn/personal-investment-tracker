import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { actionItems, transactions, watchlistConditions, watchlistItems } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import { decideAction, listActions } from '@/server/core/inbox'
import { confirmTransaction } from '@/server/core/ledger-write'
import type { RuleContext } from '@/server/core/rules'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { savePolicy } from '@/server/goals'
import { applyAiWatchlistSignals, getWatchlistForAi } from '../ai-contract'
import {
  createBuyPlan,
  createIdeaNoteForPlan,
  deleteBuyPlan,
  evaluateBuyPlans,
  getBuyPlan,
  listBuyPlans,
  loadBuyPlanEditor,
  onAcceptRuleAction,
  setBuyPlanStatus,
  tickManualCondition,
  updateBuyPlan,
  type BuyPlanInput,
} from '../buy-plans'

const t = useTestDb()
// buy detection compares trade dates with the real READY timestamp → work on the real "today"
const TODAY = todayBkk()

async function run(userId: string, today = TODAY): Promise<RuleContext> {
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  const ctx = { userId, today, valuation, settings }
  await evaluateBuyPlans(ctx)
  return ctx
}
const hits = (userId: string, status: ('OPEN' | 'EXPIRED' | 'ACCEPTED')[] = ['OPEN']) => listActions(userId, { kinds: ['WATCHLIST_HIT'], status })
const statusOf = async (id: string) => (await db.select().from(watchlistItems).where(eq(watchlistItems.id, id)))[0]!

/** a long, flat price history ending today at `last` */
async function history(instrumentId: string, last: number, base = 100) {
  for (let i = 400; i >= 1; i -= 7) await setPrice(instrumentId, addDays(TODAY, -i), base)
  await setPrice(instrumentId, addDays(TODAY, -1), base)
  await setPrice(instrumentId, TODAY, last)
}

const plan = (instrumentId: string, extra: Partial<BuyPlanInput> = {}): BuyPlanInput => ({
  instrumentId,
  note: 'ธุรกิจดี รอราคาย่อ',
  matchMode: 'ALL',
  conditions: [{ key: 'p', type: 'PRICE_AT_OR_BELOW', params: { price: 95 } }],
  ...extra,
})

describe('WATCH-07 / WATCH-08 / WATCH-11 buy-plan CRUD', () => {
  it('WATCH-07: create / edit / delete a plan with conditions, sentences and validation', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TH_STOCK' })
    const usPf = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
    const inst = await makeInstrument({ symbol: `CRUD${randomUUID().slice(0, 4)}` })
    await history(inst.id, 97.5)

    const row = await createBuyPlan(
      userId,
      plan(inst.id, {
        portfolioId: pf.id,
        plannedAmount: 20_000,
        conditions: [
          { key: 'p', type: 'PRICE_AT_OR_BELOW', params: { price: '95' } },
          { key: 'm', type: 'MANUAL', params: { text: ' โบนัสเข้าแล้ว ' } },
        ],
        expiresAt: addDays(TODAY, 90),
      }),
    )
    await expect(createBuyPlan(userId, plan(inst.id))).rejects.toMatchObject({ code: 'CONFLICT' })
    const other = await makeInstrument()
    await expect(createBuyPlan(userId, plan(other.id, { portfolioId: usPf.id }))).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(createBuyPlan(userId, plan(other.id, { conditions: [{ key: 'x', type: 'RSI_BELOW', params: { value: 120 } }] }))).rejects.toThrow(/RSI/)
    await expect(
      createBuyPlan(userId, plan(other.id, { tranches: [{ label: 'a', pct: 60 }, { label: 'b', pct: 30 }] })),
    ).rejects.toThrow(/100%/)

    let view = (await getBuyPlan(userId, row.id))!
    expect(view).toMatchObject({ symbol: inst.symbol, status: 'WATCHING', portfolioName: pf.name, plannedAmount: 20_000, price: 97.5, ready: false, near: true })
    expect(view.sentence.th).toBe('ซื้อเมื่อ ราคา ≤ ฿95.00 และ โบนัสเข้าแล้ว')
    expect(view.conditions.map((c) => [c.type, c.state, c.distancePct])).toEqual([
      ['PRICE_AT_OR_BELOW', 'NOT_MET', 2.56],
      ['MANUAL', 'NOT_MET', null],
    ])
    expect(view.estUnits).toBeCloseTo(205.1282, 3)

    // WATCH-11: tick the manual condition, then edit the price — the tick survives
    const manual = view.conditions.find((c) => c.type === 'MANUAL')!
    await tickManualCondition(userId, manual.id, true)
    await expect(tickManualCondition(userId, view.conditions[0]!.id, true)).rejects.toMatchObject({ code: 'VALIDATION' })
    await updateBuyPlan(userId, row.id, {
      ...plan(inst.id),
      portfolioId: pf.id,
      plannedUnits: 100,
      matchMode: 'ALL',
      conditions: [
        { key: view.conditions[0]!.id, type: 'PRICE_AT_OR_BELOW', params: { price: 99 } },
        { key: manual.id, type: 'MANUAL', params: { text: 'โบนัสเข้าแล้ว' } },
      ],
    })
    view = (await getBuyPlan(userId, row.id))!
    expect(view.conditions.map((c) => c.state)).toEqual(['MET', 'MET'])
    expect(view).toMatchObject({ ready: true, plannedUnits: 100, plannedAmount: null, estAmountThb: 9750 })
    expect(view.conditions[0]!.id).not.toBe(manual.id)

    // editor data by plan / instrument
    const editor = await loadBuyPlanEditor(userId, { instrumentId: inst.id })
    expect(editor.plan?.id).toBe(row.id)
    expect(editor.portfolios.map((p) => p.id).sort()).toEqual([pf.id, usPf.id].sort())
    expect(editor).toMatchObject({ lastPrice: 97.5, instrument: { symbol: inst.symbol } })

    await deleteBuyPlan(userId, row.id)
    expect(await listBuyPlans(userId)).toHaveLength(0)
  })

  it('WATCH-05 legacy: a row with only targetBuyPrice behaves as "ราคา ≤ X" and is converted on its first edit', async () => {
    const userId = await t.user()
    const inst = await makeInstrument()
    await history(inst.id, 90)
    const [legacy] = await db.insert(watchlistItems).values({ userId, instrumentId: inst.id, targetBuyPrice: '92' }).returning()
    const view = (await getBuyPlan(userId, legacy!.id))!
    expect(view).toMatchObject({ legacy: true, ready: true, targetBuyPrice: 92 })
    expect(view.conditions[0]).toMatchObject({ type: 'PRICE_AT_OR_BELOW', legacy: true, state: 'MET' })

    await run(userId)
    expect(await hits(userId)).toHaveLength(1)
    expect((await statusOf(legacy!.id)).status).toBe('READY')

    await updateBuyPlan(userId, legacy!.id, {
      instrumentId: inst.id,
      conditions: view.conditions.map((c) => ({ key: c.id, type: c.type, params: c.params })),
    })
    const after = await statusOf(legacy!.id)
    expect(after.targetBuyPrice).toBeNull()
    const conds = await db.select().from(watchlistConditions).where(eq(watchlistConditions.watchlistItemId, legacy!.id))
    expect(conds).toHaveLength(1)
    expect(conds[0]).toMatchObject({ type: 'PRICE_AT_OR_BELOW', params: { price: 92 } })
    expect((await getBuyPlan(userId, legacy!.id))!.legacy).toBe(false)
  })

  it('NOTE-06: "สร้างโน้ตไอเดีย" creates one IDEA page linked to the instrument and stores it on the plan', async () => {
    const userId = await t.user()
    const inst = await makeInstrument()
    await history(inst.id, 100)
    const row = await createBuyPlan(userId, plan(inst.id))
    const first = await createIdeaNoteForPlan(userId, row.id)
    expect(first.created).toBe(true)
    expect((await statusOf(row.id)).notePageId).toBe(first.pageId)
    expect(await createIdeaNoteForPlan(userId, row.id)).toEqual({ pageId: first.pageId, created: false })
    const editor = await loadBuyPlanEditor(userId, { notePageId: first.pageId })
    expect(editor.plan?.id).toBe(row.id)
  })
})

describe('WATCH-13 / WATCH-14 / BR-W4 rule', () => {
  it('WATCH-13/14: READY → WATCHLIST_HIT with warnings; condition gone → expired + WATCHING; cooldown; expiry (BR-W4)', async () => {
    const userId = await t.user()
    await setFx(TODAY, 35)
    const pf = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', trackCash: true })
    const heldInst = await makeInstrument({ market: 'US', currency: 'USD', sector: 'Technology' })
    await setPrice(heldInst.id, addDays(TODAY, -30), 100)
    await setPrice(heldInst.id, TODAY, 100)
    await addTx(userId, pf.id, 'DEPOSIT', addDays(TODAY, -30), { amount: 10_100, currency: 'USD', fxRate: 35 })
    await addTx(userId, pf.id, 'BUY', addDays(TODAY, -30), { instrumentId: heldInst.id, quantity: 100, price: 100, currency: 'USD', fxRate: 35 })
    await savePolicy(userId, pf.id, { maxHoldings: 1, targetAllocation: [] })

    const inst = await makeInstrument({ market: 'US', currency: 'USD', sector: 'Technology', symbol: `HIT${randomUUID().slice(0, 4)}` })
    await history(inst.id, 100)
    const row = await createBuyPlan(userId, plan(inst.id, { portfolioId: pf.id, plannedAmount: 70_000, cooldownDays: 7 }))

    await run(userId)
    expect(await hits(userId)).toHaveLength(0)
    expect((await statusOf(row.id)).status).toBe('WATCHING')

    await setPrice(inst.id, TODAY, 94)
    await run(userId)
    await run(userId)
    let open = await hits(userId)
    expect(open).toHaveLength(1)
    const hit = open[0]!
    expect(hit.title).toBe(`เงื่อนไขซื้อ ${inst.symbol} ครบแล้ว — ซื้อตามแผน ฿70,000?`)
    expect(hit.dedupeKey).toBe(`watchlist:${row.id}:plan:${TODAY}`)
    expect(hit.ref.href).toBe(`/watch?tab=watchlist&plan=${row.id}`)
    expect(hit.payload).toMatchObject({ watchlistItemId: row.id, portfolioId: pf.id, amountThb: 70_000, amountNative: 2000, price: 94 })
    expect(hit.payload.estUnits).toBeCloseTo(21.2766, 3)
    const codes = (hit.payload.warnings as { code: string }[]).map((w) => w.code)
    // 1 holding = IPS max · $100 cash < $2,000 · Technology already fills the portfolio
    expect(codes).toEqual(expect.arrayContaining(['MAX_HOLDINGS', 'CASH', 'SECTOR_WEIGHT']))
    expect(hit.body).toContain('⚠️')
    let item = await statusOf(row.id)
    expect(item.status).toBe('READY')
    expect(item.readyAt).toBeInstanceOf(Date)
    const cond = (await db.select().from(watchlistConditions).where(eq(watchlistConditions.watchlistItemId, row.id)))[0]!
    expect(cond).toMatchObject({ state: 'MET', currentValue: '$94.00' })

    // the condition goes away before the user decides → expired, back to WATCHING
    await setPrice(inst.id, TODAY, 97)
    await run(userId)
    expect(await hits(userId)).toHaveLength(0)
    expect(await hits(userId, ['EXPIRED'])).toHaveLength(1)
    expect((await statusOf(row.id)).status).toBe('WATCHING')

    // true again within the cooldown → the same card comes back (no second alert)
    await setPrice(inst.id, TODAY, 93)
    await run(userId)
    open = await hits(userId)
    expect(open.map((a) => a.id)).toEqual([hit.id])

    // the user rejects it; within the cooldown nothing new is raised
    await decideAction(userId, hit.id, 'REJECT')
    await run(userId, addDays(TODAY, 3))
    expect(await hits(userId)).toHaveLength(0)
    // after the cooldown a new alert is allowed
    await run(userId, addDays(TODAY, 8))
    open = await hits(userId)
    expect(open).toHaveLength(1)
    expect(open[0]!.dedupeKey).toBe(`watchlist:${row.id}:plan:${addDays(TODAY, 8)}`)

    // paused plans raise nothing
    await setBuyPlanStatus(userId, row.id, 'PAUSED')
    expect(await hits(userId)).toHaveLength(0)
    await run(userId, addDays(TODAY, 8))
    expect(await hits(userId)).toHaveLength(0)
    await setBuyPlanStatus(userId, row.id, 'WATCHING')

    // BR-W4: past its expiry the plan is EXPIRED, never evaluated again
    await db.update(watchlistItems).set({ expiresAt: addDays(TODAY, 1) }).where(eq(watchlistItems.id, row.id))
    await run(userId, addDays(TODAY, 8))
    item = await statusOf(row.id)
    expect(item.status).toBe('EXPIRED')
    expect(await hits(userId)).toHaveLength(0)
    await expect(setBuyPlanStatus(userId, row.id, 'WATCHING', addDays(TODAY, 8))).rejects.toMatchObject({ code: 'VALIDATION' })
  })

  it('WATCH-14 / BR-08: accepting creates a PENDING_CONFIRM BUY draft; confirming it marks the plan BOUGHT', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TH_STOCK' })
    const inst = await makeInstrument({ market: 'SET' })
    await history(inst.id, 33, 40)
    const row = await createBuyPlan(userId, plan(inst.id, { portfolioId: pf.id, plannedAmount: 10_000, conditions: [{ key: 'd', type: 'DROP_FROM_HIGH', params: { pct: 10 } }] }))
    await run(userId)
    const [hit] = await hits(userId)
    expect(hit).toBeDefined()

    const { draftTransactionIds } = await onAcceptRuleAction(userId, hit!)
    expect(draftTransactionIds).toHaveLength(1)
    expect((await onAcceptRuleAction(userId, hit!)).draftTransactionIds).toEqual(draftTransactionIds)
    expect((await onAcceptRuleAction(userId, { ...hit!, kind: 'HYGIENE' })).draftTransactionIds).toEqual([])
    const [draft] = await db.select().from(transactions).where(eq(transactions.id, draftTransactionIds[0]!))
    // ฿10,000 at ฿33 → 303 whole shares (SET)
    expect(draft).toMatchObject({ status: 'PENDING_CONFIRM', type: 'BUY', portfolioId: pf.id, instrumentId: inst.id, actionItemId: hit!.id })
    expect(Number(draft!.quantity)).toBe(303)
    expect(Number(draft!.price)).toBe(33)
    await decideAction(userId, hit!.id, 'ACCEPT')

    // a draft is not a purchase yet
    await run(userId)
    expect((await statusOf(row.id)).status).toBe('READY')

    await confirmTransaction(userId, draft!.id)
    await run(userId)
    const item = await statusOf(row.id)
    expect(item.status).toBe('BOUGHT')
    expect(item.boughtAt).toBeInstanceOf(Date)
    expect(await hits(userId)).toHaveLength(0)
  })

  it('WATCH-14: no destination portfolio → no draft (the user records the trade by hand)', async () => {
    const userId = await t.user()
    const inst = await makeInstrument()
    await history(inst.id, 90)
    await createBuyPlan(userId, plan(inst.id, { plannedAmount: 5000 }))
    await run(userId)
    const [hit] = await hits(userId)
    expect(hit!.body).toContain('ยังไม่ได้เลือกพอร์ตปลายทาง')
    expect((await onAcceptRuleAction(userId, hit!)).draftTransactionIds).toEqual([])
  })

  it('WATCH-15: tranches trigger one by one; each confirmed buy marks its tranche', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TH_STOCK' })
    const inst = await makeInstrument()
    await history(inst.id, 94)
    const row = await createBuyPlan(
      userId,
      plan(inst.id, {
        portfolioId: pf.id,
        plannedAmount: 10_000,
        conditions: [
          { key: 'a', type: 'PRICE_AT_OR_BELOW', params: { price: 95 } },
          { key: 'b', type: 'PRICE_AT_OR_BELOW', params: { price: 85 } },
        ],
        tranches: [
          { label: 'ไม้ 1', pct: 60, conditionKeys: ['a'] },
          { label: 'ไม้ 2', pct: 40, conditionKeys: ['b'] },
        ],
      }),
    )
    await run(userId)
    let [hit] = await hits(userId)
    const tranches = (await statusOf(row.id)).tranches
    expect(hit!.payload).toMatchObject({ trancheIds: [tranches[0]!.id], readyPct: 60, amountThb: 6000 })
    expect(hit!.title).toContain('ไม้ 1 · 60%')

    await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: inst.id, quantity: 63, price: 94 })
    await run(userId)
    let item = await statusOf(row.id)
    expect(item.status).toBe('WATCHING')
    expect(item.tranches[0]!.boughtAt).toBe(TODAY)
    expect(item.tranches[1]!.boughtAt).toBeNull()
    expect(await hits(userId)).toHaveLength(0)
    expect((await getBuyPlan(userId, row.id))!.tranches.map((t) => t.bought)).toEqual([true, false])

    await setPrice(inst.id, TODAY, 84)
    await run(userId)
    ;[hit] = await hits(userId)
    expect(hit!.dedupeKey).toBe(`watchlist:${row.id}:${tranches[1]!.id}:${TODAY}`)
    expect(hit!.payload).toMatchObject({ trancheIds: [tranches[1]!.id], readyPct: 40 })
    await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: inst.id, quantity: 47, price: 84 })
    await run(userId)
    item = await statusOf(row.id)
    expect(item.status).toBe('BOUGHT')
    expect(item.tranches.every((t) => t.boughtAt)).toBe(true)
  })
})

describe('AI-14 / WATCH-10 AI_CHECK conditions', () => {
  it('AI-14: plans go into the snapshot; signals update AI_CHECK; older than 10 days → UNKNOWN', async () => {
    const userId = await t.user()
    const inst = await makeInstrument({ market: 'US', currency: 'USD', symbol: `AIC${randomUUID().slice(0, 4)}` })
    await history(inst.id, 90)
    const row = await createBuyPlan(
      userId,
      plan(inst.id, {
        conditions: [
          { key: 'p', type: 'PRICE_AT_OR_BELOW', params: { price: 95 } },
          { key: 'ai', type: 'AI_CHECK', params: { text: 'P/E ต่ำกว่า 35' } },
        ],
      }),
    )
    const snap = await getWatchlistForAi(userId)
    expect(snap).toHaveLength(1)
    expect(snap[0]).toMatchObject({ symbol: inst.symbol, match: 'ALL', lastPrice: 90, reason: 'ธุรกิจดี รอราคาย่อ' })
    const aiCond = snap[0]!.conditions.find((c) => c.type === 'AI_CHECK')!
    expect(aiCond).toMatchObject({ text: 'P/E ต่ำกว่า 35', state: 'UNKNOWN' })

    await run(userId)
    expect(await hits(userId)).toHaveLength(0) // BR-W1: UNKNOWN does not count for ALL

    const reportId = randomUUID()
    const res = await applyAiWatchlistSignals(userId, reportId, [
      { symbol: inst.symbol.toLowerCase(), met: true, value: 'P/E 31', note: 'forward P/E 31 ต่ำกว่าค่าเฉลี่ย 5 ปี', sources: ['https://example.com/pe'] },
      { symbol: 'NOPE', met: true },
      { symbol: inst.symbol, condition_id: randomUUID(), met: false },
    ])
    expect(res.applied).toBe(1)
    expect(res.ignored.map((i) => i.symbol)).toEqual(['NOPE', inst.symbol])
    const [stored] = await db.select().from(watchlistConditions).where(eq(watchlistConditions.id, aiCond.id))
    expect(stored).toMatchObject({ state: 'MET', currentValue: 'P/E 31', aiReportId: reportId, sources: ['https://example.com/pe'] })
    // the signal re-evaluated the plan right away
    expect((await statusOf(row.id)).status).toBe('READY')
    expect(await hits(userId)).toHaveLength(1)

    // WATCH-10: 11 days later the verdict is stale → "?" → the plan is no longer ready
    await db
      .update(watchlistConditions)
      .set({ evaluatedAt: new Date(Date.now() - 11 * 86_400_000) })
      .where(eq(watchlistConditions.id, aiCond.id))
    await run(userId)
    expect((await statusOf(row.id)).status).toBe('WATCHING')
    expect(await hits(userId)).toHaveLength(0)
    const view = (await getBuyPlan(userId, row.id))!
    expect(view.conditions.find((c) => c.id === aiCond.id)).toMatchObject({ state: 'UNKNOWN', stale: true })

    // explicit condition id, verdict "not met"
    expect((await applyAiWatchlistSignals(userId, reportId, [{ symbol: inst.symbol, condition_id: aiCond.id, met: false }])).applied).toBe(1)
    expect((await db.select().from(watchlistConditions).where(eq(watchlistConditions.id, aiCond.id)))[0]!.state).toBe('NOT_MET')
    expect(await db.select().from(actionItems).where(eq(actionItems.userId, userId))).toHaveLength(1)
  })
})
