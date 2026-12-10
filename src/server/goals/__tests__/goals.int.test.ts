import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeAllocation, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { actionItems, alertRules, buckets, goalAllocations, instruments, investmentPolicies, journalEntries, transactions } from '@/db/schema'
import { sharesFromAmounts } from '@/domain/goal-split'
import { archiveBucket, restoreBucket } from '@/server/buckets'
import { decideAction, getAction, listActions } from '@/server/core/inbox'
import { confirmTransaction } from '@/server/core/ledger-write'
import type { RuleContext } from '@/server/core/rules'
import { getSettings } from '@/server/core/settings'
import { rebuildSnapshots } from '@/server/core/snapshots'
import { getPortfolioStatuses } from '@/server/core/status'
import { computeValuation } from '@/server/core/valuation'
import { decideInboxItem } from '@/server/dashboard/inbox'
import {
  createGoal,
  deleteGoal,
  deleteGoalEvent,
  draftRebalance,
  evaluateGoalEvents,
  getDriftReport,
  getDriftReports,
  getGoalSummaries,
  getPolicy,
  getPortfolioSplit,
  getUnassignedMoney,
  linkBucketToGoal,
  linkPortfolioToGoal,
  listLinkCandidates,
  listPolicyVersions,
  saveGoalEvent,
  savePolicy,
  setPortfolioSplit,
  unlinkPortfolioFromGoal,
  updateGoal,
  updateGoalAssumptions,
  type PlanView,
} from '../index'
import { evaluate } from '../rules'

const t = useTestDb()
const TODAY = '2026-06-10'

async function ctxFor(userId: string, today = TODAY): Promise<RuleContext> {
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  return { userId, today, valuation, settings }
}
const run = async (userId: string, today = TODAY) => evaluate(await ctxFor(userId, today))
const actionsOf = (userId: string, kind: string, status: ('OPEN' | 'EXPIRED' | 'SNOOZED')[] = ['OPEN']) =>
  listActions(userId, { kinds: [kind], status })

/** A 36 % / B 64 % of a 100,000 THB portfolio. */
async function driftedPortfolio(userId: string) {
  const pf = await makePortfolio(userId, { name: 'พอร์ตทดสอบ' })
  const a = await makeInstrument({ symbol: `AAA${Math.random().toString(36).slice(2, 6)}` })
  const b = await makeInstrument({ symbol: `BBB${Math.random().toString(36).slice(2, 6)}` })
  await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: a.id, quantity: 360, price: 100 })
  await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: b.id, quantity: 640, price: 100 })
  for (const d of ['2026-01-05', TODAY]) {
    await setPrice(a.id, d, 100)
    await setPrice(b.id, d, 100)
  }
  return { pf, a, b }
}

