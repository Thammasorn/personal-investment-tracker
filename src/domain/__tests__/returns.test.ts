import { describe, expect, it } from 'vitest'
import { D } from '../money'
import {
  annualise,
  deannualise,
  dividendsByHolding,
  dividendsByMonth,
  dividendsByYear,
  excessReturn,
  lastIndexOnOrBefore,
  mwr,
  mwrCashFlows,
  priceReturn,
  rebaseOnto,
  totalDividends,
  trailingTwelveMonths,
  twr,
  xirr,
  xnpv,
  type CashFlow,
  type DividendRecord,
  type ValuePoint,
} from '../returns'
import { dailyReturn } from '../snapshots'

const n = (v: { toNumber(): number } | null | undefined) => (v ? v.toNumber() : null)

describe('lastIndexOnOrBefore', () => {
  const s = [{ date: '2026-01-01' }, { date: '2026-01-05' }, { date: '2026-01-09' }]
  it('finds the last point on/before a date', () => {
    expect(lastIndexOnOrBefore(s, '2025-12-31')).toBe(-1)
    expect(lastIndexOnOrBefore(s, '2026-01-01')).toBe(0)
    expect(lastIndexOnOrBefore(s, '2026-01-06')).toBe(1)
    expect(lastIndexOnOrBefore(s, '2027-01-01')).toBe(2)
    expect(lastIndexOnOrBefore([], '2026-01-01')).toBe(-1)
  })
})

describe('RPT-01: TWR from the snapshot index', () => {
  it('RPT-01: TWR is unaffected by the size and timing of deposits', () => {
    // day 1: deposit 1000, worth 1000 · day 2: +10 % → 1100 · day 3: deposit 10 000 → 11 100
    // day 4: −5 % → 10 545. Compounded TWR = 1.10 × 0.95 − 1 = 4.5 %
    const raw = [
      { date: '2026-01-01', value: 1000, flow: 1000 },
      { date: '2026-01-02', value: 1100, flow: 0 },
      { date: '2026-01-03', value: 11100, flow: 10000 },
      { date: '2026-01-04', value: 10545, flow: 0 },
    ]
    let index = D(100)
    let prev = D(0)
    const series = raw.map((p, i) => {
      if (i > 0) index = index.times(dailyReturn(prev, D(p.value), D(p.flow)).plus(1))
      prev = D(p.value)
      return { date: p.date, twrIndex: index }
    })
    const r = twr(series, null)!
    expect(n(r.ret)).toBeCloseTo(0.045, 10)
    expect(r.from).toBe('2026-01-01')
    expect(r.to).toBe('2026-01-04')
    expect(r.days).toBe(3)
    // only the last day
    expect(n(twr(series, '2026-01-03')!.ret)).toBeCloseTo(-0.05, 10)
    // window ending earlier
    expect(n(twr(series, '2026-01-01', '2026-01-02')!.ret)).toBeCloseTo(0.1, 10)
  })

  it('uses the index origin (100) when the series starts inside the period', () => {
    const s = [
      { date: '2026-03-01', twrIndex: 102 },
      { date: '2026-03-02', twrIndex: 110 },
    ]
    const r = twr(s, '2026-01-01')!
    expect(n(r.ret)).toBeCloseTo(0.1, 10)
    expect(r.from).toBe('2026-03-01')
  })

  it('edge cases: empty series, end before start, zero base', () => {
    expect(twr([], null)).toBeNull()
    expect(twr([{ date: '2026-03-01', twrIndex: 100 }], null, '2026-01-01')).toBeNull()
    expect(n(twr([{ date: '2026-01-01', twrIndex: 0 }, { date: '2026-01-02', twrIndex: 5 }], '2026-01-01')!.ret)).toBe(0)
  })
})

describe('annualisation', () => {
  it('annualises and de-annualises symmetrically', () => {
    expect(n(annualise(0.21, 730))).toBeCloseTo(0.1, 6)
    expect(n(deannualise(0.1, 730))).toBeCloseTo(0.21, 6)
    expect(n(annualise(0.05, 365))).toBeCloseTo(0.05, 10)
  })
  it('returns null for degenerate inputs', () => {
    expect(annualise(0.1, 0)).toBeNull()
    expect(annualise(-1, 100)).toBeNull()
    expect(deannualise(-1.5, 10)).toBeNull()
    expect(deannualise(0.1, -1)).toBeNull()
  })
})

