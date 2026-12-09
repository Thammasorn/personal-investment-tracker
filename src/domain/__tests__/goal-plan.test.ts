import { describe, expect, it } from 'vitest'
import { eventTiming, planProgress, planSeries, type GoalEvent, type PlanInput } from '../goal-plan'
import { goalProgress, monthlyRate } from '../goals'
import { D, ONE } from '../money'

const today = '2026-12-09'

/** the goal in the owner's card: retire at 45 */
const retire: PlanInput = {
  currentValue: 3_000_000,
  targetAmount: 20_000_000,
  targetDate: '2040-06-12',
  today,
  monthlyContribution: 36_000,
  annualReturnPct: 5,
}

const flat: PlanInput = { currentValue: 100_000, targetAmount: 500_000, targetDate: '2028-12-09', today, monthlyContribution: 5_000, annualReturnPct: 0 }

let seq = 0
const ev = (e: Partial<GoalEvent>): GoalEvent => ({ id: `e${++seq}`, name: 'x', kind: 'ADJUST', date: today, lumpSum: 0, monthly: 0, ...e })
const withEvents = (g: PlanInput, events: GoalEvent[], extra: Partial<NonNullable<PlanInput['plan']>> = {}): PlanInput => ({ ...g, plan: { events, ...extra } })
const num = (d: { toNumber(): number }) => d.toNumber()

describe('GOAL-07 (proposed): an empty plan is the GOAL-02 projection', () => {
  it.each([
    ['the card goal', retire],
    ['no return', flat],
    ['negative return', { ...retire, annualReturnPct: -8 }],
    ['everything lost', { ...flat, annualReturnPct: -100 }],
    ['target date not on the day of the month', { ...retire, targetDate: '2031-03-28' }],
    ['due in two weeks', { ...flat, targetDate: '2026-12-23' }],
    ['overdue', { ...flat, targetDate: '2026-11-01' }],
    ['already there', { ...flat, currentValue: 600_000 }],
  ])('GOAL-07: %s — same value, required contribution and verdict as the closed form', (_name, g) => {
    const old = goalProgress(g)
    const p = planProgress(g)
    expect(num(p.projectedValue)).toBeCloseTo(num(old.projectedValue), 2)
    expect(num(p.requiredMonthly)).toBeCloseTo(num(old.requiredMonthly), 2)
    expect(num(p.extraMonthlyNeeded)).toBeCloseTo(num(old.extraMonthlyNeeded), 2)
    expect(p.verdict).toBe(old.verdict)
    expect(p.monthsLeft).toBe(old.monthsLeft)
    expect(num(p.progressPct)).toBe(num(old.progressPct))
    expect(p.months).toHaveLength(old.monthsLeft + 1)
    expect(p.shortfallDate).toBeNull()
    expect(num(p.monthlyNow)).toBe(g.monthlyContribution)
  })

  it('GOAL-07: a plan without events (null / {}) is accepted', () => {
    expect(num(planProgress({ ...flat, plan: null }).projectedValue)).toBe(220_000)
    expect(num(planProgress({ ...flat, plan: {} }).projectedValue)).toBe(220_000)
  })
})

