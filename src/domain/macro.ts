/**
 * US economic backdrop from FRED (MKT-08 proposed). Pure — no IO.
 *
 * A handful of series a non-expert can read: long-term interest rates, the yield curve, the
 * Fed's policy rate, inflation, unemployment and the extra yield risky companies must pay.
 * Facts only (latest value, change over a month and a year, two textbook signals with fixed
 * definitions) — what they mean for the portfolio is Claude's call, never a rule here.
 */
import { addDays, monthKey, type ISODate } from './dates'

export type MacroKey = 'YIELD_10Y' | 'CURVE_10Y2Y' | 'FED_FUNDS' | 'INFLATION' | 'UNEMPLOYMENT' | 'HY_SPREAD'

export type MacroSeriesDef = {
  key: MacroKey
  /** FRED series id */
  seriesId: string
  /** D = daily (business days), M = monthly (one value per month, dated the 1st) */
  freq: 'D' | 'M'
  /** LEVEL = the value as published; YOY = % change against the same month a year earlier */
  transform: 'LEVEL' | 'YOY'
}

/** What the app keeps (order = display order). */
export const MACRO_SERIES: readonly MacroSeriesDef[] = [
  { key: 'YIELD_10Y', seriesId: 'DGS10', freq: 'D', transform: 'LEVEL' },
  { key: 'CURVE_10Y2Y', seriesId: 'T10Y2Y', freq: 'D', transform: 'LEVEL' },
  { key: 'FED_FUNDS', seriesId: 'DFF', freq: 'D', transform: 'LEVEL' },
  { key: 'INFLATION', seriesId: 'CPIAUCSL', freq: 'M', transform: 'YOY' },
  { key: 'UNEMPLOYMENT', seriesId: 'UNRATE', freq: 'M', transform: 'LEVEL' },
  { key: 'HY_SPREAD', seriesId: 'BAMLH0A0HYM2', freq: 'D', transform: 'LEVEL' },
]

/**
 * Sahm rule (Claudia Sahm, 2019): a recession has usually begun once the 3-month average
 * unemployment rate is 0.5 point or more above its low of the previous 12 months. A fixed
 * definition of the indicator, not a tunable threshold.
 */
export const SAHM_TRIGGER = 0.5

export type MacroPoint = { date: ISODate; value: number }

export type MacroIndicator = {
  key: MacroKey
  seriesId: string
  freq: 'D' | 'M'
  /** every value here is a percentage or percentage points */
  asOf: ISODate | null
  value: number | null
  /** change against about a month earlier (the previous release for monthly series), in points */
  change1m: number | null
  /** change against about a year earlier, in points */
  change1y: number | null
  /** last ~13 months of the displayed value, ascending — for a sparkline */
  recent: MacroPoint[]
  /** CURVE_10Y2Y: short-term rates above long-term ones */
  inverted?: boolean
  /** UNEMPLOYMENT: the Sahm-rule reading and whether it is at / above `SAHM_TRIGGER` */
  sahm?: { value: number; triggered: boolean } | null
}

/** The indicators as Claude receives them (AI-01 snapshot `us_macro`, IDEA-08 ideas context). */
export type MacroForAi = {
  source: 'FRED'
  as_of: ISODate | null
  indicators: {
    key: MacroKey
    series_id: string
    /** what the number is, in Thai */
    text: string
    value: number
    as_of: ISODate
    change_1m: number | null
    change_1y: number | null
    inverted?: boolean
    sahm?: { value: number; triggered: boolean } | null
  }[]
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** Ascending, finite values only, one per date (the last one wins). */
function clean(points: readonly MacroPoint[]): MacroPoint[] {
  const byDate = new Map<ISODate, number>()
  for (const p of points) if (Number.isFinite(p.value)) byDate.set(p.date, p.value)
  return [...byDate].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, value]) => ({ date, value }))
}

/** The latest point dated on or before `date`, or null. `points` ascending. */
export function pointOnOrBefore(points: readonly MacroPoint[], date: ISODate): MacroPoint | null {
  let found: MacroPoint | null = null
  for (const p of points) {
    if (p.date > date) break
    found = p
  }
  return found
}

/** Year-on-year % change of a monthly index (CPI → inflation). Months without a year-earlier value are dropped. */
export function yoySeries(points: readonly MacroPoint[]): MacroPoint[] {
  const byMonth = new Map(points.map((p) => [monthKey(p.date), p.value]))
  const out: MacroPoint[] = []
  for (const p of points) {
    const [y, m] = monthKey(p.date).split('-')
    const before = byMonth.get(`${Number(y) - 1}-${m}`)
    if (before === undefined || before === 0) continue
    out.push({ date: p.date, value: r2((p.value / before - 1) * 100) })
  }
  return out
}

/** Sahm-rule reading of a monthly unemployment series (ascending), or null with < 15 months. */
export function sahmValue(points: readonly MacroPoint[]): number | null {
  if (points.length < 15) return null
  const ma3: number[] = []
  for (let i = 2; i < points.length; i++) ma3.push((points[i]!.value + points[i - 1]!.value + points[i - 2]!.value) / 3)
  const now = ma3[ma3.length - 1]!
  const prior = ma3.slice(-13, -1)
  return r2(now - Math.min(...prior))
}

/** One indicator from its raw observations. */
export function macroIndicator(def: MacroSeriesDef, raw: readonly MacroPoint[]): MacroIndicator {
  const base = clean(raw)
  const series = def.transform === 'YOY' ? yoySeries(base) : base
  const last = series[series.length - 1] ?? null
  const empty: MacroIndicator = { key: def.key, seriesId: def.seriesId, freq: def.freq, asOf: null, value: null, change1m: null, change1y: null, recent: [] }
  if (!last) return def.key === 'UNEMPLOYMENT' ? { ...empty, sahm: null } : empty

  const monthAgo = def.freq === 'M' ? (series[series.length - 2] ?? null) : pointOnOrBefore(series, addDays(last.date, -30))
  const yearAgo = def.freq === 'M' ? (series[series.length - 13] ?? null) : pointOnOrBefore(series, addDays(last.date, -365))
  const out: MacroIndicator = {
    ...empty,
    asOf: last.date,
    value: r2(last.value),
    change1m: monthAgo ? r2(last.value - monthAgo.value) : null,
    change1y: yearAgo ? r2(last.value - yearAgo.value) : null,
    recent: series.filter((p) => p.date >= addDays(last.date, -400)).map((p) => ({ date: p.date, value: r2(p.value) })),
  }
  if (def.key === 'CURVE_10Y2Y') out.inverted = last.value < 0
  if (def.key === 'UNEMPLOYMENT') {
    const s = sahmValue(series)
    out.sahm = s === null ? null : { value: s, triggered: s >= SAHM_TRIGGER }
  }
  return out
}

/** Every indicator of `MACRO_SERIES`, from observations keyed by FRED series id. */
export function macroIndicators(observations: Readonly<Record<string, readonly MacroPoint[]>>): MacroIndicator[] {
  return MACRO_SERIES.map((def) => macroIndicator(def, observations[def.seriesId] ?? []))
}
