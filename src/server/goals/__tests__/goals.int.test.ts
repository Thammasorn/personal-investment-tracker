import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { actionItems, alertRules, buckets, instruments, investmentPolicies, journalEntries, transactions } from '@/db/schema'
import { getAction, listActions } from '@/server/core/inbox'
import { confirmTransaction } from '@/server/core/ledger-write'
import type { RuleContext } from '@/server/core/rules'
import { getSettings } from '@/server/core/settings'
import { getPortfolioStatuses } from '@/server/core/status'
import { computeValuation } from '@/server/core/valuation'
import { decideInboxItem } from '@/server/dashboard/inbox'
import {
  createGoal,
  deleteGoal,
  draftRebalance,
  getDriftReport,
  getDriftReports,
  getGoalSummaries,
  getPolicy,
  linkBucketToGoal,
  linkPortfolioToGoal,
  listLinkCandidates,
  listPolicyVersions,
  savePolicy,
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
    expect(action!.body).toContain('ขาย A ประมาณ ฿6,000')
    const payload = action!.payload as { outOfBand: { label: string; actualPct: number; amountToTargetThb: number }[]; plan: PlanView }
    const over = payload.outOfBand.find((i) => i.label === 'A')!
    expect(over.actualPct).toBe(36)
    expect(over.amountToTargetThb).toBe(-6000) // 6 % of 100,000 must go to be back at 30 %
    const sell = payload.plan.trades.find((x) => x.action === 'SELL')!
    expect(sell).toMatchObject({ label: 'A', amountThb: 6000, units: 60, afterPct: 30 })
    expect(payload.plan.trades.find((x) => x.action === 'BUY')).toMatchObject({ label: 'B', amountThb: 6000, units: 60 })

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
    expect(drafts.find((d) => d.type === 'SELL')).toMatchObject({ instrumentId: a.id, quantity: '60.00000000', price: '100.000000' })
    expect(drafts.find((d) => d.type === 'BUY')).toMatchObject({ instrumentId: b.id, quantity: '60.00000000', price: '100.000000' })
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
    // the toggle on the strategy page: sell-first variant still says "sell 6,000 of A"
    expect(report.planSellFirst.trades.find((x) => x.action === 'SELL')).toMatchObject({ label: 'A', amountThb: 6000 })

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
    expect(g!.links.map((l) => [l.kind, l.valueThb])).toEqual([['PORTFOLIO', 100_000], ['BUCKET', 20_000]])
    // 36 months × 5,000 at 0 % → 300,000 → short of 480,000
    expect(g).toMatchObject({ monthsLeft: 36, projectedValueThb: 300_000, verdict: 'BEHIND', requiredMonthly: 10_000, extraMonthlyNeeded: 5_000 })

    // GOAL-02: adjustable assumptions change the verdict
    await updateGoalAssumptions(userId, goal.id, { expectedReturnPct: 0, monthlyContribution: 10_000 })
    ;[g] = await getGoalSummaries(userId, v2)
    expect(g!.verdict).toBe('ON_TRACK')

    const candidates = await listLinkCandidates(userId, v2)
    expect(candidates.map((c) => [c.kind, c.goalName])).toEqual([['PORTFOLIO', 'ดาวน์คอนโด'], ['BUCKET', 'ดาวน์คอนโด']])

    await updateGoal(userId, goal.id, { name: 'ดาวน์บ้าน', targetAmount: 240_000, targetDate: '2029-06-10' })
    await linkBucketToGoal(userId, bucket!.id, null)
    ;[g] = await getGoalSummaries(userId, v2)
    expect(g).toMatchObject({ name: 'ดาวน์บ้าน', currentValueThb: 100_000, targetAmount: 240_000 })

    const stranger = await t.user()
    await expect(linkPortfolioToGoal(stranger, pf.id, null)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(deleteGoal(stranger, goal.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await deleteGoal(userId, goal.id)
    expect(await getGoalSummaries(userId, v2)).toEqual([])
    const open = await db.select().from(actionItems).where(eq(actionItems.userId, userId))
    expect(open).toEqual([])
  })
})
