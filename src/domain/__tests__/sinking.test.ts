import { describe, expect, it } from 'vitest'
import { DEFAULT_LADDER } from '../defaults'
import { D } from '../money'
import {
  buildSchedule,
  contributionDates,
  dividendCapture,
  glideDown,
  isVolatile,
  monthsUntil,
  nextRungChange,
  normalizeLadder,
  riskCapFactor,
  rollCycle,
  rungFor,
  splitBucket,
  validateLadder,
  yearlySummary,
  yieldPlan,
  type RungInput,
  type ScheduleInput,
} from '../sinking'

const n = (v: { toNumber: () => number }) => Number(v.toNumber().toFixed(2))

describe('monthsUntil', () => {
  it('SINK-03: counts whole calendar months plus a fraction of the leftover days', () => {
    expect(monthsUntil('2026-09-20', '2026-12-20')).toBe(3)
    expect(monthsUntil('2026-10-20', '2026-12-20')).toBe(2)
    expect(monthsUntil('2026-12-05', '2026-12-20')).toBeCloseTo(15 / 30.4375, 5)
    expect(monthsUntil('2026-09-21', '2026-12-20')).toBeGreaterThan(2.9)
    expect(monthsUntil('2026-09-21', '2026-12-20')).toBeLessThan(3)
  })
  it('SINK-03: a due date today or in the past is 0 months away', () => {
    expect(monthsUntil('2026-12-20', '2026-12-20')).toBe(0)
    expect(monthsUntil('2026-12-25', '2026-12-20')).toBe(0)
  })
})