describe('GOAL-05 drift → REBALANCE action', () => {
  it('GOAL-05: target A 30 % band ±5 %, actual 36 % → a Rebalance action with the amount needed to get back to 30 %, gone once drift is fixed', async () => {
    const userId = await t.user()
    const { pf, a, b } = await driftedPortfolio(userId)
    await savePolicy(userId, pf.id, {
      rebalanceBandPct: 5,
      targetAllocation: [
        { kind: 'INSTRUMENT', key: a.id, label: 'A', targetPct: 30 },
        { kind: 'INSTRUMENT', key: b.id, label: 'B', targetPct: 70 },
      ],
    })

    await run(userId)
    const [action] = await actionsOf(userId, 'REBALANCE')
    expect(action).toBeDefined()
    expect(action!.severity).toBe('NORMAL')
    expect(action!.dedupeKey).toBe(`drift:${pf.id}:2026-06`)
    expect(action!.ref.portfolioId).toBe(pf.id)
    expect(action!.ref.href).toContain(`/strategy/${pf.id}`)
    expect(action!.title).toContain('A')
    // GOAL-05 default: only what is needed to get back inside the band (A to 34 %, the band edge less a cushion)
    expect(action!.body).toContain('ขาย A ประมาณ ฿2,000')
    const payload = action!.payload as { outOfBand: { label: string; actualPct: number; amountToTargetThb: number }[]; plan: PlanView }
    const over = payload.outOfBand.find((i) => i.label === 'A')!
    expect(over.actualPct).toBe(36)
    expect(over.amountToTargetThb).toBe(-6000) // 6 % of 100,000 must go to be back at 30 %
    const sell = payload.plan.trades.find((x) => x.action === 'SELL')!
    expect(sell).toMatchObject({ label: 'A', amountThb: 2000, units: 20, afterPct: 34 })
    expect(payload.plan.trades.find((x) => x.action === 'BUY')).toMatchObject({ label: 'B', amountThb: 2000, units: 20 })
    expect(payload.plan.mode).toBe('BAND')
    // the full-target alternative still says "sell 6,000 of A"
    const full = (await getDriftReport(userId, pf.id, (await ctxFor(userId)).valuation))!.planFull.sellFirst
    expect(full.trades.find((x) => x.action === 'SELL')).toMatchObject({ label: 'A', amountThb: 6000, units: 60, afterPct: 30 })

    // BR-05: drift beyond the band turns the portfolio yellow
    const statuses = await getPortfolioStatuses(userId, (await ctxFor(userId)).valuation)
    expect(statuses.get(pf.id)!.status).toBe('YELLOW')

    // idempotent: a second run keeps exactly one card
    await run(userId)
    expect(await actionsOf(userId, 'REBALANCE')).toHaveLength(1)

    // the user rebalances at the broker and records it → the card disappears
    await addTx(userId, pf.id, 'SELL', TODAY, { instrumentId: a.id, quantity: 60, price: 100 })
    await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: b.id, quantity: 60, price: 100 })
    await run(userId)
    expect(await actionsOf(userId, 'REBALANCE')).toHaveLength(0)
    expect(await actionsOf(userId, 'REBALANCE', ['EXPIRED'])).toHaveLength(1)
    const report = await getDriftReport(userId, pf.id, (await ctxFor(userId)).valuation)
    expect(report!.outOfBand).toBe(false)
    expect(report!.items.find((i) => i.label === 'A')!.actualPct).toBe(30)
  })

  it('GOAL-05 / BR-08: accepting the Rebalance item drafts the plan; confirming the drafts finishes it', async () => {
    const userId = await t.user()
    const { pf, a, b } = await driftedPortfolio(userId)
    await savePolicy(userId, pf.id, {
      rebalanceBandPct: 5,
      targetAllocation: [
        { kind: 'INSTRUMENT', key: a.id, label: 'A', targetPct: 30 },
        { kind: 'INSTRUMENT', key: b.id, label: 'B', targetPct: 70 },
      ],
    })
    await run(userId)
    const [action] = await actionsOf(userId, 'REBALANCE')

    const res = await decideInboxItem(userId, { id: action!.id, decision: 'ACCEPT' })
    expect(res.drafted).toBe(true)
    expect(res.item.drafts).toHaveLength(2)
    const drafts = await db.select().from(transactions).where(eq(transactions.actionItemId, action!.id))
    expect(drafts.every((d) => d.status === 'PENDING_CONFIRM' && d.source === 'SYSTEM' && d.portfolioId === pf.id)).toBe(true)
    expect(drafts.find((d) => d.type === 'SELL')).toMatchObject({ instrumentId: a.id, quantity: '20.00000000', price: '100.000000' })
    expect(drafts.find((d) => d.type === 'BUY')).toMatchObject({ instrumentId: b.id, quantity: '20.00000000', price: '100.000000' })
    // nothing moved yet (BR-08) and asking again does not draft twice
    expect((await getDriftReport(userId, pf.id))!.outOfBand).toBe(true)
    expect((await draftRebalance(userId, pf.id, { actionItemId: action!.id })).draftTransactionIds.sort()).toEqual(drafts.map((d) => d.id).sort())

    for (const d of drafts) await confirmTransaction(userId, d.id)
    expect((await getAction(userId, action!.id)).status).toBe('DONE')
    expect((await getDriftReport(userId, pf.id))!.outOfBand).toBe(false)
  })

  it('GOAL-05: asset-class rows are not drafted (the app does not pick); an accepted item ends once drift is fixed by hand', async () => {
    const userId = await t.user()
    const { pf, a, b } = await driftedPortfolio(userId)
    await t.db.update(instruments).set({ assetClass: 'ETF' }).where(eq(instruments.id, b.id))
    await savePolicy(userId, pf.id, {
      rebalanceBandPct: 5,
      targetAllocation: [
        { kind: 'ASSET_CLASS', key: 'EQUITY', targetPct: 30 },
        { kind: 'ASSET_CLASS', key: 'ETF', targetPct: 70 },
      ],
    })
    await run(userId)
    const [action] = await actionsOf(userId, 'REBALANCE')
    const res = await decideInboxItem(userId, { id: action!.id, decision: 'ACCEPT' })
    expect(res).toMatchObject({ drafted: false, draftTransactionIds: [], item: { status: 'ACCEPTED' } })
    expect((await draftRebalance(userId, pf.id)).skipped).toBe(2)

    await addTx(userId, pf.id, 'SELL', TODAY, { instrumentId: a.id, quantity: 60, price: 100 })
    await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: b.id, quantity: 60, price: 100 })
    await run(userId)
    expect((await getAction(userId, action!.id)).status).toBe('EXPIRED')
  })

  it('GOAL-05: with DCA-first the new money is used before anything is sold', async () => {
    const userId = await t.user()
    const { pf, a, b } = await driftedPortfolio(userId)
    await savePolicy(userId, pf.id, {
      rebalanceBandPct: 5,
      monthlyDca: 5000,
      dcaDay: 25,
      dcaFirst: true,
      targetAllocation: [
        { kind: 'INSTRUMENT', key: a.id, label: 'A', targetPct: 30 },
        { kind: 'INSTRUMENT', key: b.id, label: 'B', targetPct: 70 },
      ],
    })
    const report = (await getDriftReports(userId, (await ctxFor(userId)).valuation))[0]!
    expect(report.outOfBand).toBe(true)
    expect(report.plan.dcaOnly).toBe(true)
    expect(report.plan.trades).toHaveLength(1)
    expect(report.plan.trades[0]).toMatchObject({ label: 'B', action: 'BUY', amountThb: 5000, fromDcaThb: 5000 })
    // the toggles on the strategy page: sell-first back inside the band sells 2,000 of A; all the way to target 6,000
    expect(report.planSellFirst.trades.find((x) => x.action === 'SELL')).toMatchObject({ label: 'A', amountThb: 2000 })
    expect(report.planFull.sellFirst.trades.find((x) => x.action === 'SELL')).toMatchObject({ label: 'A', amountThb: 6000 })

    await run(userId)
    const [action] = await actionsOf(userId, 'REBALANCE')
    expect(action!.body).toContain('ไม่ต้องขายอะไร')
  })

  it('GOAL-05: no target allocation → nothing to drift from, no action; untargeted holdings are reported as "อื่น ๆ"', async () => {
    const userId = await t.user()
    const { pf, a } = await driftedPortfolio(userId)
    await savePolicy(userId, pf.id, { rebalanceBandPct: 5, targetAllocation: [] })
    await run(userId)
    expect(await actionsOf(userId, 'REBALANCE')).toHaveLength(0)
    expect((await getDriftReports(userId, (await ctxFor(userId)).valuation))[0]!.hasTargets).toBe(false)

    await savePolicy(userId, pf.id, { rebalanceBandPct: 5, targetAllocation: [{ kind: 'INSTRUMENT', key: a.id, label: 'A', targetPct: 40 }] })
    const report = (await getDriftReports(userId, (await ctxFor(userId)).valuation))[0]!
    const other = report.items.find((i) => i.kind === 'OTHER')!
    expect(other).toMatchObject({ label: 'อื่น ๆ', targetPct: 60, actualPct: 64, outOfBand: false })
    expect(other.members).toHaveLength(1)
  })
})

