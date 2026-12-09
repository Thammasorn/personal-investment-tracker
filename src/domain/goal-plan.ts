/**
 * Goal plan: dated life events on top of the goal projection (GOAL-07, proposed). Pure — no IO.
 *
 * The closed form in `goals.ts` knows one constant monthly contribution. Here the same model is
 * walked month by month so the plan can change over time:
 *   v(m) = v(m−1)·(1+r) + base·(1+g)^years + events(m)
 * - step m ends on `addMonths(today, m)`; the last step ends on the target date itself
 * - an event dated d belongs to the step with  end(m−1) < d ≤ end(m); d ≤ today is in the past
 * - the base contribution steps up by g % every January; event amounts stay as entered
 * - the balance is not floored at 0 — a negative balance is reported as a shortfall
 * With no events and g = 0 the result equals `goalProgress` (kept as the oracle in the tests).
 */
import { addMonths, diffMonths, yearOf, type ISODate } from './dates'
import { AT_RISK_RATIO, monthlyRate, monthsUntil, type GoalInput, type GoalProgress, type GoalVerdict } from './goals'
import { D, Decimal, HUNDRED, ONE, ZERO, pctOf } from './money'

export const GOAL_EVENT_KINDS = ['DEBT_END', 'PURCHASE', 'WITHDRAW', 'WINDFALL', 'ADJUST'] as const
/** What the event is to the user — picks the form template and the icon; the maths ignores it. */
export type GoalEventKind = (typeof GOAL_EVENT_KINDS)[number]

export type GoalEvent = {
  id: string
  name: string
  kind: GoalEventKind
  date: ISODate
  /** one-off amount on `date`: + into the goal, − taken out */
  lumpSum: number
  /** change to the monthly contribution (signed), first on `monthlyFrom ?? date` */
  monthly: number
  monthlyFrom?: ISODate | null
  /** number of monthly instalments; null = from then on */
  monthlyCount?: number | null
}

export type GoalPlan = {
  events?: GoalEvent[]
  /** the base contribution grows by this % every January */
  contributionGrowthPct?: number
  /** only for the "today's money" view — never changes the verdict */
  inflationPct?: number
}

export const MAX_GOAL_EVENTS = 30
const MAX_MONTHS = 1200
/** half a satang: the stepper and the closed form differ in the last digits */
const EPS = new Decimal('0.005')

export type PlanInput = GoalInput & { plan?: GoalPlan | null }

export type PlanMonth = {
  /** 0 = today */
  month: number
  date: ISODate
  contribution: Decimal
  eventIn: Decimal
  /** positive number */
  eventOut: Decimal
  growth: Decimal
  balance: Decimal
  /** balance on the path that hits the target exactly on the target date */
  required: Decimal
  /** divide by this for today's money */
  deflator: Decimal
}

export type PlanYear = {
  year: number
  contribution: Decimal
  eventIn: Decimal
  eventOut: Decimal
  growth: Decimal
  endBalance: Decimal
  endBalanceReal: Decimal
}

export type PlanMark = { eventId: string; month: number; edge: 'start' | 'end' }

export type PlanProgress = GoalProgress & {
  /** value on the target date in today's money */
  projectedReal: Decimal
  /** first month before the target date in which the money runs out (null = never) */
  shortfallDate: ISODate | null
  /** how far below zero the balance goes at its worst (0 = never) */
  maxDeficit: Decimal
  /** what goes in each month right now: base contribution + the monthly events in force */
  monthlyNow: Decimal
  /** month 0 (today) … target date */
  months: PlanMonth[]
  years: PlanYear[]
  /** where the events sit on the timeline (inside the horizon only) */
  marks: PlanMark[]
}

type Run = { from: number; to: number; amount: Decimal }
type Schedule = {
  n: number
  end: (m: number) => ISODate
  /** flows between today and a target date that is less than a step away */
  immediate: Decimal
  lumps: Map<number, Decimal>
  runs: Run[]
  marks: PlanMark[]
}

/** How many monthly occurrences starting at `from` are already behind us. */
function elapsedOccurrences(from: ISODate, today: ISODate): number {
  if (from > today) return 0
  let k = diffMonths(from, today) + 1
  while (k > 0 && addMonths(from, k - 1) > today) k--
  while (addMonths(from, k) <= today) k++
  return k
}