describe('ladder', () => {
  it('SINK-03: the default ladder is valid and sorted', () => {
    expect(validateLadder(DEFAULT_LADDER)).toEqual([])
    const reversed = [...DEFAULT_LADDER].reverse()
    expect(normalizeLadder(reversed).map((r) => r.minMonths)).toEqual([0, 3, 6])
  })

  it('SINK-03: an empty ladder falls back to the product default', () => {
    expect(normalizeLadder([])).toHaveLength(DEFAULT_LADDER.length)
    expect(rungFor([], 1).isMinimum).toBe(true)
  })

  it('SINK-03: picks the rung by months until due (min ≤ m < max)', () => {
    expect(rungFor(DEFAULT_LADDER, 0).index).toBe(0)
    expect(rungFor(DEFAULT_LADDER, 2.99).index).toBe(0)
    expect(rungFor(DEFAULT_LADDER, 3).index).toBe(1)
    expect(rungFor(DEFAULT_LADDER, 5.9).index).toBe(1)
    expect(rungFor(DEFAULT_LADDER, 6).index).toBe(2)
    expect(rungFor(DEFAULT_LADDER, 40).index).toBe(2)
  })

  it('SINK-03/BR-06: a bucket due in 2 months allows no stock or equity fund at all', () => {
    const rung = rungFor(DEFAULT_LADDER, 2)
    expect(rung.isMinimum).toBe(true)
    expect(rung.allowedVolatile).toEqual([])
    expect(rung.allowedAssetClasses.some(isVolatile)).toBe(false)
    expect(rung.maxRiskyPct.toNumber()).toBe(0)
    expect(rung.allowedSafe).toEqual(['CASH', 'DEPOSIT', 'MONEY_MARKET'])
  })

  it('BR-06: the minimum rung stays safe even if the stored row was tampered with', () => {
    const hacked: RungInput[] = [
      { minMonths: 0, maxMonths: 3, allowedAssetClasses: ['CASH', 'EQUITY', 'FUND_EQUITY'], maxRiskyPct: 50, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 8 },
      { minMonths: 3, maxMonths: null, allowedAssetClasses: ['CASH', 'EQUITY'], maxRiskyPct: 30, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 8 },
    ]
    const rung = rungFor(hacked, 2)
    expect(rung.allowedVolatile).toEqual([])
    expect(rung.maxRiskyPct.toNumber()).toBe(0)
    expect(rung.expectedRiskyYieldPct.toNumber()).toBe(0)
    expect(validateLadder(hacked)).toContain('MIN_RUNG_VOLATILE')
  })

  it('SINK-03: > 6 months allows a capped share of dividend stocks / funds', () => {
    const rung = rungFor(DEFAULT_LADDER, 8)
    expect(rung.maxRiskyPct.toNumber()).toBe(25)
    expect(rung.allowedVolatile).toEqual(['EQUITY', 'ETF', 'FUND_EQUITY', 'FUND_MIXED'])
    expect(rung.allowedSafe).toContain('FUND_SHORT_BOND')
  })

  it('SINK-03: a rung with a cap but no volatile class (or the reverse) is treated as safe-only', () => {
    const odd: RungInput[] = [
      { minMonths: 0, maxMonths: 3, allowedAssetClasses: ['CASH'], maxRiskyPct: 0, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 0 },
      { minMonths: 3, maxMonths: 6, allowedAssetClasses: ['CASH', 'MONEY_MARKET'], maxRiskyPct: 20, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 5 },
      { minMonths: 6, maxMonths: null, allowedAssetClasses: ['CASH', 'EQUITY'], maxRiskyPct: 0, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 5 },
    ]
    expect(rungFor(odd, 4).maxRiskyPct.toNumber()).toBe(0)
    expect(rungFor(odd, 9).allowedVolatile).toEqual([])
  })

  it('SINK-03: a ladder with a gap resolves to the nearest rung below (more conservative)', () => {
    const gap: RungInput[] = [
      { minMonths: 0, maxMonths: 2, allowedAssetClasses: ['CASH'], maxRiskyPct: 0, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 0 },
      { minMonths: 6, maxMonths: null, allowedAssetClasses: ['CASH', 'EQUITY'], maxRiskyPct: 30, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 5 },
    ]
    expect(rungFor(gap, 4).index).toBe(0)
    expect(validateLadder(gap)).toContain('NOT_CONTIGUOUS')
  })

  it('SINK-03: validateLadder reports every structural problem', () => {
    expect(validateLadder([])).toEqual(['EMPTY'])
    const bad: RungInput[] = [
      { minMonths: 1, maxMonths: 1, allowedAssetClasses: [], maxRiskyPct: 120, expectedSafeYieldPct: 1, expectedRiskyYieldPct: 0 },
      { minMonths: 4, maxMonths: 9, allowedAssetClasses: ['CASH'], maxRiskyPct: 0, expectedSafeYieldPct: -1, expectedRiskyYieldPct: 0 },
    ]
    const issues = validateLadder(bad)
    for (const code of ['START_NOT_ZERO', 'BAD_RANGE', 'NOT_CONTIGUOUS', 'LAST_NOT_OPEN', 'NO_ASSET_CLASS', 'PCT_RANGE', 'MIN_RUNG_VOLATILE'] as const) {
      expect(issues).toContain(code)
    }
  })

  it('SINK-06: nextRungChange gives the day the bucket drops into the stricter rung', () => {
    // due 20 Dec: leaves the > 6 month rung after 20 Jun, the 3–6 rung after 20 Sep
    expect(nextRungChange(DEFAULT_LADDER, '2026-03-01', '2026-12-20')).toMatchObject({ date: '2026-06-21' })
    const second = nextRungChange(DEFAULT_LADDER, '2026-07-01', '2026-12-20')!
    expect(second.date).toBe('2026-09-21')
    expect(second.rung.isMinimum).toBe(true)
    expect(nextRungChange(DEFAULT_LADDER, '2026-11-01', '2026-12-20')).toBeNull()
    expect(nextRungChange(DEFAULT_LADDER, '2027-01-01', '2026-12-20')).toBeNull()
  })

  it('SINK-03: the risk profile scales the cap down, never up', () => {
    expect(riskCapFactor(1).toNumber()).toBe(0)
    expect(riskCapFactor(2).toNumber()).toBe(0.4)
    expect(riskCapFactor(3).toNumber()).toBe(0.7)
    expect(riskCapFactor(4).toNumber()).toBe(1)
    expect(riskCapFactor(5).toNumber()).toBe(1)
    expect(riskCapFactor(null).toNumber()).toBe(0.4)
    expect(riskCapFactor(undefined).toNumber()).toBe(0.4)
  })
})

describe('splitBucket', () => {
  it('SINK-03: classifies holdings into idle cash, safe and volatile', () => {
    const s = splitBucket(30_000, [
      { key: 'mm', assetClass: 'MONEY_MARKET', value: 50_000 },
      { key: 'sb', assetClass: 'FUND_SHORT_BOND', value: 10_000 },
      { key: 'eq', assetClass: 'EQUITY', value: 10_000 },
    ])
    expect(n(s.total)).toBe(100_000)
    expect(n(s.cash)).toBe(30_000)
    expect(n(s.safe)).toBe(60_000)
    expect(n(s.volatile)).toBe(10_000)
    expect(n(s.earning)).toBe(70_000)
    expect(n(s.volatilePct)).toBe(10)
    expect(n(s.cashPct)).toBe(30)
    expect(n(s.safePct)).toBe(60)
  })
  it('SINK-03: an empty bucket has zero shares, negative cash is treated as none', () => {
    const s = splitBucket(-5, [])
    expect(n(s.total)).toBe(0)
    expect(n(s.volatilePct)).toBe(0)
  })
})

