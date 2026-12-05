import { describe, expect, it } from 'vitest'
import { addDays, eachDay, toDate, type ISODate } from '../dates'
import {
  EMPTY_PERFORMANCE,
  annualisedVol,
  closeOnOrBefore,
  computePerformance,
  drawdowns,
  monthlyReturns,
  normalizeSeries,
  returnSince,
  type PerfPoint,
} from '../performance'

const weekdays = (from: ISODate, to: ISODate) =>
  eachDay(from, to).filter((d) => {
    const wd = toDate(d).getUTCDay()
    return wd !== 0 && wd !== 6
  })

/** One close per weekday from a function of the day index. */
const series = (from: ISODate, to: ISODate, f: (i: number, d: ISODate) => number): PerfPoint[] =>
  weekdays(from, to).map((date, i) => ({ date, close: f(i, date) }))

const pts = (map: Record<string, number>): PerfPoint[] => Object.entries(map).map(([date, close]) => ({ date, close }))

describe('normalizeSeries / closeOnOrBefore', () => {
  it('sorts, drops non-positive closes, keeps the last value of a duplicated date and cuts at asOf', () => {
    const s = normalizeSeries(
      [
        { date: '2026-03-03', close: 12 },
        { date: '2026-03-01', close: 10 },
        { date: '2026-03-02', close: 0 },
        { date: '2026-03-03', close: '12.5' },
        { date: '2026-03-09', close: 99 },
      ],
      '2026-03-05',
    )
    expect(s.map((p) => [p.date, p.close.toNumber()])).toEqual([
      ['2026-03-01', 10],
      ['2026-03-03', 12.5],
    ])
  })

  it('finds the last point on or before a date', () => {
    const s = normalizeSeries(pts({ '2026-01-02': 10, '2026-01-05': 11, '2026-01-06': 12 }))
    expect(closeOnOrBefore(s, '2026-01-01')).toBeNull()
    expect(closeOnOrBefore(s, '2026-01-04')!.date).toBe('2026-01-02')
    expect(closeOnOrBefore(s, '2026-01-05')!.date).toBe('2026-01-05')
    expect(closeOnOrBefore(s, '2026-12-31')!.date).toBe('2026-01-06')
  })
})

describe('MKT-04: trailing returns', () => {
  it('measures each window from the close on or before its start', () => {
    const p = computePerformance(
      pts({
        '2023-06-09': 50, // 3y base (2023-06-10 is a Saturday → on-or-before)
        '2025-06-10': 80, // 1y base
        '2025-12-10': 90, // 6m base
        '2025-12-31': 96, // YTD base = last close of the previous year
        '2026-03-10': 100, // 3m base
        '2026-05-08': 110, // 1m base (05-10 is a Sunday)
        '2026-06-10': 121,
      }),
    )
    expect(p.asOf).toBe('2026-06-10')
    expect(p.last).toBe(121)
    expect(p.ret1m).toBe(10)
    expect(p.ret3m).toBe(21)
    expect(p.ret6m).toBe(34.44)
    expect(p.ret1y).toBe(51.25)
    expect(p.ret3y).toBe(142)
    expect(p.retYtd).toBe(26.04)
  })

  it('returns null for windows the history does not reach back to', () => {
    // 4 months of history
    const p = computePerformance(series('2026-02-10', '2026-06-10', (i) => 100 + i))
    expect(p.ret1m).not.toBeNull()
    expect(p.ret3m).not.toBeNull()
    expect(p.ret6m).toBeNull()
    expect(p.ret1y).toBeNull()
    expect(p.ret3y).toBeNull()
    expect(p.retYtd).toBeNull() // started after the first week of the year
  })

  it('accepts a series that starts a few days after the window start (holiday / weekend)', () => {
    const s = normalizeSeries(pts({ '2026-01-05': 100, '2026-02-02': 105 }))
    // window start 2026-01-02 has no earlier close, the first one is 3 days later → still fine
    expect(returnSince(s, '2026-01-02')).toBe(5)
    // …but not when it starts more than a week late
    expect(returnSince(s, '2025-12-20')).toBeNull()
  })

  it('YTD of a fund launched in the first week of January uses its first NAV', () => {
    const p = computePerformance(pts({ '2026-01-05': 10, '2026-02-27': 10.5 }))
    expect(p.retYtd).toBe(5)
  })

  it('anchors on the last close, so stale data still gets numbers and reports its date (MKT-07)', () => {
    const p = computePerformance(pts({ '2026-04-30': 100, '2026-05-29': 108 }), '2026-06-10')
    expect(p.asOf).toBe('2026-05-29')
    expect(p.ret1m).toBe(8)
  })

  it('ignores closes after asOf', () => {
    const p = computePerformance(pts({ '2026-04-30': 100, '2026-05-29': 108, '2026-06-09': 500 }), '2026-06-01')
    expect(p.last).toBe(108)
  })

  it('an empty series gives nulls and no monthly rows', () => {
    expect(computePerformance([])).toEqual(EMPTY_PERFORMANCE)
    expect(computePerformance(pts({ '2026-06-10': 10 }), '2026-01-01')).toEqual(EMPTY_PERFORMANCE)
  })

  it('a single close has a price but no returns', () => {
    const p = computePerformance(pts({ '2026-06-10': 10 }))
    expect(p.last).toBe(10)
    expect(p.ret1m).toBeNull()
    expect(p.maxDrawdown1y).toBeNull()
    expect(p.vol1y).toBeNull()
  })
})