function schedule(today: ISODate, targetDate: ISODate, events: GoalEvent[]): Schedule {
  const n = monthsUntil(today, targetDate)
  const end = (m: number): ISODate => (m === 0 ? today : m === n ? targetDate : addMonths(today, m))
  const stepOf = (d: ISODate): number | null => {
    if (d <= today) return null
    if (n === 0 && d <= targetDate) return 0
    let m = Math.max(1, diffMonths(today, d))
    while (m > 1 && end(m - 1) >= d) m--
    while (m <= MAX_MONTHS && end(m) < d) m++
    return m > MAX_MONTHS ? null : m
  }
  const s: Schedule = { n, end, immediate: ZERO, lumps: new Map(), runs: [], marks: [] }
  const mark = (eventId: string, month: number, edge: PlanMark['edge']) => {
    if (month >= 1 && month <= n && !s.marks.some((x) => x.eventId === eventId && x.month === month)) s.marks.push({ eventId, month, edge })
  }
  for (const e of events) {
    const lump = D(e.lumpSum)
    if (!lump.isZero()) {
      const m = stepOf(e.date)
      if (m === 0) s.immediate = s.immediate.plus(lump)
      else if (m !== null) {
        s.lumps.set(m, (s.lumps.get(m) ?? ZERO).plus(lump))
        mark(e.id, m, 'start')
      }
    }
    const monthly = D(e.monthly)
    if (monthly.isZero()) continue
    const from = e.monthlyFrom ?? e.date
    const done = elapsedOccurrences(from, today)
    let left = e.monthlyCount == null ? Infinity : e.monthlyCount - done
    if (left <= 0) continue
    // the instalments still to come take consecutive steps, starting with the next one's
    let first = stepOf(addMonths(from, done))
    if (first === null) continue
    if (first === 0) {
      s.immediate = s.immediate.plus(monthly)
      first = 1
      left -= 1
      if (left <= 0) continue
    }
    const to = left === Infinity ? Infinity : first + left - 1
    s.runs.push({ from: first, to, amount: monthly })
    if (done === 0) mark(e.id, first, 'start')
    if (to !== Infinity) mark(e.id, to, 'end')
  }
  return s
}

type Row = Pick<PlanMonth, 'month' | 'date' | 'contribution' | 'eventIn' | 'eventOut' | 'growth' | 'balance'>

function walker(s: Schedule, today: ISODate, base: Decimal, r: Decimal, growthPct: Decimal) {
  const year0 = yearOf(today)
  const up = ONE.plus(growthPct.div(HUNDRED))
  const factors = [ONE]
  const factor = (years: number): Decimal => {
    for (let i = factors.length; i <= years; i++) factors.push(factors[i - 1]!.times(up))
    return factors[Math.max(0, years)]!
  }
  /** one step forward from `balance` */
  return (balance: Decimal, m: number): Row => {
    const date = s.end(m)
    const growth = balance.times(r)
    const contribution = base.times(factor(yearOf(date) - year0))
    let eventIn = ZERO
    let eventOut = ZERO
    const add = (x: Decimal) => {
      if (x.gt(0)) eventIn = eventIn.plus(x)
      else eventOut = eventOut.minus(x)
    }
    const lump = s.lumps.get(m)
    if (lump) add(lump)
    for (const run of s.runs) if (m >= run.from && m <= run.to) add(run.amount)
    return { month: m, date, contribution, eventIn, eventOut, growth, balance: balance.plus(growth).plus(contribution).plus(eventIn).minus(eventOut) }
  }
}

function walk(s: Schedule, today: ISODate, start: Decimal, base: Decimal, r: Decimal, growthPct: Decimal): Row[] {
  const step = walker(s, today, base, r, growthPct)
  const rows: Row[] = []
  let v = start
  for (let m = 1; m <= s.n; m++) {
    const row = step(v, m)
    rows.push(row)
    v = row.balance
  }
  return rows
}