describe('buildSchedule', () => {
  const base: ScheduleInput = {
    startDate: '2026-01-01',
    dueDate: '2026-12-28',
    today: '2026-06-10',
    targetAmount: 216_000,
    monthlyContribution: 18_000,
    contributionDay: 25,
    openingBalance: 0,
    currentBalance: 90_000,
    actualByMonth: { '2026-01': 18_000, '2026-02': 36_000, '2026-03': 54_000, '2026-04': 72_000, '2026-05': 90_000 },
    depositedThisMonth: false,
  }

  it('SINK-02: contribution dates are the chosen day of every month inside the cycle', () => {
    expect(contributionDates('2026-01-01', '2026-12-28', 25)).toHaveLength(12)
    expect(contributionDates('2026-01-26', '2026-12-20', 25)).toEqual(
      ['02', '03', '04', '05', '06', '07', '08', '09', '10', '11'].map((m) => `2026-${m}-25`),
    )
    expect(contributionDates('2026-01-01', '2026-03-31', 99)[0]).toBe('2026-01-28')
    expect(contributionDates('2026-01-01', '2026-03-31', 0)[0]).toBe('2026-01-01')
  })

  it('SINK-02: on plan — expected vs actual per month and a projection that reaches the target', () => {
    const s = buildSchedule(base)
    expect(s.points).toHaveLength(12)
    expect(n(s.expectedNow)).toBe(90_000)
    expect(n(s.gapNow)).toBe(0)
    expect(s.remainingContributions).toBe(7)
    expect(s.nextContributionDate).toBe('2026-06-25')
    expect(s.contributionOverdue).toBe(false)
    expect(n(s.plannedAtDue)).toBe(216_000)
    expect(n(s.projectedAtDue)).toBe(216_000)
    expect(s.onTrack).toBe(true)
    expect(n(s.shortfall)).toBe(0)
    expect(n(s.extraPerContribution)).toBe(0)

    const march = s.points.find((p) => p.month === '2026-03')!
    expect(n(march.expected)).toBe(54_000)
    expect(n(march.actual!)).toBe(54_000)
    expect(march.projected).toBeNull()
    const june = s.points.find((p) => p.month === '2026-06')!
    expect(n(june.actual!)).toBe(90_000)
    expect(n(june.projected!)).toBe(108_000)
    const dec = s.points.at(-1)!
    expect(dec.actual).toBeNull()
    expect(n(dec.expected)).toBe(216_000)
    expect(n(dec.projected!)).toBe(216_000)
    expect(n(s.progressPct)).toBeCloseTo(41.67, 2)
  })

  it('SINK-02: a missed month shows as a shortfall with the top-up needed per remaining transfer', () => {
    const s = buildSchedule({ ...base, currentBalance: 72_000 })
    expect(n(s.gapNow)).toBe(-18_000)
    expect(n(s.projectedAtDue)).toBe(198_000)
    expect(n(s.shortfall)).toBe(18_000)
    expect(s.onTrack).toBe(false)
    expect(n(s.extraPerContribution)).toBeCloseTo(18_000 / 7, 2)
  })

  it('SINK-02: the contribution day has passed without a deposit → overdue, still counted in the projection', () => {
    const s = buildSchedule({ ...base, today: '2026-06-27' })
    expect(s.contributionOverdue).toBe(true)
    expect(s.nextContributionDate).toBe('2026-06-25')
    expect(n(s.expectedNow)).toBe(108_000)
    expect(n(s.projectedAtDue)).toBe(216_000)
  })

  it('SINK-02: once this month is recorded it is not expected again', () => {
    const s = buildSchedule({ ...base, today: '2026-06-27', currentBalance: 108_000, depositedThisMonth: true })
    expect(s.contributionOverdue).toBe(false)
    expect(s.remainingContributions).toBe(6)
    expect(s.nextContributionDate).toBe('2026-07-25')
    expect(n(s.projectedAtDue)).toBe(216_000)
    // an early deposit (before the contribution day) must not be double counted either
    const early = buildSchedule({ ...base, today: '2026-06-12', currentBalance: 108_000, depositedThisMonth: true })
    expect(n(early.projectedAtDue)).toBe(216_000)
  })

  it('SINK-02: a transfer that lands after the due date does not count — planned shortfall', () => {
    const s = buildSchedule({ ...base, dueDate: '2026-12-20', today: '2026-12-05', currentBalance: 198_000, depositedThisMonth: false })
    expect(s.dates).toHaveLength(11)
    expect(n(s.plannedAtDue)).toBe(198_000)
    expect(s.remainingContributions).toBe(0)
    expect(s.nextContributionDate).toBeNull()
    expect(n(s.shortfall)).toBe(18_000)
    expect(n(s.extraPerContribution)).toBe(18_000)
  })

  it('SINK-02: money carried into the cycle counts as the opening balance (surplus)', () => {
    const s = buildSchedule({
      startDate: '2026-12-01',
      dueDate: '2027-11-30',
      today: '2026-12-05',
      targetAmount: 36_000,
      monthlyContribution: 3_000,
      contributionDay: 25,
      openingBalance: 1_500,
      currentBalance: 1_500,
      actualByMonth: {},
      depositedThisMonth: false,
    })
    expect(n(s.expectedNow)).toBe(1_500)
    expect(n(s.plannedAtDue)).toBe(37_500)
    expect(n(s.projectedAtDue)).toBe(37_500)
    expect(n(s.surplus)).toBe(1_500)
    expect(s.onTrack).toBe(true)
    expect(s.points).toHaveLength(12)
  })

  it('SINK-02: overdue bucket, no contribution, zero target and a cycle that has not started yet', () => {
    const overdue = buildSchedule({ ...base, today: '2027-02-03', currentBalance: 200_000, actualByMonth: {} })
    expect(n(overdue.projectedAtDue)).toBe(200_000)
    expect(overdue.points.at(-1)!.month).toBe('2027-02')
    expect(n(overdue.points.at(-1)!.expected)).toBe(216_000)

    const noMonthly = buildSchedule({ ...base, monthlyContribution: 0 })
    expect(noMonthly.remainingContributions).toBe(0)
    expect(noMonthly.contributionOverdue).toBe(false)
    expect(n(noMonthly.projectedAtDue)).toBe(90_000)

    const noTarget = buildSchedule({ ...base, targetAmount: 0 })
    expect(n(noTarget.progressPct)).toBe(100)

    const future = buildSchedule({ ...base, startDate: '2026-08-01', today: '2026-06-10', currentBalance: 0, actualByMonth: {} })
    expect(future.points[0]!.month).toBe('2026-06')
    expect(n(future.projectedAtDue)).toBe(5 * 18_000)
  })
})