describe('BR-04 / D-10 drawdown and DCA rules', () => {
  it('BR-05: portfolio drawdown beyond the IPS limit raises a CRITICAL action, cleared when the limit is no longer breached', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument()
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: inst.id, quantity: 10, price: 100 })
    await setPrice(inst.id, '2026-01-05', 100)
    await setPrice(inst.id, '2026-03-02', 200)
    await setPrice(inst.id, TODAY, 140) // −30 % from the TWR peak
    await savePolicy(userId, pf.id, { drawdownLimitPct: 20, targetAllocation: [] })

    await run(userId)
    const [action] = await actionsOf(userId, 'DRAWDOWN')
    expect(action!.severity).toBe('CRITICAL')
    expect(action!.dedupeKey).toBe(`drawdown:${pf.id}:2026-06`)
    expect(action!.title).toContain('30.0%')
    expect((action!.payload as { limitPct: number }).limitPct).toBe(20)

    await savePolicy(userId, pf.id, { drawdownLimitPct: 40, targetAllocation: [], changeReason: 'รับความผันผวนได้มากขึ้น' })
    await run(userId)
    expect(await actionsOf(userId, 'DRAWDOWN')).toHaveLength(0)
  })

  it('GOAL-03 DCA: reminds around the DCA day when no purchase was recorded this month', async () => {
    const userId = await t.user()
    const { pf, a, b } = await driftedPortfolio(userId)
    await savePolicy(userId, pf.id, {
      rebalanceBandPct: 10,
      monthlyDca: 5000,
      dcaDay: 10,
      targetAllocation: [
        { kind: 'INSTRUMENT', key: a.id, label: 'A', targetPct: 30 },
        { kind: 'INSTRUMENT', key: b.id, label: 'B', targetPct: 70 },
      ],
    })
    await run(userId, '2026-06-07')
    expect(await actionsOf(userId, 'DCA_DUE')).toHaveLength(0)

    await setPrice(a.id, '2026-06-08', 100)
    await run(userId, '2026-06-08')
    expect((await actionsOf(userId, 'DCA_DUE'))[0]).toMatchObject({ severity: 'INFO', dueDate: '2026-06-10' })

    await run(userId, TODAY)
    const [due] = await actionsOf(userId, 'DCA_DUE')
    expect(due).toMatchObject({ severity: 'NORMAL', dedupeKey: `dca:${pf.id}:2026-06` })
    expect(due!.title).toContain('฿5,000')
    expect(due!.body).toContain('B ฿5,000') // the underweight side gets the money

    await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: b.id, quantity: 50, price: 100 })
    await run(userId, TODAY)
    expect(await actionsOf(userId, 'DCA_DUE')).toHaveLength(0)
  })
})

