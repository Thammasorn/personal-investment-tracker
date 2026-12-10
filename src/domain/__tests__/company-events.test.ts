import { describe, expect, it } from 'vitest'
import { epsSurprisePct, pickEarnings, planDividendDates, upcomingEarnings, type EarningsRelease } from '@/domain/company-events'

const TODAY = '2026-12-10'
const rel = (date: string, epsActual: number | null, epsEstimated: number | null = 1): EarningsRelease => ({
  date,
  epsActual,
  epsEstimated,
  revenueActual: null,
  revenueEstimated: null,
})

describe('earnings dates', () => {
  it('MKT-05: next scheduled and latest reported release, whatever order the source sends', () => {
    const r = pickEarnings([rel('2026-07-16', 4.22, 3.81), rel('2027-01-21', null, 5.17), rel('2026-10-15', 4.6, 4.45), rel('2027-04-16', null)], TODAY)
    expect(r.next).toEqual({ date: '2027-01-21', epsEstimated: 5.17, revenueEstimated: null })
    expect(r.last).toMatchObject({ date: '2026-10-15', epsActual: 4.6 })
    // reported today → it is the latest, not the next
    expect(pickEarnings([rel(TODAY, 2)], TODAY)).toEqual({ next: null, last: rel(TODAY, 2) })
    expect(pickEarnings([], TODAY)).toEqual({ next: null, last: null })
  })

  it('MKT-05: a stored next date goes stale once its day has passed', () => {
    const info = { next: { date: '2026-12-09', epsEstimated: 1, revenueEstimated: null }, last: null, source: 'fmp', fetchedAt: '2026-12-01' }
    expect(upcomingEarnings(info, TODAY)).toBeNull()
    expect(upcomingEarnings({ ...info, next: { ...info.next, date: TODAY } }, TODAY)).toMatchObject({ date: TODAY })
    expect(upcomingEarnings(undefined, TODAY)).toBeNull()
  })

  it('MKT-05: EPS surprise as % of the estimate', () => {
    expect(epsSurprisePct({ epsActual: 4.6, epsEstimated: 4.45 })).toBe(3.37)
    expect(epsSurprisePct({ epsActual: -0.5, epsEstimated: -1 })).toBe(50)
    expect(epsSurprisePct({ epsActual: 1, epsEstimated: 0 })).toBeNull()
    expect(epsSurprisePct({ epsActual: null, epsEstimated: 1 })).toBeNull()
  })
})

describe('dividend pay dates from a second source', () => {
  const stored = [
    { id: 'a', xdDate: '2026-11-19', payDate: null },
    { id: 'b', xdDate: '2026-08-20', payDate: '2026-09-10' },
    { id: 'c', xdDate: '2026-05-21', payDate: null },
  ]

  it('MKT-03: fills a missing pay date of the same event (ex-dates up to 3 days apart), never overwrites one', () => {
    const plan = planDividendDates(
      stored,
      [
        { xdDate: '2026-11-20', payDate: '2026-12-10', amount: 0.98 },
        { xdDate: '2026-08-20', payDate: '2026-09-11', amount: 0.91 },
        { xdDate: '2026-05-21', payDate: null, amount: 0.91 },
      ],
      TODAY,
    )
    expect(plan).toEqual({ payDates: [{ id: 'a', payDate: '2026-12-10' }], announced: [] })
  })

  it('MKT-03: a declared dividend the price source has not listed yet is added; an old unmatched one is ignored', () => {
    const plan = planDividendDates(
      stored,
      [
        { xdDate: '2027-02-18', payDate: '2027-03-11', amount: 0.98 },
        { xdDate: '2027-02-18', payDate: '2027-03-11', amount: 0.98 },
        { xdDate: '2026-11-25', payDate: '2026-12-15', amount: 0.2 }, // 6 days from 'a' → a different event, recent
        { xdDate: '2026-02-19', payDate: '2026-03-12', amount: 0.91 },
        { xdDate: '2027-05-20', payDate: null, amount: 0 },
      ],
      TODAY,
    )
    expect(plan.payDates).toEqual([])
    expect(plan.announced.map((d) => d.xdDate)).toEqual(['2027-02-18', '2026-11-25'])
  })
})