describe('yieldPlan', () => {
  const split = { cash: 0, safe: 60_000, volatile: 0 }
  const common = { targetAmount: 216_000, projectedAtDue: 216_000, baselineRatePct: 0.25 }

  it('SINK-04: 8 months out, risk level 4 — up to the rung cap goes to dividend assets, with return and worst case', () => {
    const p = yieldPlan({ ...common, ...split, amount: 18_000, amountInCash: false, monthsLeft: 8, rung: rungFor(DEFAULT_LADDER, 8), riskLevel: 4 })
    expect(p.mode).toBe('MIXED')
    // cap 25 % of 78,000 = 19,500 > the whole contribution → all of it could be volatile
    expect(n(p.volatileAmount)).toBe(18_000)
    const p2 = yieldPlan({ ...common, cash: 0, safe: 150_000, volatile: 30_000, amount: 18_000, amountInCash: false, monthsLeft: 8, rung: rungFor(DEFAULT_LADDER, 8), riskLevel: 4 })
    // cap 25 % of 198,000 = 49,500 → room 19,500 → 18,000
    expect(n(p2.volatileAmount)).toBe(18_000)
    const p3 = yieldPlan({ ...common, cash: 0, safe: 150_000, volatile: 40_000, amount: 18_000, amountInCash: false, monthsLeft: 8, rung: rungFor(DEFAULT_LADDER, 8), riskLevel: 4 })
    // cap 25 % of 208,000 = 52,000 → room 12,000
    expect(n(p3.volatileAmount)).toBe(12_000)
    expect(n(p3.safeAmount)).toBe(6_000)
    expect(n(p3.volatilePct)).toBeCloseTo(66.67, 2)
    expect(n(p3.safePct)).toBeCloseTo(33.33, 2)
    expect(p3.volatileClasses).toEqual(['EQUITY', 'ETF', 'FUND_EQUITY', 'FUND_MIXED'])
    expect(p3.safeClasses).toEqual(['DEPOSIT', 'MONEY_MARKET', 'FUND_SHORT_BOND'])
    // 6,000 × 1.6 % × 8/12 = 64 ; 12,000 × 5 % × 8/12 = 400
    expect(n(p3.expectedSafeReturn)).toBe(64)
    expect(n(p3.expectedVolatileReturn)).toBe(400)
    expect(n(p3.expectedReturn)).toBe(464)
    expect(n(p3.baselineReturn)).toBe(30)
    expect(n(p3.extraVsBaseline)).toBe(434)
    expect(n(p3.safeOnlyReturn)).toBe(192)
    // worst case: all volatile money (40,000 + 12,000) falls 15 % right before the due date
    expect(n(p3.volatileAfter)).toBe(52_000)
    expect(n(p3.worstCaseLoss)).toBe(7_800)
    expect(n(p3.worstCaseBalanceAtDue)).toBe(208_200)
    expect(n(p3.worstCaseShortfall)).toBe(7_800)
    expect(p3.reasons).toEqual([])
  })

  it('SINK-04: the risk profile lowers the cap (level 2 → 40 % of it, level 1 → none, unknown → cautious)', () => {
    const rung = rungFor(DEFAULT_LADDER, 8)
    const input = { ...common, cash: 0, safe: 82_000, volatile: 0, amount: 18_000, amountInCash: false, monthsLeft: 8, rung }
    const l2 = yieldPlan({ ...input, riskLevel: 2 })
    expect(n(l2.capPct)).toBe(10)
    expect(n(l2.volatileAmount)).toBe(10_000)
    expect(l2.reasons).toEqual(['RISK_LIMITED'])
    const l1 = yieldPlan({ ...input, riskLevel: 1 })
    expect(n(l1.volatileAmount)).toBe(0)
    expect(l1.mode).toBe('SAFE_ONLY')
    expect(l1.reasons).toEqual(['RISK_LIMITED'])
    const unknown = yieldPlan({ ...input, riskLevel: null })
    expect(n(unknown.capPct)).toBe(10)
    expect(unknown.reasons).toEqual(['RISK_UNKNOWN'])
  })

  it('SINK-04: already at the cap → the new money goes to safe assets only', () => {
    const p = yieldPlan({ ...common, cash: 0, safe: 50_000, volatile: 50_000, amount: 18_000, amountInCash: false, monthsLeft: 8, rung: rungFor(DEFAULT_LADDER, 8), riskLevel: 5 })
    expect(n(p.volatileAmount)).toBe(0)
    expect(p.reasons).toEqual(['AT_CAP'])
    expect(p.mode).toBe('SAFE_ONLY')
    expect(n(p.worstCaseLoss)).toBe(7_500)
  })

  it('SINK-04: money already in the bucket (idle cash) is not added to the total twice', () => {
    const p = yieldPlan({ ...common, cash: 20_000, safe: 80_000, volatile: 0, amount: 20_000, amountInCash: true, monthsLeft: 8, rung: rungFor(DEFAULT_LADDER, 8), riskLevel: 4 })
    // cap 25 % of 100,000 (not 120,000) = 25,000 → all 20,000 fits
    expect(n(p.volatileAmount)).toBe(20_000)
    const q = yieldPlan({ ...common, cash: 20_000, safe: 70_000, volatile: 10_000, amount: 20_000, amountInCash: true, monthsLeft: 8, rung: rungFor(DEFAULT_LADDER, 8), riskLevel: 4 })
    expect(n(q.volatileAmount)).toBe(15_000)
  })

  it('SINK-03/BR-06: a bucket due in 2 months never gets a stock or equity-fund suggestion', () => {
    for (const riskLevel of [1, 3, 5, null]) {
      const p = yieldPlan({ ...common, cash: 0, safe: 180_000, volatile: 0, amount: 18_000, amountInCash: false, monthsLeft: 2, rung: rungFor(DEFAULT_LADDER, 2), riskLevel })
      expect(n(p.volatileAmount)).toBe(0)
      expect(p.volatileClasses).toEqual([])
      expect(p.safeClasses.some(isVolatile)).toBe(false)
      expect(p.safeClasses).toEqual(['DEPOSIT', 'MONEY_MARKET'])
      expect(p.mode).toBe('SAFE_ONLY')
      expect(p.reasons).toEqual(['MIN_RUNG'])
      expect(n(p.capPct)).toBe(0)
      // 18,000 × 1.25 % × 2/12
      expect(n(p.expectedReturn)).toBe(37.5)
      expect(n(p.worstCaseLoss)).toBe(0)
      expect(n(p.worstCaseShortfall)).toBe(0)
    }
  })

  it('SINK-04: 4 months out the rung is safe-only (money market / short bond)', () => {
    const p = yieldPlan({ ...common, ...split, amount: 18_000, amountInCash: false, monthsLeft: 4, rung: rungFor(DEFAULT_LADDER, 4), riskLevel: 5 })
    expect(p.reasons).toEqual(['RUNG_SAFE_ONLY'])
    expect(p.safeClasses).toEqual(['DEPOSIT', 'MONEY_MARKET', 'FUND_SHORT_BOND'])
    expect(n(p.expectedReturn)).toBe(96)
  })

  it('SINK-04: days before the due date the money simply stays in cash; existing volatile assets still show in the worst case', () => {
    const p = yieldPlan({ ...common, cash: 18_000, safe: 150_000, volatile: 30_000, amount: 18_000, amountInCash: true, monthsLeft: 0.3, rung: rungFor(DEFAULT_LADDER, 0.3), riskLevel: 4, projectedAtDue: 198_000, shockPct: 20 })
    expect(p.mode).toBe('HOLD_CASH')
    expect(p.safeClasses).toEqual(['CASH'])
    expect(p.reasons).toEqual(['MIN_RUNG', 'HOLD_CASH'])
    expect(n(p.extraVsBaseline)).toBe(0)
    expect(n(p.worstCaseLoss)).toBe(6_000)
    expect(n(p.worstCaseBalanceAtDue)).toBe(192_000)
    expect(n(p.worstCaseShortfall)).toBe(24_000)
  })

  it('SINK-04: zero amount and a cash-only rung do not break the maths', () => {
    const cashOnly: RungInput[] = [{ minMonths: 0, maxMonths: null, allowedAssetClasses: ['CASH'], maxRiskyPct: 0, expectedSafeYieldPct: 0.5, expectedRiskyYieldPct: 0 }]
    const p = yieldPlan({ ...common, ...split, amount: 0, amountInCash: false, monthsLeft: 5, rung: rungFor(cashOnly, 5), riskLevel: 3 })
    expect(n(p.safePct)).toBe(100)
    expect(n(p.volatilePct)).toBe(0)
    expect(p.safeClasses).toEqual(['CASH'])
    const none: RungInput[] = [{ minMonths: 0, maxMonths: null, allowedAssetClasses: ['EQUITY'], maxRiskyPct: 0, expectedSafeYieldPct: 0.5, expectedRiskyYieldPct: 0 }]
    expect(yieldPlan({ ...common, ...split, amount: 100, amountInCash: false, monthsLeft: 5, rung: rungFor(none, 5), riskLevel: 3 }).safeClasses).toEqual(['CASH'])
  })
})