describe('GOAL-03 / GOAL-06 investment policy versions', () => {
  it('GOAL-06: every save creates a new version, keeps the previous ones and records the reason', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { name: 'หุ้นไทย' })
    expect(await getPolicy(userId, pf.id)).toBeNull()

    const v1 = await savePolicy(userId, pf.id, { objective: 'ปันผล', rebalanceBandPct: 5, maxHoldings: 8, targetAllocation: [{ kind: 'ASSET_CLASS', key: 'EQUITY', targetPct: 100 }] })
    expect(v1).toMatchObject({ version: 1, isCurrent: true, dcaFirst: true })
    const v2 = await savePolicy(userId, pf.id, { objective: 'ปันผล + เติบโต', rebalanceBandPct: 7, maxHoldings: 10, monthlyDca: 3000, targetAllocation: [{ kind: 'ASSET_CLASS', key: 'EQUITY', targetPct: 90 }], changeReason: 'เพิ่มหุ้นเติบโต' })
    expect(v2).toMatchObject({ version: 2, isCurrent: true, monthlyDca: 3000, dcaDay: 1 })

    const versions = await listPolicyVersions(userId, pf.id)
    expect(versions.map((p) => [p.version, p.isCurrent, p.rebalanceBandPct, p.changeReason])).toEqual([
      [2, true, 7, 'เพิ่มหุ้นเติบโต'],
      [1, false, 5, null],
    ])
    expect((await getPolicy(userId, pf.id))!.objective).toBe('ปันผล + เติบโต')
    const current = await db.select().from(investmentPolicies).where(and(eq(investmentPolicies.portfolioId, pf.id), eq(investmentPolicies.isCurrent, true)))
    expect(current).toHaveLength(1)

    const journal = await db.select().from(journalEntries).where(eq(journalEntries.userId, userId))
    expect(journal).toHaveLength(1)
    expect(journal[0]).toMatchObject({ kind: 'IPS_CHANGE' })
    expect(journal[0]!.note).toContain('เพิ่มหุ้นเติบโต')
  })

  it('GOAL-03: target allocation must sum to ≤ 100 % and may not repeat an item; other users cannot touch the policy', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    await expect(
      savePolicy(userId, pf.id, { targetAllocation: [{ kind: 'ASSET_CLASS', key: 'EQUITY', targetPct: 70 }, { kind: 'ASSET_CLASS', key: 'ETF', targetPct: 40 }] }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(
      savePolicy(userId, pf.id, { targetAllocation: [{ kind: 'ASSET_CLASS', key: 'ETF', targetPct: 20 }, { kind: 'ASSET_CLASS', key: 'ETF', targetPct: 20 }] }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(savePolicy(userId, pf.id, { dcaDay: 31, monthlyDca: 100, targetAllocation: [] })).rejects.toMatchObject({ code: 'VALIDATION' })
    expect(await listPolicyVersions(userId, pf.id)).toHaveLength(0)

    const stranger = await t.user()
    await expect(savePolicy(stranger, pf.id, { targetAllocation: [] })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(getPolicy(stranger, pf.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('ALERT-05: saving the IPS keeps IPS_DEFAULT alert rules (drift band, drawdown) in sync', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const rules = () =>
      db.select().from(alertRules).where(and(eq(alertRules.userId, userId), eq(alertRules.portfolioId, pf.id)))
    const alloc = [{ kind: 'ASSET_CLASS' as const, key: 'EQUITY', targetPct: 100 }]

    await savePolicy(userId, pf.id, { rebalanceBandPct: 5, drawdownLimitPct: 25, targetAllocation: alloc })
    let rows = await rules()
    expect(rows.map((r) => [r.type, r.params.pct, r.origin]).sort()).toEqual([
      ['DRAWDOWN_PCT', 25, 'IPS_DEFAULT'],
      ['DRIFT_BAND', 5, 'IPS_DEFAULT'],
    ])

    // the user's own rule and their channel choice on a default rule survive a re-sync
    await db.insert(alertRules).values({ userId, type: 'DRAWDOWN_PCT', portfolioId: pf.id, params: { pct: 10 }, origin: 'USER' })
    const drift = rows.find((r) => r.type === 'DRIFT_BAND')!
    await db.update(alertRules).set({ channels: ['EMAIL'], enabled: false }).where(eq(alertRules.id, drift.id))

    await savePolicy(userId, pf.id, { rebalanceBandPct: 8, drawdownLimitPct: null, targetAllocation: alloc, changeReason: 'ขยายกรอบ' })
    rows = await rules()
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.origin === 'USER')).toMatchObject({ type: 'DRAWDOWN_PCT', params: { pct: 10 } })
    expect(rows.find((r) => r.origin === 'IPS_DEFAULT')).toMatchObject({ id: drift.id, type: 'DRIFT_BAND', params: { pct: 8 }, channels: ['EMAIL'], enabled: false })

    // no target allocation → no drift rule
    await savePolicy(userId, pf.id, { rebalanceBandPct: 8, targetAllocation: [] })
    expect((await rules()).filter((r) => r.origin === 'IPS_DEFAULT')).toHaveLength(0)
  })
})

describe('GOAL-01 / GOAL-02 goals', () => {
  it('GOAL-01/02: goal CRUD, linking portfolios and buckets, progress % and projection', async () => {
    const userId = await t.user()
    const { pf } = await driftedPortfolio(userId) // 100,000 THB
    const bucketPf = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true, name: 'เงินพัก' })
    await addTx(userId, bucketPf.id, 'DEPOSIT', '2026-02-01', { amount: 20_000 })
    const [bucket] = await db
      .insert(buckets)
      .values({ userId, portfolioId: bucketPf.id, name: 'ก้อนดาวน์', targetAmount: '50000', dueDate: '2027-01-01' })
      .returning()

    const goal = await createGoal(userId, { name: 'ดาวน์คอนโด', category: 'HOME', icon: '🏠', targetAmount: 480_000, targetDate: '2029-06-10', priority: 1, expectedReturnPct: 0, monthlyContribution: 5_000 })
    await expect(createGoal(userId, { name: ' ', targetAmount: 1, targetDate: '2030-01-01' })).rejects.toMatchObject({ code: 'VALIDATION' })

    const v = (await ctxFor(userId)).valuation
    let [g] = await getGoalSummaries(userId, v)
    expect(g).toMatchObject({ currentValueThb: 0, progressPct: 0, links: [] })

    await linkPortfolioToGoal(userId, pf.id, goal.id)
    await linkBucketToGoal(userId, bucket!.id, goal.id)
    const v2 = (await ctxFor(userId)).valuation
    ;[g] = await getGoalSummaries(userId, v2)
    expect(g!.currentValueThb).toBe(120_000)
    expect(g!.progressPct).toBe(25)
    expect(g!.links.map((l) => [l.kind, l.valueThb, l.sharePct])).toEqual([['PORTFOLIO', 100_000, 100], ['BUCKET', 20_000, null]])
    // 36 months × 5,000 at 0 % → 300,000 → short of 480,000
    expect(g).toMatchObject({ monthsLeft: 36, projectedValueThb: 300_000, verdict: 'BEHIND', requiredMonthly: 10_000, extraMonthlyNeeded: 5_000 })

    // GOAL-02: adjustable assumptions change the verdict
    await updateGoalAssumptions(userId, goal.id, { expectedReturnPct: 0, monthlyContribution: 10_000 })
    ;[g] = await getGoalSummaries(userId, v2)
    expect(g!.verdict).toBe('ON_TRACK')

    const candidates = await listLinkCandidates(userId, v2)
    expect(candidates.map((c) => [c.kind, c.kind === 'BUCKET' ? c.goalName : c.shares.map((s) => s.goalName).join(), c.freePct])).toEqual([['PORTFOLIO', 'ดาวน์คอนโด', 0], ['BUCKET', 'ดาวน์คอนโด', 0]])

    await updateGoal(userId, goal.id, { name: 'ดาวน์บ้าน', targetAmount: 240_000, targetDate: '2029-06-10' })
    await linkBucketToGoal(userId, bucket!.id, null)
    ;[g] = await getGoalSummaries(userId, v2)
    expect(g).toMatchObject({ name: 'ดาวน์บ้าน', currentValueThb: 100_000, targetAmount: 240_000 })

    const stranger = await t.user()
    await expect(linkPortfolioToGoal(stranger, pf.id, goal.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(unlinkPortfolioFromGoal(stranger, pf.id, goal.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(deleteGoal(stranger, goal.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await deleteGoal(userId, goal.id)
    expect(await getGoalSummaries(userId, v2)).toEqual([])
    const open = await db.select().from(actionItems).where(eq(actionItems.userId, userId))
    expect(open).toEqual([])
  })
})

describe('GOAL-08 (proposed) one portfolio, several goals', () => {
  const goalInput = (name: string) => ({ name, targetAmount: 1_000_000, targetDate: '2040-01-01' })
  const valuationOf = async (userId: string) => (await ctxFor(userId)).valuation
  const journal = (userId: string) => db.select().from(journalEntries).where(and(eq(journalEntries.userId, userId), eq(journalEntries.kind, 'GOAL_SPLIT')))

  it('GOAL-08: two goals share a portfolio 70 / 30 — slices add up, follow the market, and the split is journalled once', async () => {
    const userId = await t.user()
    const { pf, a } = await driftedPortfolio(userId) // 100,000 THB
    const retire = await createGoal(userId, goalInput('เกษียณ'))
    const wedding = await createGoal(userId, goalInput('แต่งงาน'))

    expect(await setPortfolioSplit(userId, pf.id, [{ goalId: retire.id, sharePct: 70 }, { goalId: wedding.id, sharePct: 30 }])).toEqual({ changed: true })
    let goals = await getGoalSummaries(userId, await valuationOf(userId))
    const by = (name: string) => goals.find((g) => g.name === name)!
    expect(by('เกษียณ').currentValueThb).toBe(70_000)
    expect(by('แต่งงาน').currentValueThb).toBe(30_000)
    expect(by('แต่งงาน').links).toEqual([expect.objectContaining({ kind: 'PORTFOLIO', id: pf.id, valueThb: 30_000, sharePct: 30, portfolioValueThb: 100_000, sharedWith: ['เกษียณ'] })])

    // the market moves the portfolio: shares stay, every slice moves with it
    await setPrice(a.id, TODAY, 200) // 360 × 200 + 640 × 100 = 136,000
    const v = await valuationOf(userId)
    goals = await getGoalSummaries(userId, v)
    expect(by('เกษียณ').currentValueThb).toBe(95_200)
    expect(by('แต่งงาน').currentValueThb).toBe(40_800)
    const split = await getPortfolioSplit(userId, pf.id, v)
    expect(split).toMatchObject({ valueThb: 136_000, bucketBacked: false, unassignedPct: 0, unassignedThb: 0 })
    expect(split!.shares.map((s) => [s.goalName, s.sharePct, s.valueThb])).toEqual([['เกษียณ', 70, 95_200], ['แต่งงาน', 30, 40_800]])
    expect((await getUnassignedMoney(userId, v)).totalThb).toBe(0)

    // one journal note for the change, none when nothing changed
    expect(await setPortfolioSplit(userId, pf.id, [{ goalId: wedding.id, sharePct: '30.0' }, { goalId: retire.id, sharePct: 70 }])).toEqual({ changed: false })
    const notes = await journal(userId)
    expect(notes).toHaveLength(1)
    expect(notes[0]!.note).toContain('เกษียณ 70%')
    expect(notes[0]!.note).toContain('แต่งงาน 30%')
    expect(notes[0]!.ref).toMatchObject({ portfolioId: pf.id })
  })

  it('GOAL-08: a baht amount typed for a goal reads back as that amount', async () => {
    const userId = await t.user()
    const { pf } = await driftedPortfolio(userId)
    const wedding = await createGoal(userId, goalInput('แต่งงาน'))
    const shares = sharesFromAmounts(100_000, [{ goalId: wedding.id, amount: '33333.33' }])!
    await setPortfolioSplit(userId, pf.id, shares.map((s) => ({ goalId: s.goalId, sharePct: s.sharePct.toNumber() })))
    const v = await valuationOf(userId)
    const [g] = await getGoalSummaries(userId, v)
    expect(g!.currentValueThb).toBe(33_333.33)
    expect(await getUnassignedMoney(userId, v)).toMatchObject({ totalThb: 66_666.67, portfolios: [{ id: pf.id, freeThb: 66_666.67 }] })
  })

  it('GOAL-08: link gives what is still free, unlink takes one goal out, deleting a goal frees its share', async () => {
    const userId = await t.user()
    const { pf } = await driftedPortfolio(userId)
    const g1 = await createGoal(userId, goalInput('เกษียณ'))
    const g2 = await createGoal(userId, goalInput('แต่งงาน'))
    const shares = async () => (await getPortfolioSplit(userId, pf.id, await valuationOf(userId)))!.shares.map((s) => [s.goalName, s.sharePct])

    await linkPortfolioToGoal(userId, pf.id, g1.id)
    expect(await shares()).toEqual([['เกษียณ', 100]])
    // nothing is free: the other goal must not take the portfolio away silently
    await expect(linkPortfolioToGoal(userId, pf.id, g2.id)).rejects.toMatchObject({ code: 'VALIDATION' })
    expect(await shares()).toEqual([['เกษียณ', 100]])

    await setPortfolioSplit(userId, pf.id, [{ goalId: g1.id, sharePct: 60 }])
    await linkPortfolioToGoal(userId, pf.id, g2.id)
    expect(await shares()).toEqual([['เกษียณ', 60], ['แต่งงาน', 40]])
    const candidates = await listLinkCandidates(userId, await valuationOf(userId))
    expect(candidates).toEqual([expect.objectContaining({ kind: 'PORTFOLIO', id: pf.id, freePct: 0, goalId: null })])

    await unlinkPortfolioFromGoal(userId, pf.id, g1.id)
    expect(await shares()).toEqual([['แต่งงาน', 40]])
    expect((await getUnassignedMoney(userId, await valuationOf(userId))).totalThb).toBe(60_000)

    await deleteGoal(userId, g2.id)
    expect(await shares()).toEqual([])
    expect(await db.select().from(goalAllocations).where(eq(goalAllocations.userId, userId))).toEqual([])
    expect((await getUnassignedMoney(userId, await valuationOf(userId))).totalThb).toBe(100_000)
  })

  it('GOAL-08: a split above 100 %, a repeated goal, an empty share, someone else’s goal or portfolio are refused', async () => {
    const userId = await t.user()
    const stranger = await t.user()
    const { pf } = await driftedPortfolio(userId)
    const g1 = await createGoal(userId, goalInput('เกษียณ'))
    const g2 = await createGoal(userId, goalInput('แต่งงาน'))
    const theirs = await createGoal(stranger, goalInput('ของคนอื่น'))
    await expect(setPortfolioSplit(userId, pf.id, [{ goalId: g1.id, sharePct: 70 }, { goalId: g2.id, sharePct: 30.5 }])).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(setPortfolioSplit(userId, pf.id, [{ goalId: g1.id, sharePct: 40 }, { goalId: g1.id, sharePct: 40 }])).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(setPortfolioSplit(userId, pf.id, [{ goalId: g1.id, sharePct: 0 }])).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(setPortfolioSplit(userId, pf.id, [{ goalId: theirs.id, sharePct: 50 }])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(setPortfolioSplit(stranger, pf.id, [{ goalId: theirs.id, sharePct: 50 }])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await db.select().from(goalAllocations).where(eq(goalAllocations.portfolioId, pf.id))).toEqual([])
    expect(await journal(userId)).toEqual([])
  })

  it('GOAL-08: a bucket’s portfolio is never split and counts once for the bucket’s goal — also after a re-link and an archive', async () => {
    const userId = await t.user()
    const g0 = await createGoal(userId, goalInput('เกษียณ'))
    const g1 = await createGoal(userId, goalInput('แต่งงาน'))
    // the frozen pre-GOAL-08 column still points at g0 — it must not count any more
    const bucketPf = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true, name: 'เงินพัก', goalId: g0.id })
    await addTx(userId, bucketPf.id, 'DEPOSIT', '2026-02-01', { amount: 20_000 })
    const [bucket] = await db
      .insert(buckets)
      .values({ userId, portfolioId: bucketPf.id, name: 'ก้อนแต่งงาน', targetAmount: '50000', dueDate: '2027-01-01', linkedGoalId: g0.id })
      .returning()
    const totals = async () => Object.fromEntries((await getGoalSummaries(userId, await valuationOf(userId))).map((g) => [g.name, g.currentValueThb]))

    await linkBucketToGoal(userId, bucket!.id, g1.id)
    expect(await totals()).toEqual({ เกษียณ: 0, แต่งงาน: 20_000 })
    await expect(setPortfolioSplit(userId, bucketPf.id, [{ goalId: g0.id, sharePct: 50 }])).rejects.toMatchObject({ code: 'VALIDATION' })
    expect((await getPortfolioSplit(userId, bucketPf.id, await valuationOf(userId)))!.bucketBacked).toBe(true)
    expect((await getUnassignedMoney(userId, await valuationOf(userId))).totalThb).toBe(0)

    // archived with money left: the portfolio stays as an ordinary one and keeps serving the goal
    expect(await archiveBucket(userId, bucket!.id)).toEqual({ portfolioKept: true })
    const [g] = (await getGoalSummaries(userId, await valuationOf(userId))).filter((x) => x.name === 'แต่งงาน')
    expect(g!.links).toEqual([expect.objectContaining({ kind: 'PORTFOLIO', id: bucketPf.id, sharePct: 100, valueThb: 20_000 })])

    await restoreBucket(userId, bucket!.id)
    expect(await db.select().from(goalAllocations).where(eq(goalAllocations.portfolioId, bucketPf.id))).toEqual([])
    expect(await totals()).toEqual({ เกษียณ: 0, แต่งงาน: 20_000 })
  })

  it('GOAL-08: money leaving a portfolio shared by several goals raises one reminder, gone once the split is edited', async () => {
    const userId = await t.user()
    const { pf, a } = await driftedPortfolio(userId) // 100,000 THB, sales count as money out (cash not tracked)
    const retire = await createGoal(userId, goalInput('เกษียณ'))
    const wedding = await createGoal(userId, goalInput('แต่งงาน'))
    await makeAllocation(userId, pf.id, retire.id, 100)
    const sell = async (date: string, quantity: number) => {
      await addTx(userId, pf.id, 'SELL', date, { instrumentId: a.id, quantity, price: 100 })
      await rebuildSnapshots(userId, { today: TODAY })
    }

    // one goal only: nothing to split, so nothing to review
    await sell('2026-06-08', 50)
    await run(userId)
    expect(await actionsOf(userId, 'GOAL_SPLIT_REVIEW')).toEqual([])

    // shared, but 5 % out is below the 10 % threshold
    await db.update(goalAllocations).set({ sharePct: '70', updatedAt: new Date('2026-06-01T00:00:00Z') }).where(eq(goalAllocations.portfolioId, pf.id))
    await db.insert(goalAllocations).values({ userId, portfolioId: pf.id, goalId: wedding.id, sharePct: '30', updatedAt: new Date('2026-06-01T00:00:00Z') })
    await run(userId)
    expect(await actionsOf(userId, 'GOAL_SPLIT_REVIEW')).toEqual([])

    await sell('2026-06-09', 150) // 20,000 out of 100,000 in the window
    await run(userId)
    await run(userId) // idempotent
    const [item] = await actionsOf(userId, 'GOAL_SPLIT_REVIEW')
    expect(await actionsOf(userId, 'GOAL_SPLIT_REVIEW')).toHaveLength(1)
    expect(item).toMatchObject({ severity: 'INFO', dedupeKey: `goal-split:${pf.id}:2026-06-09`, payload: { outflowThb: 20_000, outflowPct: 20, largestOutflowDate: '2026-06-09' } })
    expect(item!.title).toContain('พอร์ตทดสอบ')
    expect(item!.body).toContain('เกษียณ 70% · แต่งงาน 30%')
    expect(item!.ref).toMatchObject({ portfolioId: pf.id })
    // an INFO reminder does not change the traffic light of the portfolio
    expect((await getPortfolioStatuses(userId, await valuationOf(userId))).get(pf.id)?.status ?? 'GREEN').toBe('GREEN')

    // the owner says whose money it was → the reminder is finished
    await setPortfolioSplit(userId, pf.id, [{ goalId: retire.id, sharePct: 87.5 }, { goalId: wedding.id, sharePct: 12.5 }])
    await run(userId)
    expect(await actionsOf(userId, 'GOAL_SPLIT_REVIEW')).toEqual([])
    expect(await actionsOf(userId, 'GOAL_SPLIT_REVIEW', ['EXPIRED'])).toHaveLength(1)
  })
})

describe('GOAL-07 (proposed) planned events of a goal', () => {
  it('GOAL-07: events are saved on the goal and change its projection, verdict and required contribution', async () => {
    const userId = await t.user()
    const goal = await createGoal(userId, { name: 'เกษียณ', targetAmount: 480_000, targetDate: '2029-06-10', expectedReturnPct: 0, monthlyContribution: 10_000 })
    const v = (await ctxFor(userId)).valuation
    const summary = async () => (await getGoalSummaries(userId, v))[0]!
    // 36 months × 10,000 at 0 %
    expect(await summary()).toMatchObject({
      projectedValueThb: 360_000,
      verdict: 'BEHIND',
      requiredMonthly: 13_333.33,
      monthlyNow: 10_000,
      shortfallDate: null,
      plan: { events: [], contributionGrowthPct: 0, inflationPct: 2 },
    })

    // a car in a year: 100,000 down, then 2,000 × 12
    const car = await saveGoalEvent(userId, goal.id, { name: ' ซื้อรถ ', kind: 'PURCHASE', date: '2027-06-10', lumpSum: -100_000, monthly: -2_000, monthlyFrom: '2027-07-10', monthlyCount: 12 })
    expect(car).toMatchObject({ name: 'ซื้อรถ', lumpSum: -100_000, monthly: -2_000, monthlyCount: 12 })
    expect(await summary()).toMatchObject({ projectedValueThb: 236_000, requiredMonthly: 16_777.78 })
    // a loan that ends in two years: 5,000 more a month from month 24 to 36
    await saveGoalEvent(userId, goal.id, { name: 'หนี้บ้านหมด', kind: 'DEBT_END', date: '2028-06-10', monthly: 5_000 })
    let g = await summary()
    expect(g).toMatchObject({ projectedValueThb: 301_000, requiredMonthly: 14_972.22, extraMonthlyNeeded: 4_972.22, verdict: 'BEHIND', monthlyNow: 10_000 })
    expect(g.plan.events.map((e) => e.name)).toEqual(['ซื้อรถ', 'หนี้บ้านหมด'])

    // editing keeps the id and the order
    await saveGoalEvent(userId, goal.id, { id: car.id, name: 'ซื้อรถ', kind: 'PURCHASE', date: '2027-06-10', lumpSum: -50_000 })
    g = await summary()
    expect(g.projectedValueThb).toBe(375_000)
    expect(g.plan.events[0]).toMatchObject({ id: car.id, lumpSum: -50_000, monthly: 0, monthlyCount: null })

    // the assumptions and the goal form leave the events alone
    await updateGoalAssumptions(userId, goal.id, { expectedReturnPct: 0, monthlyContribution: 10_000, contributionGrowthPct: 5, inflationPct: 3 })
    await updateGoal(userId, goal.id, { name: 'เกษียณ', targetAmount: 480_000, targetDate: '2029-06-10', expectedReturnPct: 0, monthlyContribution: 10_000 })
    g = await summary()
    expect(g.plan).toMatchObject({ contributionGrowthPct: 5, inflationPct: 3 })
    expect(g.plan.events).toHaveLength(2)
    expect(g.projectedValueThb).toBeGreaterThan(375_000)

    await expect(saveGoalEvent(userId, goal.id, { name: 'ว่าง', kind: 'WITHDRAW', date: '2027-01-01' })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(saveGoalEvent(userId, goal.id, { name: 'x', kind: 'ADJUST', date: '2027-01-01', monthly: 1, monthlyCount: 0 })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(saveGoalEvent(userId, goal.id, { id: crypto.randomUUID(), name: 'x', kind: 'WITHDRAW', date: '2027-01-01', lumpSum: -1 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const stranger = await t.user()
    await expect(saveGoalEvent(stranger, goal.id, { name: 'x', kind: 'WITHDRAW', date: '2027-01-01', lumpSum: -1 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(deleteGoalEvent(stranger, goal.id, car.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await deleteGoalEvent(userId, goal.id, car.id)
    expect((await summary()).plan.events.map((e) => e.name)).toEqual(['หนี้บ้านหมด'])
  })

  it('GOAL-07: money that runs out before an event shows as a shortfall on the goal', async () => {
    const userId = await t.user()
    const goal = await createGoal(userId, { name: 'เกษียณ', targetAmount: 480_000, targetDate: '2029-06-10', expectedReturnPct: 0, monthlyContribution: 10_000 })
    await saveGoalEvent(userId, goal.id, { name: 'ถอนก้อน', kind: 'WITHDRAW', date: '2026-09-01', lumpSum: -100_000 })
    const [g] = await getGoalSummaries(userId, (await ctxFor(userId)).valuation)
    expect(g).toMatchObject({ shortfallDate: '2026-09-10', projectedValueThb: 260_000 })
  })

  it('GOAL-07: a reminder comes 30 days before an event, stays done once handled, returns when the event moves and goes with the goal', async () => {
    const userId = await t.user()
    const goal = await createGoal(userId, { name: 'เกษียณ', targetAmount: 480_000, targetDate: '2029-06-10', expectedReturnPct: 0, monthlyContribution: 10_000 })
    const event = await saveGoalEvent(userId, goal.id, { name: 'งานแต่ง', kind: 'WITHDRAW', date: '2026-08-01', lumpSum: -50_000 })
    const open = () => actionsOf(userId, 'GOAL_EVENT')

    await run(userId, '2026-06-10')
    expect(await open()).toEqual([])

    await run(userId, '2026-07-05')
    let items = await open()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      severity: 'NORMAL',
      dedupeKey: `goal-event:${goal.id}:${event.id}:start:2026-08-01`,
      dueDate: '2026-08-01',
      title: 'อีก 27 วัน ถึง "งานแต่ง" ในแผนของเป้าหมาย "เกษียณ"',
      ref: { goalId: goal.id, href: `/goals/${goal.id}#events` },
      payload: { eventDate: '2026-08-01', withdrawThb: 50_000 },
    })
    // amounts stay out of the title (it is pushed to the lock screen)
    expect(items[0]!.title).not.toMatch(/50,000/)
    expect(items[0]!.body).toMatch(/ถอนเงินออกจากเป้าหมายนี้ ฿?50,000/)

    await decideAction(userId, items[0]!.id, 'DONE')
    await run(userId, '2026-07-20')
    expect(await open()).toEqual([])
    expect((await getAction(userId, items[0]!.id)).status).toBe('DONE')

    // moved → a new reminder for the new date
    await saveGoalEvent(userId, goal.id, { id: event.id, name: 'งานแต่ง', kind: 'WITHDRAW', date: '2026-08-10', lumpSum: -50_000 })
    await evaluateGoalEvents(userId, '2026-07-20')
    items = await open()
    expect(items.map((i) => i.dedupeKey)).toEqual([`goal-event:${goal.id}:${event.id}:start:2026-08-10`])
    await run(userId, '2026-08-10')
    expect((await open())[0]!.title).toBe('วันนี้ถึง "งานแต่ง" ในแผนของเป้าหมาย "เกษียณ"')
    // two weeks after the date it is gone
    await run(userId, '2026-08-25')
    expect(await open()).toEqual([])
    expect(await actionsOf(userId, 'GOAL_EVENT', ['EXPIRED'])).toHaveLength(1)

    // instalments: one reminder at the start, one for the last payment
    const car = await saveGoalEvent(userId, goal.id, { name: 'ผ่อนรถ', kind: 'PURCHASE', date: '2026-09-10', monthly: -2_000, monthlyCount: 3 })
    await run(userId, '2026-10-20')
    items = await open()
    expect(items.map((i) => i.dedupeKey)).toEqual([`goal-event:${goal.id}:${car.id}:end:2026-11-10`])
    expect(items[0]!.title).toBe('อีก 21 วัน "ผ่อนรถ" ครบงวดสุดท้าย — ในแผนของเป้าหมาย "เกษียณ"')
    expect(items[0]!.payload).toMatchObject({ monthlyLessThb: 2_000, instalments: 3 })

    await deleteGoal(userId, goal.id)
    expect(await open()).toEqual([])
  })
})

