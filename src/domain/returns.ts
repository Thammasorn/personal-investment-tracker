/**
 * Return maths for the reports (RPT-01, RPT-02). Pure — no IO.
 *
 *  - TWR (time-weighted) over a period, read from the daily snapshot TWR index (starts at 100).
 *  - MWR (money-weighted) as XIRR of dated external flows plus the start / end value.
 *  - annualisation, benchmark price return, rebasing to 100 for charts, excess return.
 *  - dividend aggregation by month / year / holding and yield on cost.
 *
 * Returns are fractions (0.05 = 5 %) unless a name says `Pct`.
 *
 * XIRR is a root search on the NPV polynomial; it runs on JS floats internally (a rate solver,
 * not money arithmetic) and hands back a Decimal. Money totals stay in Decimal throughout.
 */
import { diffDays, type ISODate } from './dates'
import { D, Decimal, ZERO, type Num } from './money'

export const DAYS_PER_YEAR = 365

/* ───────────────────────────── helpers ───────────────────────────── */

/** Position of the last element dated on/before `date` in an ascending series, or −1. */
export function lastIndexOnOrBefore<T extends { date: ISODate }>(series: readonly T[], date: ISODate): number {
  let lo = 0
  let hi = series.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (series[mid]!.date <= date) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

export type PeriodReturn = {
  /** first day the return counts from (the base point's date, or the series start) */
  from: ISODate
  to: ISODate
  /** total return over the period, fraction */
  ret: Decimal
  days: number
}

/* ───────────────────────────── TWR ───────────────────────────── */

export type IndexPoint = { date: ISODate; twrIndex: Num }

/**
 * Time-weighted return over (`from`, `to`] from a TWR index series (ascending). The base is the
 * last point on/before `from`; when the series starts after `from` (or `from` is null = since
 * inception) the base is the index origin, 100. Null when no point exists on/before `to`.
 */
export function twr(series: readonly IndexPoint[], from: ISODate | null, to?: ISODate): PeriodReturn | null {
  const endIdx = to ? lastIndexOnOrBefore(series, to) : series.length - 1
  if (endIdx < 0) return null
  const end = series[endIdx]!
  const baseIdx = from ? lastIndexOnOrBefore(series, from) : -1
  const base = baseIdx >= 0 ? series[baseIdx]! : null
  const baseIndex = base ? D(base.twrIndex) : D(100)
  const start = base ? base.date : series[0]!.date
  const ret = baseIndex.lte(0) ? ZERO : D(end.twrIndex).div(baseIndex).minus(1)
  return { from: start, to: end.date, ret, days: Math.max(0, diffDays(start, end.date)) }
}

/* ───────────────────────────── annualisation ───────────────────────────── */

/** (1 + r)^(365 / days) − 1. Null for a period shorter than one day or a total loss beyond −100 %. */
export function annualise(ret: Num, days: number): Decimal | null {
  const r = D(ret)
  if (days < 1 || r.lte(-1)) return null
  return r.plus(1).pow(DAYS_PER_YEAR / days).minus(1)
}

/** Inverse of `annualise`: the total return an annual rate produces over `days`. */
export function deannualise(rate: Num, days: number): Decimal | null {
  const r = D(rate)
  if (days < 0 || r.lte(-1)) return null
  return r.plus(1).pow(days / DAYS_PER_YEAR).minus(1)
}

/* ───────────────────────────── XIRR / MWR ───────────────────────────── */

/** Investor-side cash flow: negative = money put in, positive = money taken out / final value. */
export type CashFlow = { date: ISODate; amount: Num }

type Flow = { t: number; a: number }

function prepare(flows: readonly CashFlow[]): Flow[] {
  if (flows.length === 0) return []
  const sorted = [...flows].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
  const t0 = sorted[0]!.date
  const merged = new Map<number, Decimal>()
  for (const f of sorted) {
    const t = diffDays(t0, f.date) / DAYS_PER_YEAR
    merged.set(t, (merged.get(t) ?? ZERO).plus(D(f.amount)))
  }
  return [...merged.entries()].filter(([, a]) => !a.isZero()).map(([t, a]) => ({ t, a: a.toNumber() }))
}

/** Net present value of the flows at an annual `rate` (t in years from the first flow). */
export function xnpv(rate: number, flows: readonly CashFlow[]): number {
  return npv(rate, prepare(flows))
}

function npv(rate: number, fs: Flow[]): number {
  let s = 0
  for (const f of fs) s += f.a / Math.pow(1 + rate, f.t)
  return s
}

function dnpv(rate: number, fs: Flow[]): number {
  let s = 0
  for (const f of fs) s -= (f.t * f.a) / Math.pow(1 + rate, f.t + 1)
  return s
}

export type XirrOptions = { guess?: number; tolerance?: number; maxIterations?: number }

/**
 * Annual internal rate of return of irregular dated flows (Excel XIRR). Newton–Raphson from
 * `guess`, falling back to bisection on a bracketed root when Newton diverges, leaves the
 * domain (rate ≤ −100 %) or stalls. Null when there is no sign change (all in / all out) or
 * no root can be bracketed.
 */
export function xirr(flows: readonly CashFlow[], opts: XirrOptions = {}): Decimal | null {
  const fs = prepare(flows)
  if (!fs.some((f) => f.a > 0) || !fs.some((f) => f.a < 0)) return null
  const tol = opts.tolerance ?? 1e-9
  const maxIter = opts.maxIterations ?? 100
  const scale = Math.max(...fs.map((f) => Math.abs(f.a)))

  // Newton
  let r = opts.guess ?? 0.1
  for (let i = 0; i < maxIter; i++) {
    const f = npv(r, fs)
    if (Math.abs(f) / scale < tol) return D(r)
    const d = dnpv(r, fs)
    if (!Number.isFinite(d) || d === 0) break
    const next = r - f / d
    if (!Number.isFinite(next) || next <= -1) break
    if (Math.abs(next - r) < tol) return D(next)
    r = next
  }

  return bisect(fs, tol, Math.max(200, maxIter * 4))
}

function bisect(fs: Flow[], tol: number, maxIter: number): Decimal | null {
  let lo = -0.999999
  let hi = 1
  let flo = npv(lo, fs)
  let fhi = npv(hi, fs)
  while (flo * fhi > 0 && hi < 1e6) {
    hi *= 4
    fhi = npv(hi, fs)
  }
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return null
  for (let i = 0; i < maxIter; i++) {
    const mid = (lo + hi) / 2
    const fm = npv(mid, fs)
    if (fm === 0 || (hi - lo) / 2 < tol) return D(mid)
    if (fm * flo < 0) {
      hi = mid
      fhi = fm
    } else {
      lo = mid
      flo = fm
    }
  }
  return D((lo + hi) / 2)
}

/** A daily valuation point with its external flow (+ into the portfolio / − out), THB. */
export type ValuePoint = { date: ISODate; valueThb: Num; netFlowThb: Num }

/**
 * Investor cash flows for an MWR over (`from`, `to`]: the starting value as if bought on the
 * base date, every external flow after it (sign flipped to the investor's side) and the ending
 * value as if sold on the last date. `from` null = since inception (no starting value).
 */
export function mwrCashFlows(series: readonly ValuePoint[], from: ISODate | null, to?: ISODate): CashFlow[] {
  const endIdx = to ? lastIndexOnOrBefore(series, to) : series.length - 1
  if (endIdx < 0) return []
  const baseIdx = from ? lastIndexOnOrBefore(series, from) : -1
  const out: CashFlow[] = []
  if (baseIdx >= 0) {
    const b = series[baseIdx]!
    if (!D(b.valueThb).isZero()) out.push({ date: b.date, amount: D(b.valueThb).neg() })
  }
  for (let i = baseIdx + 1; i <= endIdx; i++) {
    const p = series[i]!
    const f = D(p.netFlowThb)
    if (!f.isZero()) out.push({ date: p.date, amount: f.neg() })
  }
  const end = series[endIdx]!
  if (!D(end.valueThb).isZero()) out.push({ date: end.date, amount: D(end.valueThb) })
  return out
}

export type MoneyWeighted = {
  /** XIRR, annual rate; null when it cannot be computed */
  annual: Decimal | null
  /** the same rate expressed over the period's length */
  period: Decimal | null
  from: ISODate | null
  to: ISODate | null
  days: number
}

/** Money-weighted return (XIRR) over (`from`, `to`] from a value + flow series. */
export function mwr(series: readonly ValuePoint[], from: ISODate | null, to?: ISODate): MoneyWeighted {
  const flows = mwrCashFlows(series, from, to)
  if (flows.length === 0) return { annual: null, period: null, from: null, to: null, days: 0 }
  const start = flows[0]!.date
  const end = flows[flows.length - 1]!.date
  const days = diffDays(start, end)
  const annual = days > 0 ? xirr(flows) : null
  return { annual, period: annual ? deannualise(annual, days) : null, from: start, to: end, days }
}

/* ───────────────────────────── benchmark ───────────────────────────── */

export type PricePoint = { date: ISODate; close: Num }

/**
 * Price return of a benchmark over (`from`, `to`]: close at `to` ÷ close on/before `from` − 1.
 * When the series starts after `from` the first close is the base. Null without data.
 */
export function priceReturn(series: readonly PricePoint[], from: ISODate | null, to?: ISODate): PeriodReturn | null {
  const endIdx = to ? lastIndexOnOrBefore(series, to) : series.length - 1
  if (endIdx < 0) return null
  const baseIdx = Math.max(0, from ? lastIndexOnOrBefore(series, from) : 0)
  if (baseIdx > endIdx) return null
  const base = series[baseIdx]!
  const end = series[endIdx]!
  if (D(base.close).lte(0)) return null
  return {
    from: base.date,
    to: end.date,
    ret: D(end.close).div(D(base.close)).minus(1),
    days: diffDays(base.date, end.date),
  }
}

/** Portfolio return minus benchmark return (percentage points when both are %). */
export function excessReturn(portfolio: Num, benchmark: Num): Decimal {
  return D(portfolio).minus(D(benchmark))
}

/**
 * Forward-fills `series` onto `dates` and rebases it to `base` at the first date that has a
 * value. Dates before the series starts come back null (the chart leaves a gap).
 */
export function rebaseOnto(
  dates: readonly ISODate[],
  series: readonly { date: ISODate; value: Num }[],
  base: Num = 100,
): (Decimal | null)[] {
  let anchor: Decimal | null = null
  return dates.map((d) => {
    const i = lastIndexOnOrBefore(series, d)
    if (i < 0) return null
    const v = D(series[i]!.value)
    if (anchor === null) {
      if (v.lte(0)) return null
      anchor = v
    }
    return v.div(anchor).times(base)
  })
}

/* ───────────────────────────── dividends (RPT-02) ───────────────────────────── */

export type DividendRecord = {
  /** payment date */
  date: ISODate
  /** what to group "by holding" on — e.g. `${portfolioId}:${instrumentId}` */
  holdingKey: string
  grossThb: Num
  /** withholding tax, THB */
  taxThb: Num
}

export type DividendTotals = { gross: Decimal; tax: Decimal; net: Decimal; count: number }

const emptyTotals = (): DividendTotals => ({ gross: ZERO, tax: ZERO, net: ZERO, count: 0 })

function addTo(t: DividendTotals, r: DividendRecord): void {
  const g = D(r.grossThb)
  const x = D(r.taxThb)
  t.gross = t.gross.plus(g)
  t.tax = t.tax.plus(x)
  t.net = t.net.plus(g.minus(x))
  t.count += 1
}

export function totalDividends(records: readonly DividendRecord[]): DividendTotals {
  const t = emptyTotals()
  for (const r of records) addTo(t, r)
  return t
}

/** Twelve buckets ('YYYY-01' … 'YYYY-12') for one calendar year. */
export function dividendsByMonth(records: readonly DividendRecord[], year: number): ({ month: string } & DividendTotals)[] {
  const out = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, '0')}`, ...emptyTotals() }))
  for (const r of records) {
    if (Number(r.date.slice(0, 4)) !== year) continue
    addTo(out[Number(r.date.slice(5, 7)) - 1]!, r)
  }
  return out
}

/** One row per calendar year that has dividends, ascending. */
export function dividendsByYear(records: readonly DividendRecord[]): ({ year: number } & DividendTotals)[] {
  const map = new Map<number, DividendTotals>()
  for (const r of records) {
    const y = Number(r.date.slice(0, 4))
    let t = map.get(y)
    if (!t) map.set(y, (t = emptyTotals()))
    addTo(t, r)
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([year, t]) => ({ year, ...t }))
}

/** Totals per holding (optionally one calendar year only), largest net first. */
export function dividendsByHolding(
  records: readonly DividendRecord[],
  year?: number,
): ({ holdingKey: string } & DividendTotals)[] {
  const map = new Map<string, DividendTotals>()
  for (const r of records) {
    if (year !== undefined && Number(r.date.slice(0, 4)) !== year) continue
    let t = map.get(r.holdingKey)
    if (!t) map.set(r.holdingKey, (t = emptyTotals()))
    addTo(t, r)
  }
  return [...map.entries()]
    .map(([holdingKey, t]) => ({ holdingKey, ...t }))
    .sort((a, b) => b.net.comparedTo(a.net))
}

/** Dividends paid in the 12 months ending on `asOf` (inclusive). */
export function trailingTwelveMonths(records: readonly DividendRecord[], asOf: ISODate): DividendTotals {
  const from = `${Number(asOf.slice(0, 4)) - 1}${asOf.slice(4)}`
  return totalDividends(records.filter((r) => r.date > from && r.date <= asOf))
}

/** Yield on cost, %: dividend income ÷ cost basis × 100. Null when there is no cost. */
export function yieldOnCost(income: Num, cost: Num): Decimal | null {
  const c = D(cost)
  if (c.lte(0)) return null
  return D(income).div(c).times(100)
}
