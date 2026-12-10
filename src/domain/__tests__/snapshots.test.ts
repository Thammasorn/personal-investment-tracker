import { describe, expect, it } from 'vitest'
import { D, Decimal } from '../money'
import {
  ForwardFill,
  aggregateSeries,
  bkkDayOfClose,
  buildSnapshotSeries,
  changeSince,
  closeDateFor,
  dailyReturn,
  rewriteFrom,
  sameSnapshot,
  summarizeSeries,
} from '../snapshots'
import { tx } from '../testing'

const prices = (map: Record<string, number>) => {
  const pts = Object.entries(map)
    .map(([date, v]) => ({ date, value: D(v) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  const ff = new ForwardFill(pts)
  return (_id: string, date: string) => ff.at(date)
}
const thb = () => new Decimal(1)

describe('ForwardFill', () => {
  it('returns the last value on or before the date', () => {
    const ff = new ForwardFill([
      { date: '2026-01-02', value: D(10) },
      { date: '2026-01-05', value: D(12) },
    ])
    expect(ff.at('2026-01-01')).toBeNull()
    expect(ff.at('2026-01-03')!.toNumber()).toBe(10)
    expect(ff.at('2026-01-09')!.toNumber()).toBe(12)
    ff.reset()
    expect(ff.at('2026-01-02')!.toNumber()).toBe(10)
  })
})

describe('dailyReturn', () => {
  it('treats inflows as invested at the start of the day', () => {
    expect(dailyReturn(D(0), D(1100), D(1000)).toNumber()).toBe(0.1)
    expect(dailyReturn(D(1000), D(2200), D(1000)).toNumber()).toBe(0.1)
  })
  it('treats outflows as taken at the end of the day', () => {
    expect(dailyReturn(D(1000), D(600), D(-500)).toNumber()).toBe(0.1)
  })
  it('is 0 when there is no capital', () => {
    expect(dailyReturn(D(0), D(0), D(0)).toNumber()).toBe(0)
  })
})

describe('buildSnapshotSeries (NFR-01, RPT-01 TWR)', () => {
  const portfolio = { id: 'p1', currency: 'THB' as const, trackCash: false }

  it('contributions do not distort the time-weighted index', () => {
    const series = buildSnapshotSeries({
      portfolio,
      costMethod: 'WAVG',
      from: '2026-01-01',
      to: '2026-01-04',
      txs: [
        tx('BUY', '2026-01-01', { quantity: 100, price: 10 }),
        tx('BUY', '2026-01-03', { quantity: 100, price: 11 }), // adds money after a +10% day
      ],
      priceOn: prices({ '2026-01-01': 10, '2026-01-02': 11, '2026-01-03': 11, '2026-01-04': 12.1 }),
      fxOn: thb,
    })
    expect(series.map((s) => s.valueThb.toNumber())).toEqual([1000, 1100, 2200, 2420])
    expect(series.map((s) => s.netFlowThb.toNumber())).toEqual([1000, 0, 1100, 0])
    expect(series.map((s) => s.twrIndex.toDecimalPlaces(6).toNumber())).toEqual([100, 110, 110, 121])
    expect(series[3]!.costThb.toNumber()).toBe(2100)
  })

  it('values USD holdings with the FX of each day and falls back to cost without a price', () => {
    const series = buildSnapshotSeries({
      portfolio: { id: 'p1', currency: 'USD', trackCash: false },
      costMethod: 'WAVG',
      from: '2026-01-01',
      to: '2026-01-02',
      txs: [tx('BUY', '2026-01-01', { quantity: 10, price: 100, currency: 'USD', fxRate: 34 })],
      priceOn: () => null,
      fxOn: (_c, date) => (date === '2026-01-01' ? D(34) : D(35)),
    })
    expect(series.map((s) => s.valueThb.toNumber())).toEqual([34_000, 35_000])
  })

  it('includes cash for cash-tracking portfolios (sinking funds)', () => {
    const series = buildSnapshotSeries({
      portfolio: { id: 'p1', currency: 'THB', trackCash: true },
      costMethod: 'WAVG',
      from: '2026-01-25',
      to: '2026-01-27',
      txs: [
        tx('DEPOSIT', '2026-01-25', { instrumentId: null, amount: 18_000 }),
        tx('BUY', '2026-01-26', { quantity: 1000, price: 10 }),
      ],
      priceOn: prices({ '2026-01-26': 10, '2026-01-27': 10.1 }),
      fxOn: thb,
    })
    expect(series.map((s) => s.valueThb.toNumber())).toEqual([18_000, 18_000, 18_100])
    expect(series.map((s) => s.netFlowThb.toNumber())).toEqual([18_000, 0, 0])
  })

  it('a window that starts after the first trade begins at index 100 with no phantom flow', () => {
    const series = buildSnapshotSeries({
      portfolio,
      costMethod: 'WAVG',
      from: '2026-01-03',
      to: '2026-01-04',
      txs: [tx('BUY', '2026-01-01', { quantity: 100, price: 10 })],
      priceOn: prices({ '2026-01-01': 10, '2026-01-04': 11 }),
      fxOn: thb,
    })
    expect(series[0]!.netFlowThb.toNumber()).toBe(0)
    expect(series.map((s) => s.twrIndex.toNumber())).toEqual([100, 110])
  })
})

describe('aggregate + period summaries (DASH-01)', () => {
  const mk = (rows: [string, number, number][]) => {
    let prev = D(0)
    let idx = D(100)
    return rows.map(([date, value, flow]) => {
      idx = idx.times(dailyReturn(prev, D(value), D(flow)).plus(1))
      prev = D(value)
      return { date, valueThb: D(value), costThb: D(value), netFlowThb: D(flow), twrIndex: idx }
    })
  }

  it('sums portfolios and recomputes a combined index', () => {
    const a = mk([
      ['2026-01-01', 1000, 1000],
      ['2026-01-02', 1100, 0],
    ])
    const b = mk([['2026-01-02', 500, 500]])
    const total = aggregateSeries([a, b])
    expect(total.map((p) => p.valueThb.toNumber())).toEqual([1000, 1600])
    expect(total[1]!.twrIndex.toDecimalPlaces(4).toNumber()).toBeCloseTo(106.6667, 3)
  })

  it('changeSince nets out flows and uses the index for %', () => {
    const s = mk([
      ['2025-12-31', 1000, 1000],
      ['2026-01-01', 1100, 0],
      ['2026-01-02', 2100, 1000],
    ])
    const ytd = changeSince(s, '2025-12-31')
    expect(ytd.pnlThb.toNumber()).toBe(100)
    expect(ytd.pct.toDecimalPlaces(4).toNumber()).toBe(10)
    expect(changeSince([], '2025-12-31').since).toBeNull()
    // no point before the period → everything counts
    expect(changeSince(s, '2025-01-01').pnlThb.toNumber()).toBe(100)
  })

  it('summarizeSeries reports day / last move / MTD / YTD / drawdown', () => {
    const s = mk([
      ['2025-12-31', 1000, 1000],
      ['2026-01-30', 1200, 0],
      ['2026-01-31', 1200, 0],
      ['2026-02-06', 1080, 0],
      ['2026-02-07', 1080, 0],
      ['2026-02-08', 1080, 0],
    ])
    const sum = summarizeSeries(s)
    expect(sum.asOf).toBe('2026-02-08')
    expect(sum.day.pnlThb.toNumber()).toBe(0)
    expect(sum.lastMove.date).toBe('2026-02-06')
    expect(sum.lastMove.pnlThb.toNumber()).toBe(-120)
    expect(sum.mtd.pnlThb.toNumber()).toBe(-120)
    expect(sum.ytd.pnlThb.toNumber()).toBe(80)
    expect(sum.drawdownPct.toNumber()).toBe(-10)
    expect(sum.peakDate).toBe('2026-01-31')
    expect(summarizeSeries([]).asOf).toBeNull()
  })
})

describe('Bangkok-day convention and partial-rebuild guard', () => {
  it('MKT-07 / NFR-01: a US close dated D is known in Bangkok on D+1; other markets on D', () => {
    expect(bkkDayOfClose('2026-12-09', 'US')).toBe('2026-12-10')
    expect(bkkDayOfClose('2026-12-08', 'TH_FUND')).toBe('2026-12-08')
    expect(bkkDayOfClose('2026-12-31', 'US')).toBe('2027-01-01')
    expect(closeDateFor('2026-12-10', 'US')).toBe('2026-12-09')
    expect(closeDateFor('2026-12-10', 'SET')).toBe('2026-12-10')
    expect(closeDateFor(bkkDayOfClose('2026-02-28', 'US'), 'US')).toBe('2026-02-28')
  })

  it('NFR-01: sameSnapshot tolerates DB rounding but catches any change in value or chained TWR', () => {
    const p = { date: '2026-11-28', valueThb: D('1755241.41823'), costThb: D('1486511.6237'), netFlowThb: D(0), twrIndex: D('127.858688123') }
    expect(sameSnapshot(p, { ...p, valueThb: D('1755241.4182'), twrIndex: D('127.85868812') })).toBe(true)
    expect(sameSnapshot(p, { ...p, valueThb: D('2418721.3008') })).toBe(false)
    expect(sameSnapshot(p, { ...p, twrIndex: D('127.8587') })).toBe(false)
    expect(sameSnapshot(p, { ...p, costThb: D('1486000') })).toBe(false)
    expect(sameSnapshot(p, { ...p, date: '2026-11-29' })).toBe(false)
  })

  it('NFR-01: rewriteFrom restarts at the first stale stored row, keeps matching history, drops rows before the series', () => {
    const pt = (date: string, v: number, twr = 100) => ({ date, valueThb: D(v), costThb: D(1000), netFlowThb: D(0), twrIndex: D(twr) })
    const fresh = [pt('2026-11-27', 1000), pt('2026-11-28', 2000, 200), pt('2026-11-29', 2000, 200), pt('2026-11-30', 2100, 210)]
    // an earlier splice: 27–28 stale, 29 already fresh — a single boundary check would miss it
    const spliced = [pt('2026-11-27', 1000), pt('2026-11-28', 1500, 150), pt('2026-11-29', 2000, 200)]
    expect(rewriteFrom(spliced, fresh, '2026-11-30')).toBe('2026-11-28')
    expect(rewriteFrom(fresh.slice(0, 3), fresh, '2026-11-30')).toBe('2026-11-30')
    expect(rewriteFrom(fresh.slice(0, 1), fresh, '2026-11-30')).toBe('2026-11-28') // missing row
    expect(rewriteFrom([pt('2026-11-20', 5), ...fresh], fresh, '2026-11-30')).toBeNull()
    expect(rewriteFrom([], [], '2026-11-30')).toBeNull()
  })
})