describe('glideDown', () => {
  const holdings = [
    { key: 'mm', assetClass: 'MONEY_MARKET' as const, value: 72_000 },
    { key: 'tisco', assetClass: 'EQUITY' as const, value: 30_000 },
  ]

  it('SINK-03/BR-06: due in 2 months with a dividend stock → CRITICAL, everything volatile must move', () => {
    const g = glideDown({ cash: 98_000, holdings, rung: rungFor(DEFAULT_LADDER, 2) })
    expect(g.severity).toBe('CRITICAL')
    expect(n(g.amountToMove)).toBe(30_000)
    expect(g.moves).toEqual([expect.objectContaining({ key: 'tisco', reason: 'MIN_RUNG' })])
    expect(n(g.moves[0]!.move)).toBe(30_000)
    expect(n(g.allowedVolatile)).toBe(0)
    expect(n(g.volatilePct)).toBe(15)
  })

  it('SINK-06: no volatile assets → nothing to do', () => {
    const g = glideDown({ cash: 10_000, holdings: [holdings[0]!], rung: rungFor(DEFAULT_LADDER, 2) })
    expect(g.severity).toBe('NONE')
    expect(n(g.amountToMove)).toBe(0)
    expect(g.moves).toEqual([])
  })

  it('SINK-06: above the cap in the > 6 month rung → NORMAL with the excess split pro rata', () => {
    const g = glideDown({
      cash: 0,
      holdings: [
        { key: 'mm', assetClass: 'MONEY_MARKET', value: 60_000 },
        { key: 'a', assetClass: 'EQUITY', value: 30_000 },
        { key: 'b', assetClass: 'FUND_EQUITY', value: 10_000 },
      ],
      rung: rungFor(DEFAULT_LADDER, 9),
    })
    expect(g.severity).toBe('NORMAL')
    // volatile 40,000 vs cap 25 % of 100,000 → 15,000 over
    expect(n(g.amountToMove)).toBe(15_000)
    expect(n(g.moves.find((m) => m.key === 'a')!.move)).toBe(11_250)
    expect(n(g.moves.find((m) => m.key === 'b')!.move)).toBe(3_750)
    expect(g.moves.every((m) => m.reason === 'OVER_CAP')).toBe(true)
    expect(g.moves[0]!.key).toBe('a')
  })

  it('SINK-06: within the cap (or just a rounding hair above it) → no alert', () => {
    const within = glideDown({ cash: 80_000, holdings: [{ key: 'a', assetClass: 'EQUITY', value: 20_000 }], rung: rungFor(DEFAULT_LADDER, 9) })
    expect(within.severity).toBe('NONE')
    const hair = glideDown({ cash: 74_500, holdings: [{ key: 'a', assetClass: 'EQUITY', value: 25_500 }], rung: rungFor(DEFAULT_LADDER, 9) })
    expect(hair.severity).toBe('NONE')
    const strict = glideDown({ cash: 74_500, holdings: [{ key: 'a', assetClass: 'EQUITY', value: 25_500 }], rung: rungFor(DEFAULT_LADDER, 9), tolerancePct: 0 })
    expect(n(strict.amountToMove)).toBe(500)
  })

  it('SINK-06: 3–6 months — stocks are not allowed at all; a bond fund the rung does not list leaves completely', () => {
    const g = glideDown({ cash: 50_000, holdings: [{ key: 'a', assetClass: 'EQUITY', value: 20_000 }], rung: rungFor(DEFAULT_LADDER, 4) })
    expect(g.severity).toBe('NORMAL')
    expect(g.moves[0]).toMatchObject({ reason: 'CLASS_NOT_ALLOWED' })
    const bond = glideDown({
      cash: 90_000,
      holdings: [
        { key: 'bond', assetClass: 'FUND_FIXED_INCOME', value: 5_000 },
        { key: 'eq', assetClass: 'EQUITY', value: 5_000 },
      ],
      rung: rungFor(DEFAULT_LADDER, 9),
    })
    expect(n(bond.amountToMove)).toBe(5_000)
    expect(bond.moves).toEqual([expect.objectContaining({ key: 'bond', reason: 'CLASS_NOT_ALLOWED' })])
  })

  it('SINK-06: a short-bond fund inside the last 3 months is flagged as out of the rung (not volatile)', () => {
    const g = glideDown({ cash: 10_000, holdings: [{ key: 'sb', assetClass: 'FUND_SHORT_BOND', value: 40_000 }], rung: rungFor(DEFAULT_LADDER, 1) })
    expect(g.severity).toBe('NONE')
    expect(g.outOfRung).toEqual([expect.objectContaining({ key: 'sb' })])
  })
})

