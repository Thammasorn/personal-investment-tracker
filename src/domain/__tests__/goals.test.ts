import { describe, expect, it } from 'vitest'
import {
  futureValue,
  goalProgress,
  monthlyRate,
  monthsToTarget,
  monthsUntil,
  projectionSeries,
  requiredMonthlyContribution,
  type GoalInput,
} from '../goals'

const base: GoalInput = {
  currentValue: 200_000,
  targetAmount: 800_000,
  targetDate: '2029-06-30',
  today: '2026-12-05',
  monthlyContribution: 8_000,
  annualReturnPct: 5,
}

describe('GOAL-02 projection math', () => {
  it('monthly rate compounds back to the annual return', () => {
    const r = monthlyRate(12)
    expect(r.plus(1).pow(12).toNumber()).toBeCloseTo(1.12, 10)
    expect(monthlyRate(0).toNumber()).toBe(0)
    expect(monthlyRate(-100).toNumber()).toBe(-1)
  })

  it('future value: no return → simple sum; with return → annuity formula', () => {
    expect(futureValue({ currentValue: 1000, monthlyContribution: 100, annualReturnPct: 0, months: 12 }).toNumber()).toBe(2200)
    expect(futureValue({ currentValue: 1000, monthlyContribution: 100, annualReturnPct: 7, months: 0 }).toNumber()).toBe(1000)
    // 12 months at 12 % p.a.: lump sum grows exactly 12 %
    expect(futureValue({ currentValue: 1000, monthlyContribution: 0, annualReturnPct: 12, months: 12 }).toNumber()).toBeCloseTo(1120, 8)
    const fv = futureValue({ currentValue: 0, monthlyContribution: 1000, annualReturnPct: 6, months: 120 }).toNumber()
    expect(fv).toBeGreaterThan(120_000)
    expect(fv).toBeCloseTo(162_469, -2)
  })

  it('required monthly contribution is the inverse of the future value', () => {
    const pmt = requiredMonthlyContribution({ currentValue: 200_000, targetAmount: 800_000, annualReturnPct: 5, months: 30 })
    const fv = futureValue({ currentValue: 200_000, monthlyContribution: pmt, annualReturnPct: 5, months: 30 })
    expect(fv.toNumber()).toBeCloseTo(800_000, 6)
    expect(requiredMonthlyContribution({ currentValue: 0, targetAmount: 1200, annualReturnPct: 0, months: 12 }).toNumber()).toBe(100)
    expect(requiredMonthlyContribution({ currentValue: 900, targetAmount: 1000, annualReturnPct: 5, months: 0 }).toNumber()).toBe(100)
    // growth alone is enough → nothing more to add
    expect(requiredMonthlyContribution({ currentValue: 1000, targetAmount: 1050, annualReturnPct: 10, months: 12 }).toNumber()).toBe(0)
  })

  it('months to target at the current pace; null when it can never be reached', () => {
    expect(monthsToTarget({ currentValue: 1000, targetAmount: 900, monthlyContribution: 0, annualReturnPct: 0 })).toBe(0)
    expect(monthsToTarget({ currentValue: 0, targetAmount: 1200, monthlyContribution: 100, annualReturnPct: 0 })).toBe(12)
    expect(monthsToTarget({ currentValue: 100, targetAmount: 1200, monthlyContribution: 0, annualReturnPct: 0 })).toBeNull()
    expect(monthsToTarget({ currentValue: 100, targetAmount: 1e12, monthlyContribution: 1, annualReturnPct: 1 })).toBeNull()
  })

  it('months until the target date never goes negative', () => {
    expect(monthsUntil('2026-12-05', '2029-06-30')).toBe(31)
    expect(monthsUntil('2026-12-05', '2026-01-01')).toBe(0)
  })
})

describe('GOAL-02 progress % and on-track verdict', () => {
  it('reports progress, months left, projection and what is needed per month', () => {
    const p = goalProgress(base)
    expect(p.progressPct.toNumber()).toBe(25)
    expect(p.remaining.toNumber()).toBe(600_000)
    expect(p.monthsLeft).toBe(31)
    expect(p.verdict).toBe('BEHIND')
    expect(p.projectedValue.toNumber()).toBeGreaterThan(200_000 + 31 * 8_000)
    expect(p.projectedGap.toNumber()).toBeLessThan(0)
    expect(p.requiredMonthly.toNumber()).toBeGreaterThan(8_000)
    expect(p.extraMonthlyNeeded.toNumber()).toBeCloseTo(p.requiredMonthly.toNumber() - 8_000, 6)
    expect(p.reachDate! > base.targetDate).toBe(true)
  })

  it('ON_TRACK when the projection reaches the target, AT_RISK when it lands within 10 %', () => {
    const need = goalProgress(base).requiredMonthly.toNumber()
    expect(goalProgress({ ...base, monthlyContribution: need + 1 }).verdict).toBe('ON_TRACK')
    expect(goalProgress({ ...base, monthlyContribution: need + 1 }).extraMonthlyNeeded.toNumber()).toBe(0)
    expect(goalProgress({ ...base, monthlyContribution: need * 0.9 }).verdict).toBe('AT_RISK')
  })

  it('a higher expected return (adjustable assumption) improves the projection', () => {
    const low = goalProgress({ ...base, annualReturnPct: 2 }).projectedValue
    const high = goalProgress({ ...base, annualReturnPct: 9 }).projectedValue
    expect(high.gt(low)).toBe(true)
  })

  it('ACHIEVED once the current value covers the target; OVERDUE after the date', () => {
    const done = goalProgress({ ...base, currentValue: 900_000 })
    expect(done.verdict).toBe('ACHIEVED')
    expect(done.remaining.toNumber()).toBe(0)
    expect(done.extraMonthlyNeeded.toNumber()).toBe(0)
    const late = goalProgress({ ...base, targetDate: '2026-11-30' })
    expect(late.verdict).toBe('OVERDUE')
    expect(late.monthsLeft).toBe(0)
    expect(late.requiredMonthly.toNumber()).toBe(600_000)
    expect(goalProgress({ ...base, targetAmount: 0 }).verdict).toBe('ACHIEVED')
    expect(goalProgress({ ...base, monthlyContribution: 0, annualReturnPct: 0 }).reachDate).toBeNull()
  })
})

describe('GOAL-02 projection chart series', () => {
  it('starts today at the current value; the required path ends exactly on the target', () => {
    const s = projectionSeries(base)
    expect(s[0]).toMatchObject({ date: base.today, month: 0 })
    expect(s[0]!.planned.toNumber()).toBe(200_000)
    const last = s[s.length - 1]!
    expect(last.month).toBe(31)
    expect(last.required.toNumber()).toBeCloseTo(800_000, 6)
    expect(last.planned.toNumber()).toBeLessThan(800_000)
    expect(last.target.toNumber()).toBe(800_000)
  })

  it('long horizons are thinned to at most maxPoints + 1 points', () => {
    const s = projectionSeries({ ...base, targetDate: '2050-12-31' }, 24)
    expect(s.length).toBeLessThanOrEqual(25)
    expect(s[s.length - 1]!.month).toBe(289)
    expect(projectionSeries({ ...base, targetDate: '2020-01-01' })).toHaveLength(1)
  })
})
