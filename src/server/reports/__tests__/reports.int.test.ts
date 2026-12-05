// RPT-01 / RPT-02 / RPT-03 — report read models against a real Postgres.
import { describe, expect, it } from 'vitest'
import { addDays, todayBkk } from '@/domain/dates'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { getDividendReport } from '../dividends'
import { getPerformanceReport, TOTAL_ID } from '../performance'
import { getTaxReport } from '../tax'

const t = useTestDb()
const today = todayBkk()
const d = (n: number) => addDays(today, n)

async function setup() {
  const u = await t.user()
  const bench = await makeInstrument({ market: 'INDEX', symbol: `BMK${Math.random().toString(36).slice(2, 7)}` })
  const stock = await makeInstrument()
  const pf = await makePortfolio(u, { name: 'หุ้นไทย', benchmarkSymbol: bench.symbol })
  await setPrice(stock.id, d(-40), 10)
  await setPrice(stock.id, d(-1), 12)
  await setPrice(bench.id, d(-41), 100)
  await setPrice(bench.id, d(-1), 110)
  await addTx(u, pf.id, 'BUY', d(-40), { instrumentId: stock.id, quantity: 100, price: 10 })
  await addTx(u, pf.id, 'DIVIDEND', d(-10), { instrumentId: stock.id, amount: 100, tax: 10 })
  return { u, pf, stock, bench }
}

describe('RPT-01: performance report', () => {
  it('RPT-01: TWR and XIRR per portfolio and total, against the benchmark, rebased chart', async () => {
    const { u, pf, bench } = await setup()
    const r = await getPerformanceReport(u)
    const row = r.portfolios.find((p) => p.id === pf.id)!
    expect(row.benchmarkSymbol).toBe(bench.symbol)

    // non-cash portfolio: the 90 THB dividend leaves the portfolio as an outflow (+9 % that day),
    // later the price goes 10 → 12 (+20 %): TWR = 1.09 × 1.20 − 1 = 30.8 %
    const all = row.periods.ALL
    expect(all.twrPct).toBeCloseTo(30.8, 6)
    expect(all.mwrPct).not.toBeNull()
    expect(all.mwrPct!).toBeGreaterThan(25)
    expect(all.xirrAnnualPct).toBeNull() // under a year: never annualised
    expect(all.benchmarkPct).toBeCloseTo(10, 6)
    expect(all.excessPct).toBeCloseTo(all.twrPct! - 10, 6)

    // the total equals the single portfolio
    expect(r.total.id).toBe(TOTAL_ID)
    expect(r.total.periods.ALL.twrPct).toBeCloseTo(all.twrPct!, 4)
    expect(r.total.benchmarkSymbol).toBe(bench.symbol)

    const chart = r.charts[pf.id]!.ALL
    expect(chart.dates.length).toBeGreaterThan(2)
    expect(chart.portfolio[0]).toBe(100)
    expect(chart.benchmark?.[0]).toBe(100)
    expect(chart.benchmark?.[chart.benchmark.length - 1]).toBeCloseTo(110, 4)
  })

  it('RPT-01: a user without transactions gets an empty report, not an error', async () => {
    const u = await t.user()
    const r = await getPerformanceReport(u)
    expect(r.portfolios).toEqual([])
    expect(r.total.inception).toBeNull()
    expect(r.total.periods.YTD.twrPct).toBeNull()
  })
})

describe('RPT-02: dividend report', () => {
  it('RPT-02: monthly bars, per holding with withholding tax and yield on cost', async () => {
    const { u, stock } = await setup()
    const year = Number(d(-10).slice(0, 4))
    const r = await getDividendReport(u, year)
    expect(r.totals).toMatchObject({ gross: 100, tax: 10, net: 90, count: 1 })
    expect(r.months).toHaveLength(12)
    expect(r.months.find((m) => m.month === d(-10).slice(0, 7))?.net).toBe(90)
    const h = r.holdings[0]!
    expect(h.instrumentId).toBe(stock.id)
    expect(h.taxRatePct).toBe(10)
    expect(h.costThb).toBe(1000)
    expect(h.yieldOnCostPct).toBe(9)
    expect(r.yieldOnCostPct).toBe(9)
    expect(r.byYear.find((y) => y.year === year)?.net).toBe(90)
    expect(r.years).toContain(year)

    const empty = await getDividendReport(u, year - 5)
    expect(empty.totals.count).toBe(0)
    expect(empty.holdings).toEqual([])
  })
})

describe('RPT-03: tax summary', () => {
  it('RPT-03: builds without a tax config (BR-07 — nothing is estimated) and lists no purchases', async () => {
    const u = await t.user()
    const r = await getTaxReport(u, 2031, today)
    expect(r.year).toBe(2031)
    expect(r.groups).toEqual([])
    if (r.available) {
      expect(r.hasConfig).toBe(false)
      expect(r.savedSoFar).toBe(0)
    }
    expect(r.years).toContain(2031)
  })
})