describe('yearlySummary', () => {
  it('SINK-07: earnings vs leaving the same cash flows at the savings rate', () => {
    const y = yearlySummary({
      from: '2025-12-31',
      to: '2026-12-31',
      openingValue: 0,
      closingValue: 37_000,
      flows: [
        { date: '2026-01-01', amount: 36_500 },
        { date: '2025-06-01', amount: 999 }, // outside the period → ignored
      ],
      baselineRatePct: 0.25,
    })
    expect(y.days).toBe(365)
    expect(n(y.netFlows)).toBe(36_500)
    expect(n(y.earned)).toBe(500)
    // 36,500 × 0.25 % × 364/365
    expect(n(y.baselineEarned)).toBe(91)
    expect(n(y.extra)).toBe(409)
    expect(n(y.avgBalance)).toBe(36_400)
    expect(n(y.yieldPct)).toBeCloseTo(1.37, 2)
  })

  it('SINK-07: an opening balance earns for the whole period and withdrawals stop earning', () => {
    const y = yearlySummary({
      from: '2025-12-31',
      to: '2026-12-31',
      openingValue: 100_000,
      closingValue: 51_000,
      flows: [{ date: '2026-07-02', amount: -50_000 }],
      baselineRatePct: 1,
    })
    expect(n(y.earned)).toBe(1_000)
    // 100,000 × 365 − 50,000 × 182 balance-days
    expect(n(y.baselineEarned)).toBeCloseTo((100_000 * 365 - 50_000 * 182) * 0.01 / 365, 2)
    expect(n(y.extra)).toBeCloseTo(1_000 - 750.68, 1)
  })

  it('SINK-07: an empty or zero-length period yields zeros, not NaN', () => {
    const y = yearlySummary({ from: '2026-01-01', to: '2026-01-01', openingValue: 0, closingValue: 0, flows: [], baselineRatePct: 0.25 })
    expect(y.days).toBe(0)
    expect(n(y.yieldPct)).toBe(0)
    expect(n(y.avgBalance)).toBe(0)
    const neg = yearlySummary({ from: '2026-01-01', to: '2026-01-11', openingValue: 0, closingValue: 0, flows: [{ date: '2026-01-02', amount: -100 }, { date: '2026-01-10', amount: 100 }], baselineRatePct: 1 })
    expect(n(neg.baselineEarned)).toBe(0)
  })
})

