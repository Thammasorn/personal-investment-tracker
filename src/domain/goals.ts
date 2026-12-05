/**
 * Goal progress & projection (GOAL-01/02). Pure — no IO.
 *
 * Projection = future value of what is there today + a fixed monthly contribution, compounding
 * monthly at the user's (adjustable) expected annual return:
 *   r  = (1 + R)^(1/12) − 1
 *   FV = PV·(1+r)^n + PMT·((1+r)^n − 1)/r
 * The same formula solved for PMT gives the contribution needed to hit the target on time.
 */
import { addMonths, monthsBetween, type ISODate } from './dates'
import { D, Decimal, HUNDRED, ONE, ZERO, pctOf, type Num } from './money'

export type GoalVerdict = 'ACHIEVED' | 'ON_TRACK' | 'AT_RISK' | 'BEHIND' | 'OVERDUE'

/** projected value ≥ this share of the target still counts as "almost there" */
export const AT_RISK_RATIO = 0.9
const MAX_MONTHS = 1200

/** Effective monthly rate for an annual return in % (−100 < R). */
export function monthlyRate(annualReturnPct: Num): Decimal {
  const growth = ONE.plus(D(annualReturnPct).div(HUNDRED))
  if (growth.lte(0)) return ONE.neg()
  return growth.pow(ONE.div(12)).minus(ONE)
}

/** Whole months from today to the target date (never negative). */
export function monthsUntil(today: ISODate, targetDate: ISODate): number {
  return Math.max(0, Math.round(monthsBetween(today, targetDate)))
}

export type ProjectionInput = {
  currentValue: Num
  monthlyContribution: Num
  annualReturnPct: Num
  months: number
}

/** Value after `months` with a contribution at the end of every month. */
export function futureValue(p: ProjectionInput): Decimal {
  const n = Math.max(0, Math.floor(p.months))
  const pv = D(p.currentValue)
  const pmt = D(p.monthlyContribution)
  const r = monthlyRate(p.annualReturnPct)
  if (n === 0) return pv
  if (r.isZero()) return pv.plus(pmt.times(n))
  const g = ONE.plus(r).pow(n)
  return pv.times(g).plus(pmt.times(g.minus(ONE)).div(r))
}

/** Monthly contribution needed to reach `targetAmount` in `months` (0 when already enough). */
export function requiredMonthlyContribution(p: {
  currentValue: Num
  targetAmount: Num
  annualReturnPct: Num
  months: number
}): Decimal {
  const n = Math.max(0, Math.floor(p.months))
  const pv = D(p.currentValue)
  const target = D(p.targetAmount)
  if (n === 0) return Decimal.max(target.minus(pv), ZERO)
  const r = monthlyRate(p.annualReturnPct)
  if (r.isZero()) return Decimal.max(target.minus(pv).div(n), ZERO)
  const g = ONE.plus(r).pow(n)
  const need = target.minus(pv.times(g))
  if (need.lte(0)) return ZERO
  return need.times(r).div(g.minus(ONE))
}

/** Months until the target is reached at the current pace; null when it never is (≤ 100 years). */
export function monthsToTarget(p: {
  currentValue: Num
  targetAmount: Num
  monthlyContribution: Num
  annualReturnPct: Num
}): number | null {
  const target = D(p.targetAmount)
  let v = D(p.currentValue)
  if (v.gte(target)) return 0
  const pmt = D(p.monthlyContribution)
  const g = ONE.plus(monthlyRate(p.annualReturnPct))
  for (let m = 1; m <= MAX_MONTHS; m++) {
    const next = v.times(g).plus(pmt)
    if (next.gte(target)) return m
    if (next.lte(v)) return null // not growing — will never get there
    v = next
  }
  return null
}

export type GoalInput = {
  currentValue: Num
  targetAmount: Num
  targetDate: ISODate
  today: ISODate
  monthlyContribution: Num
  annualReturnPct: Num
}

export type GoalProgress = {
  /** current ÷ target, % (not capped) */
  progressPct: Decimal
  remaining: Decimal
  monthsLeft: number
  /** value expected on the target date with the current plan */
  projectedValue: Decimal
  projectedPct: Decimal
  /** projected − target (negative = shortfall) */
  projectedGap: Decimal
  verdict: GoalVerdict
  /** contribution per month that would hit the target on time */
  requiredMonthly: Decimal
  /** how much more per month than the current plan (0 when on track) */
  extraMonthlyNeeded: Decimal
  /** when the target is reached at the current pace (null = never within 100 years) */
  reachDate: ISODate | null
}

/** GOAL-02: progress %, projection at the target date and the on-track verdict. */
export function goalProgress(g: GoalInput): GoalProgress {
  const current = D(g.currentValue)
  const target = D(g.targetAmount)
  const months = monthsUntil(g.today, g.targetDate)
  const projected = futureValue({
    currentValue: current,
    monthlyContribution: g.monthlyContribution,
    annualReturnPct: g.annualReturnPct,
    months,
  })
  const required = requiredMonthlyContribution({
    currentValue: current,
    targetAmount: target,
    annualReturnPct: g.annualReturnPct,
    months,
  })
  const reachIn = monthsToTarget({
    currentValue: current,
    targetAmount: target,
    monthlyContribution: g.monthlyContribution,
    annualReturnPct: g.annualReturnPct,
  })
  let verdict: GoalVerdict
  if (target.lte(0) || current.gte(target)) verdict = 'ACHIEVED'
  else if (g.targetDate < g.today) verdict = 'OVERDUE'
  else if (projected.gte(target)) verdict = 'ON_TRACK'
  else if (projected.gte(target.times(AT_RISK_RATIO))) verdict = 'AT_RISK'
  else verdict = 'BEHIND'
  return {
    progressPct: pctOf(current, target),
    remaining: Decimal.max(target.minus(current), ZERO),
    monthsLeft: months,
    projectedValue: projected,
    projectedPct: pctOf(projected, target),
    projectedGap: projected.minus(target),
    verdict,
    requiredMonthly: required,
    extraMonthlyNeeded: verdict === 'ACHIEVED' ? ZERO : Decimal.max(required.minus(D(g.monthlyContribution)), ZERO),
    reachDate: reachIn === null ? null : addMonths(g.today, reachIn),
  }
}

export type ProjectionPoint = {
  date: ISODate
  month: number
  /** with the current monthly contribution */
  planned: Decimal
  /** with the contribution that hits the target exactly on the target date */
  required: Decimal
  target: Decimal
}

/** Chart series from today to the target date: current plan vs the path that gets there on time. */
export function projectionSeries(g: GoalInput, maxPoints = 48): ProjectionPoint[] {
  const months = monthsUntil(g.today, g.targetDate)
  const target = D(g.targetAmount)
  const required = requiredMonthlyContribution({
    currentValue: g.currentValue,
    targetAmount: target,
    annualReturnPct: g.annualReturnPct,
    months,
  })
  const step = Math.max(1, Math.ceil(months / Math.max(1, maxPoints)))
  const marks: number[] = []
  for (let m = 0; m < months; m += step) marks.push(m)
  marks.push(months)
  return marks.map((m) => ({
    date: addMonths(g.today, m),
    month: m,
    planned: futureValue({
      currentValue: g.currentValue,
      monthlyContribution: g.monthlyContribution,
      annualReturnPct: g.annualReturnPct,
      months: m,
    }),
    required: futureValue({
      currentValue: g.currentValue,
      monthlyContribution: required,
      annualReturnPct: g.annualReturnPct,
      months: m,
    }),
    target,
  }))
}