describe('GOAL-07 (proposed): the three cases in the card', () => {
  const r = monthlyRate(5)
  const n = planProgress(retire).monthsLeft
  const grow = (months: number) => ONE.plus(r).pow(months)
  const annuity = (payments: number) => grow(payments).minus(1).div(r)
  const plain = planProgress(retire).projectedValue

  it('GOAL-07: a mortgage of 40k a month that ends in 4 years adds 40k a month from then on', () => {
    const p = planProgress(withEvents(retire, [ev({ kind: 'DEBT_END', date: '2030-12-09', monthly: 40_000 })]))
    // first extra 40k at the end of month 48, the last one on the target date
    const payments = n - 48 + 1
    expect(num(p.projectedValue)).toBeCloseTo(num(plain.plus(D(40_000).times(annuity(payments)))), 2)
    expect(num(p.months[47]!.eventIn)).toBe(0)
    expect(num(p.months[48]!.eventIn)).toBe(40_000)
    expect(num(p.months[n]!.eventIn)).toBe(40_000)
    expect(p.marks).toEqual([{ eventId: expect.any(String), month: 48, edge: 'start' }])
    expect(num(p.requiredMonthly)).toBeLessThan(num(planProgress(retire).requiredMonthly))
  })

  it('GOAL-07: a car in 2 years — 250k down, then 12k a month for 60 instalments', () => {
    const car = ev({ kind: 'PURCHASE', date: '2028-12-09', lumpSum: -250_000, monthly: -12_000, monthlyFrom: '2029-01-09', monthlyCount: 60 })
    const p = planProgress(withEvents(retire, [car]))
    // down payment at month 24; instalments at months 25…84
    const expected = plain.minus(D(250_000).times(grow(n - 24))).minus(D(12_000).times(annuity(60)).times(grow(n - 84)))
    expect(num(p.projectedValue)).toBeCloseTo(num(expected), 2)
    expect(num(p.months[24]!.eventOut)).toBe(250_000)
    expect(num(p.months[25]!.eventOut)).toBe(12_000)
    expect(num(p.months[84]!.eventOut)).toBe(12_000)
    expect(num(p.months[85]!.eventOut)).toBe(0)
    expect(p.marks.map((m) => [m.month, m.edge])).toEqual([[24, 'start'], [25, 'start'], [84, 'end']])
    expect(num(p.requiredMonthly)).toBeGreaterThan(num(planProgress(retire).requiredMonthly))
  })

  it('GOAL-07: a special event in some year takes a lump sum out', () => {
    const p = planProgress(withEvents(retire, [ev({ kind: 'WITHDRAW', date: '2033-06-09', lumpSum: -500_000 })]))
    expect(num(p.projectedValue)).toBeCloseTo(num(plain.minus(D(500_000).times(grow(n - 78)))), 2)
    expect(num(p.months[78]!.eventOut)).toBe(500_000)
  })

  it('GOAL-07: all three together — the contribution that still gets there on time really does', () => {
    const events = [
      ev({ kind: 'DEBT_END', date: '2030-12-09', monthly: 40_000 }),
      ev({ kind: 'PURCHASE', date: '2028-12-09', lumpSum: -250_000, monthly: -12_000, monthlyFrom: '2029-01-09', monthlyCount: 60 }),
      ev({ kind: 'WITHDRAW', date: '2033-06-09', lumpSum: -500_000 }),
    ]
    const p = planProgress(withEvents(retire, events, { contributionGrowthPct: 3 }))
    const fixed = planProgress({ ...withEvents(retire, events, { contributionGrowthPct: 3 }), monthlyContribution: p.requiredMonthly })
    expect(num(fixed.projectedGap)).toBeCloseTo(0, 2)
    expect(fixed.verdict).toBe('ON_TRACK')
    expect(num(fixed.extraMonthlyNeeded)).toBe(0)
    // the required path in the chart ends on the target
    expect(num(p.months[p.monthsLeft]!.required)).toBeCloseTo(20_000_000, 2)
  })
})