describe('rollCycle', () => {
  const policies = [
    { name: 'life', premium: 22_000, dueDate: '2026-11-30' },
    { name: 'health', premium: 12_500, dueDate: '2027-03-15' },
  ]

  it('SINK-01: a YEARLY bucket rolls to next year after the payment', () => {
    const r = rollCycle({ dueDate: '2026-11-30', recurrence: 'YEARLY', paidDate: '2026-11-28', policies, linkedTaxYear: null })!
    expect(r.dueDate).toBe('2027-11-30')
    expect(r.startDate).toBe('2026-11-29')
    expect(r.policies[0]).toMatchObject({ name: 'life', dueDate: '2027-11-30' })
    expect(r.policies[1]).toMatchObject({ name: 'health', dueDate: '2027-03-15' })
    expect(r.linkedTaxYear).toBeNull()
  })

  it('SINK-08: the linked tax year follows the new due date', () => {
    const r = rollCycle({ dueDate: '2026-12-20', recurrence: 'YEARLY', paidDate: '2026-12-18', policies: [], linkedTaxYear: 2026 })!
    expect(r).toMatchObject({ dueDate: '2027-12-20', startDate: '2026-12-19', linkedTaxYear: 2027 })
  })

  it('SINK-01: a very late payment skips to the next due date in the future', () => {
    const r = rollCycle({ dueDate: '2025-11-30', recurrence: 'YEARLY', paidDate: '2026-12-05', policies: [{ dueDate: '2025-11-30' }], linkedTaxYear: null })!
    expect(r.dueDate).toBe('2027-11-30')
    expect(r.policies[0]!.dueDate).toBe('2027-11-30')
  })

  it('SINK-01: a one-off bucket does not roll', () => {
    expect(rollCycle({ dueDate: '2026-11-30', recurrence: 'NONE', paidDate: '2026-11-28', policies: [], linkedTaxYear: null })).toBeNull()
  })
})

