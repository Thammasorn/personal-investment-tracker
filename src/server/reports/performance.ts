/**
 * RPT-01 — returns per portfolio and in total: TWR (from the daily snapshot index) and MWR /
 * XIRR (from the same snapshots' external flows + values) for YTD / 1Y / since inception, and a
 * chart of the TWR index against the portfolio's benchmark, both rebased to 100.
 *
 * The benchmark (portfolio `benchmarkSymbol`, matched on instrument symbol or Yahoo ticker) is
 * converted to THB with the USD/THB series when it is quoted in USD, so it is comparable with
 * the portfolio's THB-based TWR.
 */
import { inArray, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { addDays, addYears, startOfYear, type ISODate } from '@/domain/dates'
import type { Currency, PortfolioType } from '@/domain/enums'
import { Decimal, toNum } from '@/domain/money'
import { annualise, excessReturn, lastIndexOnOrBefore, mwr, priceReturn, rebaseOnto, twr } from '@/domain/returns'
import { aggregateSeries, type SnapshotPoint } from '@/domain/snapshots'
import { getFxSeries, getPriceSeries } from '@/server/core/prices'
import { getSnapshotSeries } from '@/server/core/snapshots'
import { getValuation } from '@/server/core/valuation'

export const PERIOD_KEYS = ['YTD', '1Y', 'ALL'] as const
export type PeriodKey = (typeof PERIOD_KEYS)[number]

export type PeriodStats = {
  key: PeriodKey
  from: ISODate | null
  to: ISODate | null
  days: number
  /** TWR over the period, % */
  twrPct: number | null
  /** MWR over the period, % (XIRR expressed over the period's length) */
  mwrPct: number | null
  /** XIRR, % per year (null for periods shorter than a year: annualising them misleads) */
  xirrAnnualPct: number | null
  /** TWR, % per year (same rule) */
  twrAnnualPct: number | null
  benchmarkPct: number | null
  /** TWR − benchmark, percentage points */
  excessPct: number | null
}

export type PerformanceRow = {
  id: string
  name: string
  type: PortfolioType | null
  color: string | null
  valueThb: number
  inception: ISODate | null
  benchmarkSymbol: string | null
  periods: Record<PeriodKey, PeriodStats>
}

export type ChartSeries = {
  dates: ISODate[]
  portfolio: (number | null)[]
  benchmark: (number | null)[] | null
}

export type PerformanceReport = {
  today: ISODate
  asOf: ISODate | null
  priceAsOf: ISODate | null
  total: PerformanceRow
  portfolios: PerformanceRow[]
  /** row id → period → rebased series */
  charts: Record<string, Record<PeriodKey, ChartSeries>>
}

export const TOTAL_ID = 'TOTAL'

const MAX_CHART_POINTS = 120

export function periodStart(key: PeriodKey, today: ISODate): ISODate | null {
  if (key === 'YTD') return addDays(startOfYear(today), -1)
  if (key === '1Y') return addYears(today, -1)
  return null
}

const pctOrNull = (v: Decimal | null | undefined, dp = 4) => (v === null || v === undefined ? null : toNum(v.times(100), dp))

type Bench = { symbol: string; series: { date: ISODate; close: Decimal }[] }

function stats(series: SnapshotPoint[], key: PeriodKey, today: ISODate, bench: Bench | null): PeriodStats {
  const from = periodStart(key, today)
  const t = twr(series, from, today)
  const m = mwr(series, from, today)
  const days = t?.days ?? 0
  const longEnough = days >= 365
  const b = bench ? priceReturn(bench.series, t?.from ?? from, today) : null
  const twrPct = t ? pctOrNull(t.ret) : null
  const benchmarkPct = b ? pctOrNull(b.ret) : null
  return {
    key,
    from: t?.from ?? null,
    to: t?.to ?? null,
    days,
    twrPct,
    mwrPct: pctOrNull(m.period),
    xirrAnnualPct: m.days >= 365 ? pctOrNull(m.annual) : null,
    twrAnnualPct: t && longEnough ? pctOrNull(annualise(t.ret, days)) : null,
    benchmarkPct,
    excessPct: twrPct !== null && benchmarkPct !== null ? toNum(excessReturn(twrPct, benchmarkPct), 4) : null,
  }
}

function chart(series: SnapshotPoint[], key: PeriodKey, today: ISODate, bench: Bench | null): ChartSeries {
  const from = periodStart(key, today)
  const startIdx = from ? Math.max(0, lastIndexOnOrBefore(series, from)) : firstInvested(series)
  const window = series.slice(startIdx)
  const step = Math.max(1, Math.ceil(window.length / MAX_CHART_POINTS))
  const picked = window.filter((_, i) => i % step === 0 || i === window.length - 1)
  const dates = picked.map((p) => p.date)
  const portfolio = rebaseOnto(dates, picked.map((p) => ({ date: p.date, value: p.twrIndex })))
  const benchmark = bench ? rebaseOnto(dates, bench.series.map((p) => ({ date: p.date, value: p.close }))) : null
  const num = (v: Decimal | null) => (v === null ? null : toNum(v, 2))
  return { dates, portfolio: portfolio.map(num), benchmark: benchmark ? benchmark.map(num) : null }
}

/** First point where something is held — the chart starts there for "since inception". */
function firstInvested(series: SnapshotPoint[]): number {
  const i = series.findIndex((p) => p.valueThb.gt(0))
  return i < 0 ? 0 : i
}

async function loadBenchmarks(symbols: string[], from: ISODate): Promise<Map<string, Bench>> {
  const out = new Map<string, Bench>()
  if (symbols.length === 0) return out
  const rows = await db
    .select({
      id: instruments.id,
      symbol: instruments.symbol,
      currency: instruments.currency,
      yahoo: sql<string | null>`${instruments.providerRef}->>'yahoo'`,
    })
    .from(instruments)
    .where(or(inArray(instruments.symbol, symbols), inArray(sql`${instruments.providerRef}->>'yahoo'`, symbols)))
  const resolved = new Map<string, { id: string; currency: Currency }>()
  for (const s of symbols) {
    const hit = rows.find((r) => r.symbol === s) ?? rows.find((r) => r.yahoo === s)
    if (hit) resolved.set(s, { id: hit.id, currency: hit.currency })
  }
  if (resolved.size === 0) return out
  const [prices, fx] = await Promise.all([
    getPriceSeries([...new Set([...resolved.values()].map((r) => r.id))], addDays(from, -10)),
    [...resolved.values()].some((r) => r.currency === 'USD') ? getFxSeries('USDTHB', addDays(from, -10)) : Promise.resolve([]),
  ])
  for (const [symbol, r] of resolved) {
    const px = prices.get(r.id) ?? []
    if (px.length === 0) continue
    const series =
      r.currency === 'USD'
        ? px.flatMap((p) => {
            const i = lastIndexOnOrBefore(fx, p.date)
            return i < 0 ? [] : [{ date: p.date, close: p.value.times(fx[i]!.value) }]
          })
        : px.map((p) => ({ date: p.date, close: p.value }))
    if (series.length) out.set(symbol, { symbol, series })
  }
  return out
}

function row(
  id: string,
  meta: { name: string; type: PortfolioType | null; color: string | null; valueThb: number; benchmarkSymbol: string | null },
  series: SnapshotPoint[],
  today: ISODate,
  bench: Bench | null,
): { row: PerformanceRow; chart: Record<PeriodKey, ChartSeries> } {
  const inv = firstInvested(series)
  const inception = series[inv]?.valueThb.gt(0) ? series[inv]!.date : null
  return {
    row: {
      id,
      ...meta,
      benchmarkSymbol: bench ? meta.benchmarkSymbol : null,
      inception,
      periods: {
        YTD: stats(series, 'YTD', today, bench),
        '1Y': stats(series, '1Y', today, bench),
        ALL: stats(series, 'ALL', today, bench),
      },
    },
    chart: {
      YTD: chart(series, 'YTD', today, bench),
      '1Y': chart(series, '1Y', today, bench),
      ALL: chart(series, 'ALL', today, bench),
    },
  }
}

export async function getPerformanceReport(userId: string): Promise<PerformanceReport> {
  const valuation = await getValuation(userId)
  const today = valuation.today
  const pfs = valuation.portfolios
  const seriesMap = await getSnapshotSeries(pfs.map((p) => p.id))
  const clip = (s: SnapshotPoint[]) => s.filter((p) => p.date <= today)

  const earliest = [...seriesMap.values()].reduce<ISODate>((m, s) => (s[0] && s[0].date < m ? s[0].date : m), today)
  const symbols = [...new Set(pfs.map((p) => p.benchmarkSymbol).filter((s): s is string => !!s))]
  const benches = await loadBenchmarks(symbols, earliest)

  const charts: PerformanceReport['charts'] = {}
  const rows: PerformanceRow[] = []
  for (const p of pfs) {
    const s = clip(seriesMap.get(p.id) ?? [])
    if (!p.hasTransactions && s.length === 0) continue
    const bench = p.benchmarkSymbol ? (benches.get(p.benchmarkSymbol) ?? null) : null
    const r = row(p.id, { name: p.name, type: p.type, color: p.color, valueThb: p.valueThb, benchmarkSymbol: p.benchmarkSymbol }, s, today, bench)
    rows.push(r.row)
    charts[p.id] = r.chart
  }

  // total: the benchmark of the largest portfolio that has one
  const totalBenchSymbol =
    [...pfs].sort((a, b) => b.valueThb - a.valueThb).find((p) => p.benchmarkSymbol && benches.has(p.benchmarkSymbol))
      ?.benchmarkSymbol ?? null
  const totalSeries = clip(aggregateSeries([...seriesMap.values()]))
  const total = row(
    TOTAL_ID,
    { name: 'TOTAL', type: null, color: null, valueThb: valuation.total.valueThb, benchmarkSymbol: totalBenchSymbol },
    totalSeries,
    today,
    totalBenchSymbol ? (benches.get(totalBenchSymbol) ?? null) : null,
  )
  charts[TOTAL_ID] = total.chart

  return {
    today,
    asOf: totalSeries[totalSeries.length - 1]?.date ?? null,
    priceAsOf: valuation.priceAsOf,
    total: total.row,
    portfolios: rows,
    charts,
  }
}

/** Headline for the reports hub: total TWR YTD. */
export function ytdHeadline(report: PerformanceReport): { twrPct: number | null; mwrPct: number | null } {
  return { twrPct: report.total.periods.YTD.twrPct, mwrPct: report.total.periods.YTD.mwrPct }
}