describe('MKT-04: drawdown', () => {
  it('max drawdown is the worst peak-to-trough fall, current drawdown is measured from the peak', () => {
    const s = normalizeSeries(pts({ '2026-01-01': 100, '2026-01-02': 120, '2026-01-03': 90, '2026-01-04': 130, '2026-01-05': 117 }))
    expect(drawdowns(s)).toEqual({ max: -25, current: -10 })
  })

  it('is 0 for a series that only rises', () => {
    expect(drawdowns(normalizeSeries(pts({ '2026-01-01': 1, '2026-01-02': 2, '2026-01-03': 3 })))).toEqual({ max: 0, current: 0 })
  })

  it('only looks at the last year', () => {
    const p = computePerformance(
      pts({
        '2024-01-10': 200, // an old peak — must not count
        '2024-06-10': 50,
        '2025-06-10': 100,
        '2025-09-10': 150,
        '2026-01-12': 105,
        '2026-06-10': 135,
      }),
    )
    expect(p.maxDrawdown1y).toBe(-30) // 150 → 105
    expect(p.drawdownFromPeak1y).toBe(-10) // 150 → 135
  })

  it('counts a fall that starts at the close the year is measured from', () => {
    const p = computePerformance(pts({ '2025-06-09': 100, '2025-06-20': 80, '2026-06-10': 90 }))
    expect(p.maxDrawdown1y).toBe(-20)
    expect(p.drawdownFromPeak1y).toBe(-10)
  })
})

describe('MKT-04: volatility', () => {
  it('annualises the sample standard deviation of daily returns', () => {
    // alternating +1% / −1% → mean ≈ 0, stdev ≈ 1% → ≈ 15.9% a year
    const s = normalizeSeries(series('2026-01-01', '2026-06-10', (i) => (i % 2 === 0 ? 100 : 101)))
    const vol = annualisedVol(s)!
    expect(vol).toBeGreaterThan(15.5)
    expect(vol).toBeLessThan(16.3)
  })

  it('is 0 for a flat series and null when there are too few returns', () => {
    expect(annualisedVol(normalizeSeries(series('2026-01-01', '2026-03-31', () => 10)))).toBe(0)
    expect(annualisedVol(normalizeSeries(series('2026-01-01', '2026-01-15', (i) => 10 + i)))).toBeNull()
  })
})

describe('MKT-04: monthly returns', () => {
  it('gives the last 12 complete months, oldest first, month-end to month-end', () => {
    // price = 100 on every day of 2025-05, then +1 per month at each month end
    const monthEnds: Record<string, number> = {}
    let price = 100
    for (let m = 5; m <= 12; m++) monthEnds[`2025-${String(m).padStart(2, '0')}-28`] = price++
    for (let m = 1; m <= 6; m++) monthEnds[`2026-${String(m).padStart(2, '0')}-${m === 6 ? '10' : '28'}`] = price++
    const rows = monthlyReturns(normalizeSeries(pts(monthEnds)))
    expect(rows).toHaveLength(12)
    expect(rows[0]).toEqual({ month: '2025-06', ret: 1 }) // 100 → 101
    expect(rows.at(-1)!.month).toBe('2026-05') // June is not complete yet
    expect(rows.at(-1)!.ret).toBe(0.9) // 111 → 112
  })

  it('skips months without a previous month-end close', () => {
    const rows = monthlyReturns(normalizeSeries(pts({ '2026-03-31': 100, '2026-04-30': 110, '2026-05-29': 99, '2026-06-05': 100 })))
    expect(rows).toEqual([
      { month: '2026-04', ret: 10 },
      { month: '2026-05', ret: -10 },
    ])
  })

  it('uses the last close of each month', () => {
    const s = series('2026-01-01', '2026-03-10', (_i, d) => (d === '2026-01-30' ? 100 : d === '2026-02-27' ? 120 : 7))
    expect(monthlyReturns(normalizeSeries(s))).toEqual([{ month: '2026-02', ret: 20 }])
  })
})

describe('computePerformance on a long daily series', () => {
  it('is consistent with compound growth', () => {
    // exactly +0.1% per weekday for a little over three years
    const from = '2023-05-01'
    const to = '2026-06-10'
    const p = computePerformance(series(from, to, (i) => 100 * 1.001 ** i))
    const days1m = weekdays(addDays('2026-05-10', -2), to).length - 1 // from Fri 2026-05-08
    expect(p.ret1m).toBeCloseTo((1.001 ** days1m - 1) * 100, 1)
    expect(p.ret3y).toBeGreaterThan(100)
    expect(p.maxDrawdown1y).toBe(0)
    expect(p.drawdownFromPeak1y).toBe(0)
    expect(p.vol1y).toBeCloseTo(0, 1)
    expect(p.monthly).toHaveLength(12)
    expect(p.monthly.every((m) => m.ret > 1.5 && m.ret < 2.6)).toBe(true)
  })
})