describe('GOAL-07 (proposed): which month an event belongs to', () => {
  const lump = (date: string, g: PlanInput = flat) => num(planProgress(withEvents(g, [ev({ date, lumpSum: 1_000 })])).projectedValue) - num(planProgress(g).projectedValue)

  it('GOAL-07: today and earlier are in the past; tomorrow counts', () => {
    expect(lump('2026-12-09')).toBe(0)
    expect(lump('2025-01-01')).toBe(0)
    expect(lump('2026-12-10')).toBe(1_000)
  })

  it('GOAL-07: the horizon ends on the target date itself, not on a month boundary', () => {
    // 6 steps, target 11 days after the sixth month boundary
    const g = { ...flat, targetDate: '2027-06-20' }
    expect(planProgress(g).monthsLeft).toBe(6)
    expect(lump('2027-06-15', g)).toBe(1_000)
    expect(lump('2027-06-20', g)).toBe(1_000)
    expect(lump('2027-06-21', g)).toBe(0)
    // 7 steps, target 14 days before the seventh month boundary
    const h = { ...flat, targetDate: '2027-06-25' }
    expect(planProgress(h).monthsLeft).toBe(7)
    expect(lump('2027-06-25', h)).toBe(1_000)
    expect(lump('2027-07-01', h)).toBe(0)
    expect(planProgress(h).months[7]!.date).toBe('2027-06-25')
  })

  it('GOAL-07: a target less than a month away still sees what happens before it', () => {
    const g = { ...flat, targetDate: '2026-12-20' }
    expect(planProgress(g).monthsLeft).toBe(0)
    expect(lump('2026-12-15', g)).toBe(1_000)
    expect(lump('2026-12-21', g)).toBe(0)
    const p = planProgress(withEvents(g, [ev({ date: '2026-12-12', monthly: -3_000, monthlyCount: 4 })]))
    expect(num(p.projectedValue)).toBe(97_000)
    expect(num(p.requiredMonthly)).toBe(403_000)
  })

  it('GOAL-07: instalments already paid are not counted again', () => {
    // 12 instalments from 31 Jan 2026: eleven are behind us on 9 Dec, one is left (31 Dec)
    const p = planProgress(withEvents(flat, [ev({ date: '2026-01-31', monthly: -2_000, monthlyCount: 12 })]))
    expect(num(p.projectedValue)).toBe(220_000 - 2_000)
    expect(num(p.months[1]!.eventOut)).toBe(2_000)
    expect(num(p.months[2]!.eventOut)).toBe(0)
    expect(p.marks).toEqual([{ eventId: expect.any(String), month: 1, edge: 'end' }])
    // all paid → nothing
    expect(num(planProgress(withEvents(flat, [ev({ date: '2025-01-31', monthly: -2_000, monthlyCount: 12 })])).projectedValue)).toBe(220_000)
  })

  it('GOAL-07: month-end instalments take one step each (no two in the same month)', () => {
    const g = { ...flat, today: '2027-01-30', targetDate: '2028-01-30' }
    const p = planProgress(withEvents(g, [ev({ date: '2027-01-31', monthly: -1_000, monthlyCount: 3 })]))
    expect(p.months.slice(1, 5).map((m) => num(m.eventOut))).toEqual([1_000, 1_000, 1_000, 0])
  })

  it('GOAL-07: instalments that run past the target date only count up to it', () => {
    const p = planProgress(withEvents(flat, [ev({ date: '2028-10-09', monthly: -1_000, monthlyCount: 60 })]))
    // months 22, 23, 24
    expect(num(p.projectedValue)).toBe(220_000 - 3_000)
    expect(p.marks).toEqual([{ eventId: expect.any(String), month: 22, edge: 'start' }])
  })

  it('GOAL-07: an event after the target date does not change the projection', () => {
    const p = planProgress(withEvents(flat, [ev({ date: '2029-06-01', lumpSum: -90_000 })]))
    expect(num(p.projectedValue)).toBe(220_000)
    expect(p.marks).toEqual([])
  })

  it('GOAL-07: an open-ended monthly event that has started applies from the next month on', () => {
    const p = planProgress(withEvents(flat, [ev({ date: '2026-06-09', monthly: 1_000 })]))
    expect(num(p.projectedValue)).toBe(220_000 + 24_000)
    expect(num(p.monthlyNow)).toBe(6_000)
    expect(p.marks).toEqual([])
  })
})