describe('RPT-01: XIRR', () => {
  it('RPT-01: matches the Excel XIRR reference example (37.34 %)', () => {
    const flows: CashFlow[] = [
      { date: '2008-01-01', amount: -10000 },
      { date: '2008-03-01', amount: 2750 },
      { date: '2008-10-30', amount: 4250 },
      { date: '2009-02-15', amount: 3250 },
      { date: '2009-04-01', amount: 2750 },
    ]
    expect(n(xirr(flows))).toBeCloseTo(0.373362535, 6)
    expect(Math.abs(xnpv(0.373362535, flows))).toBeLessThan(0.01)
  })

  it('one-year round trip gives the simple return; order of input does not matter', () => {
    const r = xirr([
      { date: '2025-01-01', amount: 1100 },
      { date: '2024-01-01', amount: -1000 },
    ])
    // 2024 is a leap year: 366 days → (1.1)^(365/366) − 1
    expect(n(r)).toBeCloseTo(Math.pow(1.1, 365 / 366) - 1, 8)
  })

  it('handles losses and negative rates', () => {
    expect(n(xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: 500 }]))).toBeCloseTo(-0.5, 6)
  })

  it('falls back to bisection when Newton is cut short', () => {
    const flows: CashFlow[] = [
      { date: '2025-01-01', amount: -1000 },
      { date: '2025-01-31', amount: 1100 },
    ]
    expect(n(xirr(flows, { guess: -0.99, maxIterations: 2 }))).toBeCloseTo(Math.pow(1.1, 365 / 30) - 1, 6)
  })

  it('merges same-day flows and returns null without a sign change', () => {
    expect(xirr([])).toBeNull()
    expect(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2025-06-01', amount: -100 }])).toBeNull()
    expect(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2025-01-01', amount: 100 }])).toBeNull()
    expect(xnpv(0.1, [])).toBe(0)
  })

  it('returns null when no root can be bracketed', () => {
    // −100 now, +300 later, −300 even later: NPV stays negative for every rate
    expect(
      xirr([
        { date: '2025-01-01', amount: -100 },
        { date: '2026-01-01', amount: 150 },
        { date: '2027-01-01', amount: -100 },
      ]),
    ).toBeNull()
  })
})

describe('RPT-01: MWR from value + flow series', () => {
  const series: ValuePoint[] = [
    { date: '2025-01-01', valueThb: 1000, netFlowThb: 1000 },
    { date: '2025-07-01', valueThb: 2100, netFlowThb: 1000 },
    { date: '2026-01-01', valueThb: 2200, netFlowThb: 0 },
  ]

  it('since inception: deposits are the investor outflows, the end value the inflow', () => {
    expect(mwrCashFlows(series, null).map((f) => [f.date, Number(f.amount)])).toEqual([
      ['2025-01-01', -1000],
      ['2025-07-01', -1000],
      ['2026-01-01', 2200],
    ])
    const m = mwr(series, null)
    expect(m.days).toBe(365)
    expect(n(m.annual)).toBeGreaterThan(0.1)
    expect(n(m.period)).toBeCloseTo(n(m.annual)!, 6)
  })

  it('over a sub-period the starting value counts as the first investment', () => {
    const flows = mwrCashFlows(series, '2025-07-01')
    expect(flows.map((f) => [f.date, Number(f.amount)])).toEqual([
      ['2025-07-01', -2100],
      ['2026-01-01', 2200],
    ])
    const m = mwr(series, '2025-07-01')
    expect(n(m.period)).toBeCloseTo(2200 / 2100 - 1, 6)
  })

  it('edge cases: nothing to compute', () => {
    expect(mwrCashFlows([], null)).toEqual([])
    expect(mwrCashFlows(series, null, '2024-01-01')).toEqual([])
    expect(mwr([], null)).toEqual({ annual: null, period: null, from: null, to: null, days: 0 })
    const one = mwr([{ date: '2025-01-01', valueThb: 100, netFlowThb: 100 }], null)
    expect(one.annual).toBeNull()
    expect(one.period).toBeNull()
    // zero-value points add no flows
    expect(mwrCashFlows([{ date: '2025-01-01', valueThb: 0, netFlowThb: 0 }, { date: '2025-01-02', valueThb: 0, netFlowThb: 0 }], '2025-01-01')).toEqual([])
  })
})

