import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { makeInstrument, setPrice } from '../../../../tests/helpers/factories'
import { bucketLadderRules, buckets, portfolios, transactions, userSettings } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import { D } from '@/domain/money'
import { isVolatile } from '@/domain/sinking'
import { listActions } from '@/server/core/inbox'
import { createTransaction } from '@/server/core/ledger-write'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { getBucketDetail } from '../detail'
import { archiveBucket, confirmContribution, createBucket, payBucket, saveLadder } from '../mutations'
import { evaluate } from '../rules'
import { getBucketSummaries, loadBucketStates, planFor } from '../state'

const t = useTestDb()

async function runRules(userId: string, today: ISODate) {
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  await evaluate({ userId, today, valuation, settings })
}

const open = async (userId: string, kind: string) => listActions(userId, { status: ['OPEN'], kinds: [kind] })

describe('buckets service', () => {
  it('SINK-01: creating a bucket creates its cash-tracked SINKING_FUND portfolio, the default ladder and the opening balance', async () => {
    const userId = await t.user()
    const today = '2026-03-10'
    const b = await createBucket(
      userId,
      { name: 'ลดหย่อนปลายปี', purpose: 'TAX_FUND', targetAmount: 216000, dueDate: '2026-12-20', monthlyContribution: 18000, contributionDay: 25, startDate: '2026-01-01', openingBalance: 36000, linkedTaxYear: 2026 },
      { today },
    )
    const [pf] = await t.db.select().from(portfolios).where(eq(portfolios.id, b.portfolioId!))
    expect(pf).toMatchObject({ type: 'SINKING_FUND', trackCash: true, currency: 'THB', userId })
    const ladder = await t.db.select().from(bucketLadderRules).where(eq(bucketLadderRules.bucketId, b.id))
    expect(ladder.length).toBeGreaterThanOrEqual(3)
    const opening = await t.db.select().from(transactions).where(eq(transactions.portfolioId, pf!.id))
    expect(opening).toHaveLength(1)
    expect(opening[0]).toMatchObject({ type: 'DEPOSIT', tradeDate: '2025-12-31' })

    const [s] = await getBucketSummaries(userId, { today })
    expect(s).toMatchObject({ id: b.id, balance: 36000, targetAmount: 216000, linkedTaxYear: 2026, idleCash: 36000 })
    // Jan + Feb contributions were never recorded → behind the plan; Mar…Nov (9 transfers, the
    // 25 Dec one is after the due date) leave the projection 18,000 short of the target
    expect(s!.expectedNow).toBe(36000 + 2 * 18000)
    expect(s!.remainingContributions).toBe(9)
    expect(s!.onTrack).toBe(false)
    expect(s!.projectedShortfall).toBe(216000 - 36000 - 9 * 18000)

    await expect(createBucket(userId, { name: 'x', targetAmount: 1, dueDate: '2026-01-01', startDate: '2026-02-01' }, { today })).rejects.toThrow(/หลังวันเริ่มรอบ/)
  })

  it('SINK-02 / Flow B: monthly reminder → confirm → DEPOSIT and a placement plan for exactly that amount', async () => {
    const userId = await t.user()
    const today = '2026-03-27'
    const b = await createBucket(
      userId,
      { name: 'ประกัน', purpose: 'INSURANCE', targetAmount: 36000, dueDate: '2026-12-25', monthlyContribution: 3000, contributionDay: 25, startDate: '2026-01-01', openingBalance: 6000 },
      { today },
    )
    await runRules(userId, today)
    const reminders = await open(userId, 'BUCKET_CONTRIBUTION')
    expect(reminders).toHaveLength(1)
    expect(reminders[0]!.dedupeKey).toBe(`bucket:${b.id}:contribution:2026-03`)

    const res = await confirmContribution(userId, { id: b.id, amount: 3000, date: '2026-03-25' }, { today })
    const [tx] = await t.db.select().from(transactions).where(eq(transactions.id, res.transactionId))
    expect(tx).toMatchObject({ type: 'DEPOSIT', status: 'CONFIRMED' })
    expect(Number(tx!.amount)).toBe(3000)
    expect(res.summary.balance).toBe(9000)
    expect(res.summary.contributionOverdue).toBe(false)
    expect(res.plan.basis).toBe('CONTRIBUTION')
    expect(res.plan.amount).toBe(3000)
    expect(res.plan.safeAmount + res.plan.volatileAmount).toBeCloseTo(3000, 2)
    expect(res.plan.expectedReturn).toBeGreaterThan(0)
    expect(res.plan.worstCaseLoss).toBeGreaterThanOrEqual(0)
    // the reminder was answered, not just expired
    expect(await open(userId, 'BUCKET_CONTRIBUTION')).toHaveLength(0)
    const done = await listActions(userId, { status: ['DONE'], kinds: ['BUCKET_CONTRIBUTION'] })
    expect(done).toHaveLength(1)

    await expect(confirmContribution(userId, { id: b.id, amount: 3000, date: '2099-01-01' }, { today })).rejects.toThrow(/อนาคต/)
  })

  it('SINK-03/BR-06: due in 2 months — no stock or equity fund is suggested and glide-down fires; selling resolves it', async () => {
    const userId = await t.user()
    // the most aggressive profile still must not get volatile suggestions inside the minimum rung
    await t.db.update(userSettings).set({ riskLevel: 5 }).where(eq(userSettings.userId, userId))
    const stock = await makeInstrument({ assetClass: 'EQUITY' })
    await setPrice(stock.id, '2026-06-01', 50)
    await setPrice(stock.id, '2026-10-19', 52)

    const b = await createBucket(
      userId,
      { name: 'ลดหย่อนปลายปี', purpose: 'TAX_FUND', targetAmount: 216000, dueDate: '2026-12-20', monthlyContribution: 18000, contributionDay: 25, startDate: '2026-01-01', openingBalance: 150000 },
      { today: '2026-06-01' },
    )
    await createTransaction(userId, { portfolioId: b.portfolioId!, type: 'BUY', tradeDate: '2026-06-02', instrumentId: stock.id, quantity: 300, price: 50 })

    const today = '2026-10-20'
    const [state] = await loadBucketStates(userId, { today })
    expect(state!.rung.isMinimum).toBe(true)
    // idle cash plan and next-contribution plan: no volatile class anywhere
    for (const plan of [planFor(state!, state!.split.cash, 'IDLE_CASH', true), planFor(state!, D(18000), 'NEXT_CONTRIBUTION', false)]) {
      expect(plan.volatileAmount).toBe(0)
      expect(plan.volatileClasses).toEqual([])
      expect(plan.safeClasses.some(isVolatile)).toBe(false)
      expect(plan.reasons).toContain('MIN_RUNG')
    }
    const detail = await getBucketDetail(userId, b.id, { today })
    expect(detail.summary.rung.allowedVolatile).toEqual([])
    expect(detail.dividends.visible).toBe(false)

    await runRules(userId, today)
    const glide = await open(userId, 'GLIDE_DOWN')
    expect(glide).toHaveLength(1)
    expect(glide[0]).toMatchObject({ severity: 'CRITICAL' })
    expect(Number((glide[0]!.payload as { amountToMove: number }).amountToMove)).toBeCloseTo(300 * 52, 2)
    // BR-06: never a placement nudge inside the minimum rung
    expect(await open(userId, 'BUCKET_PLACEMENT')).toHaveLength(0)

    await createTransaction(userId, { portfolioId: b.portfolioId!, type: 'SELL', tradeDate: today, instrumentId: stock.id, quantity: 300, price: 52 })
    await runRules(userId, today)
    expect(await open(userId, 'GLIDE_DOWN')).toHaveLength(0)
    const [after] = await getBucketSummaries(userId, { today })
    expect(after!.glide.severity).toBe('NONE')
    expect(after!.volatile).toBe(0)
  })

  it('SINK-04: far from the due date the plan allows a capped volatile slice and a placement nudge', async () => {
    const userId = await t.user()
    await t.db.update(userSettings).set({ riskLevel: 4 }).where(eq(userSettings.userId, userId))
    const today = '2026-02-10'
    const b = await createBucket(
      userId,
      { name: 'ทริป', targetAmount: 120000, dueDate: '2027-01-31', recurrence: 'NONE', monthlyContribution: 10000, contributionDay: 5, startDate: '2026-01-01', openingBalance: 30000 },
      { today },
    )
    await createTransaction(userId, { portfolioId: b.portfolioId!, type: 'DEPOSIT', tradeDate: '2026-02-05', amount: 10000 })
    const [state] = await loadBucketStates(userId, { today })
    expect(state!.rung.isMinimum).toBe(false)
    const plan = planFor(state!, state!.split.cash, 'IDLE_CASH', true)
    expect(plan.mode).toBe('MIXED')
    expect(plan.volatileAmount).toBeLessThanOrEqual((40000 * plan.capPct) / 100 + 0.01)
    expect(plan.worstCaseLoss).toBeCloseTo((plan.volatileAfter * plan.shockPct) / 100, 2)
    await runRules(userId, today)
    expect(await open(userId, 'BUCKET_PLACEMENT')).toHaveLength(1)
  })

  it('SINK-03: a ladder whose minimum rung allows volatile assets is rejected', async () => {
    const userId = await t.user()
    const b = await createBucket(userId, { name: 'x', targetAmount: 1000, dueDate: '2026-12-31', startDate: '2026-01-01' }, { today: '2026-02-01' })
    await expect(
      saveLadder(userId, {
        id: b.id,
        rungs: [
          { minMonths: 0, maxMonths: 6, allowedAssetClasses: ['CASH', 'EQUITY'], maxRiskyPct: 10, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 5 },
          { minMonths: 6, maxMonths: null, allowedAssetClasses: ['MONEY_MARKET'], maxRiskyPct: 0, expectedSafeYieldPct: 1.5, expectedRiskyYieldPct: 0 },
        ],
      }),
    ).rejects.toThrow(/ห้ามมีสินทรัพย์ที่ราคาผันผวน/)
  })

  it('SINK-08: "จ่ายแล้ว" withdraws and rolls a YEARLY bucket (due date, policies, tax year) to the next cycle', async () => {
    const userId = await t.user()
    const b = await createBucket(
      userId,
      { name: 'ประกัน', purpose: 'INSURANCE', targetAmount: 34500, dueDate: '2026-11-30', monthlyContribution: 3000, startDate: '2026-01-01', openingBalance: 36000, linkedTaxYear: 2026 },
      { today: '2026-02-01' },
    )
    await t.db
      .update(buckets)
      .set({ policies: [{ name: 'ชีวิต', premium: 22000, dueDate: '2026-11-30', kind: 'LIFE' }, { name: 'สุขภาพ', premium: 12500, dueDate: '2027-03-01', kind: 'HEALTH' }] })
      .where(eq(buckets.id, b.id))

    await expect(payBucket(userId, { id: b.id, amount: 99999, date: '2026-11-28' }, { today: '2026-11-28' })).rejects.toThrow(/ไม่พอจ่าย/)
    const res = await payBucket(userId, { id: b.id, amount: 34500, date: '2026-11-28' }, { today: '2026-11-28' })
    expect(res).toMatchObject({ next: { dueDate: '2027-11-30', startDate: '2026-11-29' }, archived: false })
    const [row] = await t.db.select().from(buckets).where(eq(buckets.id, b.id))
    expect(row).toMatchObject({ dueDate: '2027-11-30', startDate: '2026-11-29', linkedTaxYear: 2027, archivedAt: null })
    expect(row!.policies.map((p) => p.dueDate)).toEqual(['2027-11-30', '2027-03-01'])
    const [w] = await t.db.select().from(transactions).where(and(eq(transactions.portfolioId, b.portfolioId!), eq(transactions.type, 'WITHDRAW')))
    expect(w).toBeDefined()
    const [s] = await getBucketSummaries(userId, { today: '2026-11-28' })
    expect(s!.balance).toBe(1500)
    expect(s!.dueDate).toBe('2027-11-30')
  })

  it('one-off bucket is archived after payment; archiving an empty bucket archives its portfolio', async () => {
    const userId = await t.user()
    const b = await createBucket(userId, { name: 'ทริป', targetAmount: 10000, dueDate: '2026-05-01', recurrence: 'NONE', startDate: '2026-01-01', openingBalance: 10000 }, { today: '2026-02-01' })
    const res = await payBucket(userId, { id: b.id, amount: 10000, date: '2026-04-30' }, { today: '2026-04-30' })
    expect(res).toMatchObject({ next: null, archived: true })
    expect(await getBucketSummaries(userId, { today: '2026-04-30' })).toHaveLength(0)

    const c = await createBucket(userId, { name: 'ว่าง', targetAmount: 1000, dueDate: '2026-12-01', startDate: '2026-01-01' }, { today: '2026-02-01' })
    expect(await archiveBucket(userId, c.id)).toEqual({ portfolioKept: false })
    const [pf] = await t.db.select().from(portfolios).where(eq(portfolios.id, c.portfolioId!))
    expect(pf!.archivedAt).not.toBeNull()
  })
})