/**
 * GOAL-09 (proposed): the plan's money flows month by month without any return — what a Monte
 * Carlo walk adds after the growth of each month. Month m (1…n) puts in
 *   base contribution × `baseFactor[m−1]`  +  `events[m−1]`
 * so a walk can keep the base contribution as a free variable. Plain numbers, not Decimal.
 */
export type PlanCashFlows = {
  /** steps until the target date */
  n: number
  /** today's value plus what moves before the first step */
  start: number
  /** yearly step-up of the base contribution in force in month m */
  baseFactor: number[]
  /** signed event flows of month m (lump sums + monthly events) */
  events: number[]
  /** month 0 (today) … n */
  dates: ISODate[]
  /** month 0 … n: divide by this for today's money */
  deflators: number[]
  marks: PlanMark[]
}

export function planCashFlows(g: PlanInput): PlanCashFlows {
  const s = schedule(g.today, g.targetDate, g.plan?.events ?? [])
  const year0 = yearOf(g.today)
  const up = 1 + (g.plan?.contributionGrowthPct ?? 0) / 100
  const inflation = 1 + monthlyRate(g.plan?.inflationPct ?? 0).toNumber()
  const baseFactor: number[] = []
  const events: number[] = []
  const dates: ISODate[] = [g.today]
  const deflators = [1]
  for (let m = 1; m <= s.n; m++) {
    const date = s.end(m)
    baseFactor.push(up ** Math.max(0, yearOf(date) - year0))
    let flow = s.lumps.get(m)?.toNumber() ?? 0
    for (const run of s.runs) if (m >= run.from && m <= run.to) flow += run.amount.toNumber()
    events.push(flow)
    dates.push(date)
    deflators.push(deflators[m - 1]! * inflation)
  }
  return { n: s.n, start: D(g.currentValue).plus(s.immediate).toNumber(), baseFactor, events, dates, deflators, marks: s.marks }
}

/** GOAL-07: progress, verdict and the month-by-month path of a goal with its planned events. */
export function planProgress(g: PlanInput): PlanProgress {
  const current = D(g.currentValue)
  const target = D(g.targetAmount)
  const base = D(g.monthlyContribution)
  const r = monthlyRate(g.annualReturnPct)
  const growthPct = D(g.plan?.contributionGrowthPct ?? 0)
  const s = schedule(g.today, g.targetDate, g.plan?.events ?? [])
  const n = s.n
  const start = current.plus(s.immediate)
  const last = (rows: Row[]) => rows[rows.length - 1]?.balance ?? start

  const planned = walk(s, g.today, start, base, r, growthPct)
  const projected = last(planned)

  // the end value is a straight line in the base contribution: two walks give the one that fits
  let required: Decimal
  if (n === 0) required = Decimal.max(target.minus(start), ZERO)
  else {
    const a = last(walk(s, g.today, start, ZERO, r, growthPct))
    const c = last(walk(s, g.today, start, ONE, r, growthPct)).minus(a)
    required = c.gt(0) ? Decimal.max(target.minus(a).div(c), ZERO) : ZERO
  }
  const requiredPath = walk(s, g.today, start, required, r, growthPct)

  const reached = projected.gte(target.minus(EPS))
  let verdict: GoalVerdict
  if (target.lte(0) || (current.gte(target) && reached)) verdict = 'ACHIEVED'
  else if (g.targetDate < g.today) verdict = 'OVERDUE'
  else if (reached) verdict = 'ON_TRACK'
  else if (projected.gte(target.times(AT_RISK_RATIO))) verdict = 'AT_RISK'
  else verdict = 'BEHIND'

  // on time → the first month it is there; late → the first month after the target date
  let reachDate: ISODate | null = null
  if (reached) {
    reachDate = start.gte(target.minus(EPS)) ? g.today : (planned.find((row) => row.balance.gte(target.minus(EPS)))?.date ?? g.targetDate)
  } else {
    const step = walker(s, g.today, base, r, growthPct)
    let v = projected
    for (let m = n + 1; m <= MAX_MONTHS; m++) {
      const row = step(v, m)
      if (row.balance.gte(target.minus(EPS))) {
        reachDate = row.date
        break
      }
      v = row.balance
    }
  }

  const inflation = ONE.plus(monthlyRate(g.plan?.inflationPct ?? 0))
  let deflator = ONE
  const months: PlanMonth[] = [
    { month: 0, date: g.today, contribution: ZERO, eventIn: ZERO, eventOut: ZERO, growth: ZERO, balance: start, required: start, deflator },
  ]
  let shortfallDate: ISODate | null = null
  let lowest = ZERO
  for (const [i, row] of planned.entries()) {
    deflator = deflator.times(inflation)
    months.push({ ...row, required: requiredPath[i]!.balance, deflator })
    if (row.balance.lt(0)) {
      shortfallDate ??= row.date
      lowest = Decimal.min(lowest, row.balance)
    }
  }

  const years: PlanYear[] = []
  for (const row of months.slice(1)) {
    const year = yearOf(row.date)
    let y = years[years.length - 1]
    if (!y || y.year !== year) {
      y = { year, contribution: ZERO, eventIn: ZERO, eventOut: ZERO, growth: ZERO, endBalance: ZERO, endBalanceReal: ZERO }
      years.push(y)
    }
    y.contribution = y.contribution.plus(row.contribution)
    y.eventIn = y.eventIn.plus(row.eventIn)
    y.eventOut = y.eventOut.plus(row.eventOut)
    y.growth = y.growth.plus(row.growth)
    y.endBalance = row.balance
    y.endBalanceReal = row.balance.div(row.deflator)
  }

  // the monthly events in force next month (the yearly step-up is left out: it is not there yet)
  const running = s.runs.filter((run) => run.from <= 1 && run.to >= 1).reduce((total, run) => total.plus(run.amount), ZERO)
  return {
    progressPct: pctOf(current, target),
    remaining: Decimal.max(target.minus(current), ZERO),
    monthsLeft: n,
    projectedValue: projected,
    projectedPct: pctOf(projected, target),
    projectedGap: projected.minus(target),
    verdict,
    requiredMonthly: required,
    extraMonthlyNeeded: verdict === 'ACHIEVED' ? ZERO : Decimal.max(required.minus(base), ZERO),
    reachDate,
    projectedReal: projected.div(deflator),
    shortfallDate,
    maxDeficit: lowest.abs(),
    monthlyNow: base.plus(running),
    months,
    years,
    marks: s.marks,
  }
}

