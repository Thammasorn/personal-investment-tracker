/**
 * Performance statistics of ONE price series (MKT-04): trailing returns, YTD, drawdowns,
 * volatility and month-by-month returns. Pure — no IO. Returns are simple price returns
 * (dividends are not re-invested); everything is expressed in percent, rounded to 2 dp.
 *
 * Conventions
 *  - `points` are daily closes / NAVs, any order, at most one per date.
 *  - the anchor is the last close on or before `asOf` — a stale series still gets sensible
 *    numbers, and `asOf` in the result tells the caller how old they are (MKT-07).
 *  - a trailing window is only reported when the history really reaches back that far
 *    (first close no later than `START_TOLERANCE_DAYS` after the window start), otherwise null.
 */
import { addDays, addMonths, addYears, monthKey, startOfYear, type ISODate } from './dates'
import { D, Decimal, HUNDRED, type Num } from './money'

export type PerfPoint = { date: ISODate; close: Num }

export type Performance = {
  /** date of the last close used */
  asOf: ISODate | null
  last: number | null
  ret1m: number | null
  ret3m: number | null
  ret6m: number | null
  ret1y: number | null
  ret3y: number | null
  retYtd: number | null
  /** worst peak-to-trough fall within the last year, % (≤ 0) */
  maxDrawdown1y: number | null
  /** current fall from the highest close of the last year, % (≤ 0) */
  drawdownFromPeak1y: number | null
  /** annualised volatility of daily returns over the last year, % */
  vol1y: number | null
  /** returns of the last 12 complete calendar months, oldest first */
  monthly: { month: string; ret: number }[]
}

/** A window start may fall on a weekend / holiday run; allow the first close to be this late. */
export const START_TOLERANCE_DAYS = 7
/** Trading days per year used to annualise volatility. */
export const TRADING_DAYS = 252
/** Fewer daily returns than this → volatility is not meaningful. */
export const MIN_RETURNS_FOR_VOL = 20

export const EMPTY_PERFORMANCE: Performance = {
  asOf: null,
  last: null,
  ret1m: null,
  ret3m: null,
  ret6m: null,
  ret1y: null,
  ret3y: null,
  retYtd: null,
  maxDrawdown1y: null,
  drawdownFromPeak1y: null,
  vol1y: null,
  monthly: [],
}

type Pt = { date: ISODate; close: Decimal }

const pct = (v: Decimal): number => v.times(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()

/** Sorted ascending, positive closes only, de-duplicated by date (last one wins), cut at `asOf`. */
export function normalizeSeries(points: readonly PerfPoint[], asOf?: ISODate): Pt[] {
  const byDate = new Map<ISODate, Decimal>()
  for (const p of points) {
    if (asOf && p.date > asOf) continue
    const close = D(p.close)
    if (close.gt(0)) byDate.set(p.date, close)
  }
  return [...byDate].map(([date, close]) => ({ date, close })).sort((a, b) => (a.date < b.date ? -1 : 1))
}

/** Last point on or before `date` in an ascending series (binary search), or null. */
export function closeOnOrBefore<T extends { date: ISODate }>(series: readonly T[], date: ISODate): T | null {
  let lo = 0
  let hi = series.length - 1
  let found: T | null = null
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const p = series[mid]!
    if (p.date <= date) {
      found = p
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}

/**
 * Close to measure a window from: the last close on or before `start`, or — when the series
 * begins a few days after `start` — its first close. Null when history is too short.
 */
function baseAt(series: readonly Pt[], start: ISODate): Pt | null {
  const before = closeOnOrBefore(series, start)
  if (before) return before
  const first = series[0]
  return first && first.date <= addDays(start, START_TOLERANCE_DAYS) ? first : null
}

/** Simple return in % from the close at `start` to the last close. */
export function returnSince(series: readonly Pt[], start: ISODate): number | null {
  const last = series.at(-1)
  const base = baseAt(series, start)
  if (!last || !base || base.date >= last.date) return null
  return pct(last.close.div(base.close).minus(1))
}

/** Worst peak-to-trough fall (%) and the current fall from the peak (%) of an ascending series. */
export function drawdowns(series: readonly Pt[]): { max: number | null; current: number | null } {
  if (series.length < 2) return { max: null, current: null }
  let peak = series[0]!.close
  let worst = new Decimal(0)
  let current = new Decimal(0)
  for (const p of series) {
    if (p.close.gt(peak)) peak = p.close
    current = p.close.div(peak).minus(1)
    if (current.lt(worst)) worst = current
  }
  return { max: pct(worst), current: pct(current) }
}

/** Annualised sample standard deviation of daily simple returns, in %. */
export function annualisedVol(series: readonly Pt[]): number | null {
  const rets: number[] = []
  for (let i = 1; i < series.length; i++) {
    rets.push(series[i]!.close.div(series[i - 1]!.close).minus(1).toNumber())
  }
  if (rets.length < MIN_RETURNS_FOR_VOL) return null
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1)
  return Number((Math.sqrt(variance) * Math.sqrt(TRADING_DAYS) * 100).toFixed(2))
}

/**
 * Month-end to month-end returns for the `count` complete months before the anchor's month,
 * oldest first. A month without a previous month-end close is skipped.
 */
export function monthlyReturns(series: readonly Pt[], count = 12): { month: string; ret: number }[] {
  const last = series.at(-1)
  if (!last) return []
  const monthEnd = new Map<string, Decimal>()
  for (const p of series) monthEnd.set(monthKey(p.date), p.close) // ascending → last close of the month wins
  const out: { month: string; ret: number }[] = []
  const anchorMonth = `${monthKey(last.date)}-01`
  for (let i = count; i >= 1; i--) {
    const month = monthKey(addMonths(anchorMonth, -i))
    const prev = monthKey(addMonths(anchorMonth, -i - 1))
    const end = monthEnd.get(month)
    const start = monthEnd.get(prev)
    if (end && start) out.push({ month, ret: pct(end.div(start).minus(1)) })
  }
  return out
}

export function computePerformance(points: readonly PerfPoint[], asOf?: ISODate): Performance {
  const series = normalizeSeries(points, asOf)
  const last = series.at(-1)
  if (!last) return { ...EMPTY_PERFORMANCE, monthly: [] }
  const anchor = last.date
  const yearAgo = addYears(anchor, -1)
  // the 1-year window includes the close it is measured from, so a fall right after it counts
  const windowStart = baseAt(series, yearAgo)?.date ?? yearAgo
  const lastYear = series.filter((p) => p.date >= windowStart)
  const dd = drawdowns(lastYear)
  return {
    asOf: anchor,
    last: last.close.toDecimalPlaces(6).toNumber(),
    ret1m: returnSince(series, addMonths(anchor, -1)),
    ret3m: returnSince(series, addMonths(anchor, -3)),
    ret6m: returnSince(series, addMonths(anchor, -6)),
    ret1y: returnSince(series, yearAgo),
    ret3y: returnSince(series, addYears(anchor, -3)),
    retYtd: returnSince(series, addDays(startOfYear(anchor), -1)),
    maxDrawdown1y: dd.max,
    drawdownFromPeak1y: dd.current,
    vol1y: annualisedVol(lastYear),
    monthly: monthlyReturns(series),
  }
}