describe('GOAL-07 (proposed): contribution step-up, shortfall, verdict, reach date', () => {
  it('GOAL-07: the base contribution steps up every January; event amounts do not', () => {
    // 14 steps: 9 Jan … 9 Dec 2027 (12 × 1,100) and 9 Jan, 9 Feb 2028 (2 × 1,210)
    const g = { ...flat, currentValue: 0, monthlyContribution: 1_000, targetDate: '2028-02-09' }
    const plan = { events: [ev({ date: '2026-12-20', monthly: 100 })], contributionGrowthPct: 10 }
    const p = planProgress({ ...g, plan })
    expect(num(p.projectedValue)).toBeCloseTo(12 * 1_100 + 2 * 1_210 + 14 * 100, 6)
    expect(p.years.map((y) => [y.year, Math.round(num(y.contribution)), num(y.eventIn)])).toEqual([[2027, 13_200, 1_200], [2028, 2_420, 200]])
    expect(num(p.monthlyNow)).toBeCloseTo(1_200, 6)
    // the required amount is the starting level, which grows the same way
    const fixed = planProgress({ ...g, monthlyContribution: p.requiredMonthly, plan })
    expect(num(fixed.projectedValue)).toBeCloseTo(500_000, 2)
  })

  it('GOAL-07: money that runs out before an event is paid for is a shortfall', () => {
    const g = { ...flat, monthlyContribution: 0 }
    const p = planProgress(withEvents(g, [ev({ date: '2027-03-01', lumpSum: -250_000 })]))
    expect(p.shortfallDate).toBe('2027-03-09')
    expect(num(p.maxDeficit)).toBe(150_000)
    expect(p.verdict).toBe('BEHIND')
    expect(num(planProgress(g).maxDeficit)).toBe(0)
  })

  it('GOAL-07: having the amount today is not "achieved" when a planned withdrawal takes it below the target', () => {
    const g = { ...flat, currentValue: 520_000, monthlyContribution: 0 }
    expect(planProgress(g).verdict).toBe('ACHIEVED')
    const p = planProgress(withEvents(g, [ev({ date: '2027-06-01', lumpSum: -250_000 })]))
    expect(p.verdict).toBe('BEHIND')
    expect(num(p.extraMonthlyNeeded)).toBeGreaterThan(0)
    expect(p.reachDate).toBeNull()
  })

  it('GOAL-07: reach date — on time: the first month it is there; late: the first month after the target date', () => {
    const onTime = planProgress({ ...flat, monthlyContribution: 20_000 })
    expect(onTime.verdict).toBe('ON_TRACK')
    expect(onTime.reachDate).toBe('2028-08-09')
    const late = planProgress(flat)
    expect(late.verdict).toBe('BEHIND')
    expect(late.reachDate).toBe('2033-08-09')
    // crosses the target early, then a withdrawal puts it behind: the date must not be before the target date
    const dip = planProgress(withEvents({ ...flat, monthlyContribution: 20_000 }, [ev({ date: '2028-11-20', lumpSum: -200_000 })]))
    expect(dip.verdict).toBe('BEHIND')
    expect(dip.reachDate! > flat.targetDate).toBe(true)
    expect(planProgress({ ...flat, monthlyContribution: 0 }).reachDate).toBeNull()
    expect(planProgress({ ...flat, currentValue: 600_000 }).reachDate).toBe(today)
  })

  it('GOAL-07: a total loss still gives a finite required contribution', () => {
    const p = planProgress(withEvents({ ...flat, annualReturnPct: -100 }, [ev({ date: '2027-06-01', lumpSum: -1_000 })]))
    expect(num(p.projectedValue)).toBe(5_000)
    expect(num(p.requiredMonthly)).toBe(500_000)
  })
})