/**
 * Chart points: at most ~`maxPoints` evenly spaced months, plus the month of every event and the
 * one before it so a lump sum shows as a step, not a slope.
 */
export function planSeries(p: Pick<PlanProgress, 'months' | 'marks'>, maxPoints = 240): PlanMonth[] {
  const n = p.months.length - 1
  if (n <= maxPoints) return p.months
  const stride = Math.ceil(n / maxPoints)
  const keep = new Set<number>([n])
  for (let m = 0; m < n; m += stride) keep.add(m)
  for (const mark of p.marks) {
    keep.add(mark.month - 1)
    keep.add(mark.month)
  }
  return p.months.filter((row) => keep.has(row.month))
}

export type EventTiming = {
  /** first day the event moves money */
  start: ISODate
  /** date of the last monthly instalment (null = one-off, or no end) */
  end: ISODate | null
  /** instalments already behind us / still to come (null = no end) */
  paid: number
  left: number | null
  status: 'UPCOMING' | 'ACTIVE' | 'PAST'
}

/** Where an event stands today — for the list, and for the reminders. */
export function eventTiming(e: GoalEvent, today: ISODate): EventTiming {
  const hasLump = e.lumpSum !== 0
  const hasMonthly = e.monthly !== 0
  const from = e.monthlyFrom ?? e.date
  const start = hasLump && hasMonthly ? (e.date <= from ? e.date : from) : hasMonthly ? from : e.date
  const paid = hasMonthly ? elapsedOccurrences(from, today) : 0
  const count = hasMonthly ? (e.monthlyCount ?? null) : 0
  const left = count === null ? null : Math.max(0, count - paid)
  const end = hasMonthly && count !== null && count > 0 ? addMonths(from, count - 1) : null
  const lumpAhead = hasLump && e.date > today
  let status: EventTiming['status']
  if (start > today) status = 'UPCOMING'
  else if (lumpAhead || left === null || left > 0) status = 'ACTIVE'
  else status = 'PAST'
  return { start, end, paid, left, status }
}