describe('dividendCapture', () => {
  const events = [
    { instrumentId: 'b', xdDate: '2027-04-20', payDate: '2027-05-10', amountPerUnit: 5, price: 100 },
    { instrumentId: 'a', xdDate: '2027-03-01', payDate: null, amountPerUnit: '1.30', price: null },
    { instrumentId: 'c', xdDate: '2027-04-20', payDate: '2027-12-15', amountPerUnit: 2, price: 0 },
    { instrumentId: 'past', xdDate: '2026-11-01', payDate: '2026-11-20', amountPerUnit: 1, price: 10 },
    { instrumentId: 'late', xdDate: '2027-12-01', payDate: '2027-12-20', amountPerUnit: 1, price: 10 },
  ]

  it('SINK-05: lists XD dates before the due date with 10 % withholding and the per-payment yield', () => {
    const rows = dividendCapture(events, { today: '2026-12-05', dueDate: '2027-11-30' })
    expect(rows.map((r) => r.instrumentId)).toEqual(['a', 'b', 'c'])
    const b = rows[1]!
    expect(n(b.taxPerUnit)).toBe(0.5)
    expect(n(b.netPerUnit)).toBe(4.5)
    expect(n(b.netYieldPct!)).toBe(4.5)
    expect(b.paidBeforeDue).toBe(true)
    expect(b.daysToXd).toBe(136)
    expect(rows[0]!.netYieldPct).toBeNull()
    expect(rows[0]!.paidBeforeDue).toBe(false)
    expect(rows[2]!.paidBeforeDue).toBe(false)
    expect(rows[2]!.netYieldPct).toBeNull()
  })

  it('SINK-05: the withholding rate is a parameter, not a hard-coded rule', () => {
    const [row] = dividendCapture([events[0]!], { today: '2026-12-05', dueDate: '2027-11-30', whtPct: D(15) })
    expect(n(row!.netPerUnit)).toBe(4.25)
  })
})