describe('GOAL-07 (proposed): today\'s money and the yearly table', () => {
  const events = [ev({ date: '2028-12-09', lumpSum: -250_000, monthly: -12_000, monthlyFrom: '2029-01-09', monthlyCount: 60 }), ev({ date: '2030-12-09', monthly: 40_000 })]

  it('GOAL-07: inflation only changes the today\'s-money figures, never the verdict', () => {
    const nominal = planProgress(withEvents(retire, events))
    const real = planProgress(withEvents(retire, events, { inflationPct: 2 }))
    expect(num(real.projectedValue)).toBe(num(nominal.projectedValue))
    expect(real.verdict).toBe(nominal.verdict)
    expect(num(real.requiredMonthly)).toBe(num(nominal.requiredMonthly))
    expect(num(nominal.projectedReal)).toBe(num(nominal.projectedValue))
    const n = real.monthsLeft
    expect(num(real.projectedReal)).toBeCloseTo(num(real.projectedValue) / 1.02 ** (n / 12), 2)
    expect(num(real.months[12]!.deflator)).toBeCloseTo(1.02, 10)
  })

  it('GOAL-07: the yearly rows add up to the month-by-month path', () => {
    const p = planProgress(withEvents(retire, events, { contributionGrowthPct: 3, inflationPct: 2 }))
    expect(p.years[0]!.year).toBe(2027)
    expect(p.years.at(-1)!.year).toBe(2040)
    let balance = D(retire.currentValue)
    for (const y of p.years) {
      balance = balance.plus(y.contribution).plus(y.eventIn).minus(y.eventOut).plus(y.growth)
      expect(num(y.endBalance)).toBeCloseTo(num(balance), 4)
    }
    expect(num(p.years.at(-1)!.endBalance)).toBe(num(p.projectedValue))
    expect(num(p.years.at(-1)!.endBalanceReal)).toBeCloseTo(num(p.projectedReal), 6)
    const y2028 = p.years.find((y) => y.year === 2028)!
    expect(num(y2028.eventOut)).toBe(250_000)
    expect(num(p.years.find((y) => y.year === 2029)!.eventOut)).toBe(12 * 12_000)
    expect(num(p.years.find((y) => y.year === 2031)!.eventIn)).toBe(12 * 40_000)
  })

  it('GOAL-07: chart points keep every event month and the one before it', () => {
    const p = planProgress(withEvents(retire, events))
    expect(planSeries(p, 400)).toHaveLength(p.months.length)
    const sampled = planSeries(p, 20)
    expect(sampled.length).toBeLessThan(40)
    const months = sampled.map((m) => m.month)
    expect(months[0]).toBe(0)
    expect(months.at(-1)).toBe(p.monthsLeft)
    for (const mark of p.marks) expect(months).toEqual(expect.arrayContaining([mark.month - 1, mark.month]))
  })
})

describe('GOAL-07 (proposed): where an event stands today', () => {
  it('GOAL-07: upcoming, in progress and finished events', () => {
    const car = ev({ date: '2028-12-09', lumpSum: -250_000, monthly: -12_000, monthlyFrom: '2029-01-09', monthlyCount: 60 })
    expect(eventTiming(car, today)).toEqual({ start: '2028-12-09', end: '2033-12-09', paid: 0, left: 60, status: 'UPCOMING' })
    expect(eventTiming(car, '2029-03-09')).toMatchObject({ paid: 3, left: 57, status: 'ACTIVE' })
    expect(eventTiming(car, '2033-12-09')).toMatchObject({ paid: 60, left: 0, status: 'PAST' })
    expect(eventTiming(ev({ date: '2030-12-09', monthly: 40_000 }), '2031-01-01')).toEqual({ start: '2030-12-09', end: null, paid: 1, left: null, status: 'ACTIVE' })
    expect(eventTiming(ev({ date: '2026-12-09', lumpSum: -1 }), today)).toMatchObject({ start: '2026-12-09', end: null, status: 'PAST' })
    expect(eventTiming(ev({ date: '2026-12-10', lumpSum: -1 }), today).status).toBe('UPCOMING')
    // monthly part starts before the lump sum
    expect(eventTiming(ev({ date: '2027-06-01', lumpSum: 5, monthly: 1, monthlyFrom: '2027-01-01', monthlyCount: 2 }), '2027-03-01')).toMatchObject({ start: '2027-01-01', left: 0, status: 'ACTIVE' })
  })
})
