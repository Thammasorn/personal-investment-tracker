import { describe, expect, it } from 'vitest'
import { planCashFlows, planProgress, type GoalEvent, type PlanInput } from '../goal-plan'
import { compareMixes, percentile, requiredMonthlyFor, simulateGoal, type SimulationInput } from '../monte-carlo'
import { mulberry32, normals } from '../random'
import { resolveCma } from '../risk-model'

const today = '2026-12-09'
const goal: PlanInput = {
  currentValue: 1_000_000,
  targetAmount: 3_000_000,
  targetDate: '2036-12-09',
  today,
  monthlyContribution: 10_000,
  annualReturnPct: 6,
}
const ev = (e: Partial<GoalEvent>): GoalEvent => ({ id: 'e1', name: 'x', kind: 'WITHDRAW', date: today, lumpSum: 0, monthly: 0, ...e })
const sim = (g: PlanInput, over: Partial<SimulationInput> = {}) =>
  simulateGoal({
    flows: planCashFlows(g),
    base: Number(g.monthlyContribution),
    target: Number(g.targetAmount),
    returnPct: Number(g.annualReturnPct),
    volPct: 12,
    ...over,
  })

describe('GOAL-09 (proposed): Monte Carlo of a goal', () => {
  it('GOAL-09: with no volatility every path is the deterministic projection', () => {
    const withEvents: PlanInput = {
      ...goal,
      plan: { events: [ev({ date: '2029-06-01', lumpSum: -300_000 }), ev({ id: 'e2', kind: 'DEBT_END', date: '2030-01-01', monthly: 5_000 })], contributionGrowthPct: 3 },
    }
    for (const g of [goal, withEvents]) {
      const p = planProgress(g)
      const s = sim(g, { volPct: 0, paths: 300 })
      expect(s.terminal.p10).toBeCloseTo(p.projectedValue.toNumber(), 0)
      expect(s.terminal.p90).toBeCloseTo(p.projectedValue.toNumber(), 0)
      expect(requiredMonthlyFor(s, 80)!).toBeCloseTo(p.requiredMonthly.toNumber(), 2)
      expect(s.drawdown.p10).toBe(0)
    }
  })

  it('GOAL-09: the same seed gives the same numbers; another seed differs a little', () => {
    const a = sim(goal)
    const b = sim(goal)
    const c = sim(goal, { seed: 7 })
    expect(a.successPct).toBe(b.successPct)
    expect(a.terminal).toEqual(b.terminal)
    expect(Math.abs(a.successPct - c.successPct)).toBeLessThan(5)
  })

  it('GOAL-09: more money a month means a higher chance', () => {
    const low = sim({ ...goal, monthlyContribution: 5_000 }).successPct
    const mid = sim(goal).successPct
    const high = sim({ ...goal, monthlyContribution: 20_000 }).successPct
    expect(low).toBeLessThan(mid)
    expect(mid).toBeLessThan(high)
  })

  it('GOAL-09: percentiles are ordered and the median sits below the mean-return line', () => {
    const s = sim(goal)
    const t = s.terminal
    expect(t.p10).toBeLessThan(t.p25)
    expect(t.p25).toBeLessThan(t.p50)
    expect(t.p50).toBeLessThan(t.p75)
    expect(t.p75).toBeLessThan(t.p90)
    expect(t.p50).toBeLessThan(planProgress(goal).projectedValue.toNumber())
    expect(s.badCaseGap).toBeCloseTo(Math.max(0, 3_000_000 - t.p10), 6)
    expect(s.fan[0]!.p10).toBe(1_000_000)
    expect(s.fan.at(-1)!.month).toBe(120)
    expect(s.drawdown.p10).toBeLessThan(s.drawdown.p50)
    expect(s.drawdown.p50).toBeLessThan(0)
  })

  it('GOAL-09: the contribution for an X % chance gives about X % when used', () => {
    const s = sim(goal)
    for (const conf of [50, 80, 90]) {
      const c = requiredMonthlyFor(s, conf)!
      const check = sim({ ...goal, monthlyContribution: c })
      expect(check.successPct).toBeGreaterThanOrEqual(conf - 0.1)
      expect(check.successPct).toBeLessThan(conf + 1)
    }
    expect(requiredMonthlyFor(s, 90)!).toBeGreaterThan(requiredMonthlyFor(s, 50)!)
  })

  it('GOAL-09: a withdrawal bigger than the money is a shortfall on some paths', () => {
    const tight: PlanInput = { ...goal, currentValue: 200_000, monthlyContribution: 0, plan: { events: [ev({ date: '2027-12-01', lumpSum: -230_000 })] } }
    const s = sim(tight, { volPct: 15 })
    expect(s.eventShortfallPct).toBeGreaterThan(5)
    expect(s.eventShortfallPct).toBeLessThan(95)
    expect(sim(goal).eventShortfallPct).toBe(0)
  })

  it('GOAL-09: target date today — no paths to walk', () => {
    const s = sim({ ...goal, targetDate: today })
    expect(s.n).toBe(0)
    expect(s.successPct).toBe(0)
    expect(requiredMonthlyFor(s, 80)).toBeNull()
    expect(sim({ ...goal, targetDate: today, currentValue: 4_000_000 }).successPct).toBe(100)
  })

  it('GOAL-09: long goals keep the work bounded', () => {
    const s = sim({ ...goal, targetDate: '2096-12-09' })
    expect(s.paths).toBeLessThan(2000)
    expect(s.paths).toBeGreaterThanOrEqual(300)
    expect(s.fan.length).toBeLessThanOrEqual(125)
  })

  it('GOAL-09: monthly returns have the volatility they were given (fat tails included)', () => {
    // a 12-month goal of one lump: the spread of the end value matches the yearly volatility
    const one: PlanInput = { currentValue: 1_000_000, targetAmount: 1, targetDate: '2027-12-09', today, monthlyContribution: 0, annualReturnPct: 5 }
    const s = sim(one, { volPct: 20, paths: 2000, maxPoints: 2 })
    const spread = (s.terminal.p90 - s.terminal.p10) / 1_000_000
    // ±1.2816 σ of a log-normal with σ ≈ 19 %: about 0.49
    expect(spread).toBeGreaterThan(0.42)
    expect(spread).toBeLessThan(0.56)
  })

  it('GOAL-09: comparing mixes — more growth, more spread; the current mix is marked', () => {
    const groups = resolveCma()
    const rows = compareMixes(
      { flows: planCashFlows(goal), base: 10_000, target: 3_000_000 },
      [
        { group: 'EQUITY_INTL', weightPct: 50 },
        { group: 'BOND', weightPct: 50 },
      ],
      groups,
    )
    expect(rows.filter((r) => r.current)).toHaveLength(1)
    expect(rows.map((r) => r.growthPct)).toEqual([20, 40, 50, 60, 80])
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.volPct).toBeGreaterThan(rows[i - 1]!.volPct)
  })
})

describe('GOAL-09: helpers', () => {
  it('GOAL-09: percentile interpolates and copes with infinity', () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3)
    expect(percentile([0, 10], 0.25)).toBe(2.5)
    expect(percentile([], 0.5)).toBe(0)
    expect(percentile([1, Infinity], 0.9)).toBe(Infinity)
  })

  it('GOAL-09: the normal draws have mean 0 and variance 1', () => {
    const z = normals(mulberry32(1))
    let s = 0
    let s2 = 0
    const N = 50_000
    for (let i = 0; i < N; i++) {
      const x = z()
      s += x
      s2 += x * x
    }
    expect(Math.abs(s / N)).toBeLessThan(0.02)
    expect(s2 / N).toBeCloseTo(1, 1)
  })
})