describe('RPT-01: benchmark', () => {
  const px = [
    { date: '2026-01-02', close: 100 },
    { date: '2026-02-02', close: 110 },
    { date: '2026-03-02', close: 99 },
  ]
  it('price return between two dates, base on/before the start', () => {
    expect(n(priceReturn(px, '2026-02-05')!.ret)).toBeCloseTo(-0.1, 10)
    expect(n(priceReturn(px, null)!.ret)).toBeCloseTo(-0.01, 10)
    expect(n(priceReturn(px, '2025-01-01', '2026-02-10')!.ret)).toBeCloseTo(0.1, 10)
    expect(priceReturn(px, '2026-03-01')!.from).toBe('2026-02-02')
  })
  it('edge cases', () => {
    expect(priceReturn([], null)).toBeNull()
    expect(priceReturn(px, null, '2025-01-01')).toBeNull()
    expect(priceReturn([{ date: '2026-01-01', close: 0 }, { date: '2026-01-02', close: 1 }], null)).toBeNull()
  })
  it('excess return is portfolio minus benchmark', () => {
    expect(n(excessReturn(12.5, 10))).toBe(2.5)
  })
  it('rebases a forward-filled series to 100 on the chart dates', () => {
    const out = rebaseOnto(['2026-01-01', '2026-01-02', '2026-01-20', '2026-02-02', '2026-03-05'], px.map((p) => ({ date: p.date, value: p.close })))
    expect(out.map((v) => (v === null ? null : v.toNumber()))).toEqual([null, 100, 100, 110, 99])
    expect(rebaseOnto(['2026-01-01'], [{ date: '2026-01-01', value: 0 }])).toEqual([null])
  })
})

describe('RPT-02: dividends', () => {
  const recs: DividendRecord[] = [
    { date: '2025-12-15', holdingKey: 'A', grossThb: 100, taxThb: 10 },
    { date: '2026-01-10', holdingKey: 'A', grossThb: 200, taxThb: 20 },
    { date: '2026-01-25', holdingKey: 'B', grossThb: 50, taxThb: 15 },
    { date: '2026-06-01', holdingKey: 'B', grossThb: 50, taxThb: 15 },
  ]
  it('RPT-02: monthly buckets for one year carry gross, withholding tax and net', () => {
    const m = dividendsByMonth(recs, 2026)
    expect(m).toHaveLength(12)
    expect(m[0]!.month).toBe('2026-01')
    expect(n(m[0]!.gross)).toBe(250)
    expect(n(m[0]!.tax)).toBe(35)
    expect(n(m[0]!.net)).toBe(215)
    expect(m[0]!.count).toBe(2)
    expect(n(m[5]!.net)).toBe(35)
    expect(n(m[11]!.net)).toBe(0)
  })
  it('RPT-02: yearly totals ascending', () => {
    expect(dividendsByYear(recs).map((y) => [y.year, n(y.net)])).toEqual([
      [2025, 90],
      [2026, 250],
    ])
  })
  it('RPT-02: per holding, optionally filtered by year, largest first', () => {
    expect(dividendsByHolding(recs).map((h) => [h.holdingKey, n(h.net)])).toEqual([
      ['A', 270],
      ['B', 70],
    ])
    expect(dividendsByHolding(recs, 2025).map((h) => h.holdingKey)).toEqual(['A'])
  })
  it('totals and trailing twelve months', () => {
    expect(n(totalDividends(recs).tax)).toBe(60)
    expect(n(trailingTwelveMonths(recs, '2026-06-01').net)).toBe(340)
    expect(n(trailingTwelveMonths(recs, '2026-12-16').net)).toBe(250)
  })
  it('RPT-02: yield on cost', async () => {
    const { yieldOnCost } = await import('../returns')
    expect(n(yieldOnCost(45, 1000))).toBe(4.5)
    expect(yieldOnCost(45, 0)).toBeNull()
  })
})
