/**
 * Company fundamentals as facts (IDEA-02 proposed): a few statement lines and valuation ratios per
 * fiscal period, and the ratios the strategy lenses read from them. Pure — no IO.
 *
 * Conventions
 *  - every series is ascending by `asOf`, the END of the fiscal period (never a calendar year —
 *    fiscal years end in any month).
 *  - statement values are in the company's REPORTING currency, which may differ from the trading
 *    currency, so nothing here mixes them with a price: every result is a ratio of two statement
 *    lines, or a ratio the provider already computed (P/E, P/B, P/S).
 *  - a figure that cannot be trusted is `null`, never a made-up number: growth from a zero or
 *    negative base, anything divided by negative equity, a missing line.
 *  - ratios are indicators, not money — plain numbers rounded to 2 dp (like `performance.ts`).
 */
import { diffDays, type ISODate } from './dates'

export type FiscalPoint = { asOf: ISODate; value: number }

export type Fundamentals = {
  /** reporting currency of the statement lines */
  currency: string | null
  annual: {
    revenue: FiscalPoint[]
    netIncome: FiscalPoint[]
    equity: FiscalPoint[]
    totalDebt: FiscalPoint[]
    freeCashFlow: FiscalPoint[]
    operatingCashFlow: FiscalPoint[]
    /** cash dividends paid in the year, as a positive number */
    dividendsPaid: FiscalPoint[]
    /** ordinary shares outstanding at year end */
    shares: FiscalPoint[]
    totalAssets: FiscalPoint[]
    /** empty for banks and insurers — their balance sheets are not split into current / non-current */
    currentAssets: FiscalPoint[]
    currentLiabilities: FiscalPoint[]
    /** revenue less cost of goods sold; empty for banks and insurers */
    grossProfit: FiscalPoint[]
    longTermDebt: FiscalPoint[]
    /** earnings before interest and tax; empty for banks and insurers */
    ebit: FiscalPoint[]
  }
  quarterly: {
    revenue: FiscalPoint[]
    netIncome: FiscalPoint[]
    operatingIncome: FiscalPoint[]
    equity: FiscalPoint[]
    /** ordinary shares outstanding at quarter end */
    shares: FiscalPoint[]
    /** valuation ratios as of each quarter end */
    pe: FiscalPoint[]
    pb: FiscalPoint[]
    ps: FiscalPoint[]
  }
  /** net income of the trailing twelve months */
  ttmNetIncome: FiscalPoint | null
}

export const EMPTY_FUNDAMENTALS: Fundamentals = {
  currency: null,
  annual: {
    revenue: [],
    netIncome: [],
    equity: [],
    totalDebt: [],
    freeCashFlow: [],
    operatingCashFlow: [],
    dividendsPaid: [],
    shares: [],
    totalAssets: [],
    currentAssets: [],
    currentLiabilities: [],
    grossProfit: [],
    longTermDebt: [],
    ebit: [],
  },
  quarterly: { revenue: [], netIncome: [], operatingIncome: [], equity: [], shares: [], pe: [], pb: [], ps: [] },
  ttmNetIncome: null,
}

/** Stored rows written before a series was added lack its key — fill every series so readers never see `undefined`. */
export function normaliseFundamentals(raw: unknown): Fundamentals {
  const r = (raw ?? {}) as { currency?: unknown; annual?: Record<string, unknown>; quarterly?: Record<string, unknown>; ttmNetIncome?: unknown }
  const series = (v: unknown): FiscalPoint[] => (Array.isArray(v) ? (v as FiscalPoint[]) : [])
  const fill = <K extends string>(empty: Record<K, FiscalPoint[]>, from: Record<string, unknown> | undefined) =>
    Object.fromEntries((Object.keys(empty) as K[]).map((k) => [k, series(from?.[k])])) as Record<K, FiscalPoint[]>
  const ttm = r.ttmNetIncome as FiscalPoint | null | undefined
  return {
    currency: typeof r.currency === 'string' ? r.currency : null,
    annual: fill(EMPTY_FUNDAMENTALS.annual, r.annual),
    quarterly: fill(EMPTY_FUNDAMENTALS.quarterly, r.quarterly),
    ttmNetIncome: ttm && typeof ttm.asOf === 'string' && typeof ttm.value === 'number' ? ttm : null,
  }
}

/** True when a stored row carries every series of today's shape — false for rows written before a series was added. */
export function hasCurrentShape(raw: unknown): boolean {
  const r = (raw ?? {}) as { annual?: Record<string, unknown>; quarterly?: Record<string, unknown> }
  return (
    Object.keys(EMPTY_FUNDAMENTALS.annual).every((k) => Array.isArray(r.annual?.[k])) &&
    Object.keys(EMPTY_FUNDAMENTALS.quarterly).every((k) => Array.isArray(r.quarterly?.[k]))
  )
}

/** A year-ago comparison point may sit this far from exactly 365 days back (52/53-week years). */
export const YEAR_TOLERANCE_DAYS = 20
/** Annual statements older than this are too old to judge a company by (≈ 18 months). */
export const FUNDAMENTALS_STALE_DAYS = 550

const r2 = (v: number): number => Math.round(v * 100) / 100
const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

export const latest = (series: readonly FiscalPoint[]): FiscalPoint | null => series.at(-1) ?? null

/** Value of `series` for the same period end as `at`, or null. */
export function valueAt(series: readonly FiscalPoint[], at: FiscalPoint | null): number | null {
  if (!at) return null
  return series.find((p) => p.asOf === at.asOf)?.value ?? null
}

/** The point one fiscal year before `of` — found by date, so gaps and odd year ends are safe. */
export function yearBefore(series: readonly FiscalPoint[], of: FiscalPoint | null): FiscalPoint | null {
  if (!of) return null
  let best: FiscalPoint | null = null
  let bestGap = Infinity
  for (const p of series) {
    const gap = Math.abs(diffDays(p.asOf, of.asOf) - 365)
    if (p.asOf < of.asOf && gap <= YEAR_TOLERANCE_DAYS && gap < bestGap) {
      best = p
      bestGap = gap
    }
  }
  return best
}

/** Growth in %, or null when the base is zero / negative (a % from a loss means nothing). */
export function growthPct(now: number | null | undefined, base: number | null | undefined): number | null {
  if (!finite(now) || !finite(base) || base <= 0) return null
  return r2((now / base - 1) * 100)
}

/** Latest period against the same period one year earlier, %. Works for annual and quarterly series. */
export function yoyPct(series: readonly FiscalPoint[]): number | null {
  const last = latest(series)
  return growthPct(last?.value, yearBefore(series, last)?.value)
}

/** Compound yearly growth from the oldest to the latest point, % — needs ≥ `minYears` between them. */
export function cagrPct(series: readonly FiscalPoint[], minYears = 2): { pct: number; years: number } | null {
  const first = series[0]
  const last = latest(series)
  if (!first || !last || first.value <= 0 || last.value <= 0) return null
  const years = Math.round(diffDays(first.asOf, last.asOf) / 365)
  if (years < minYears) return null
  return { pct: r2((Math.pow(last.value / first.value, 1 / years) - 1) * 100), years }
}

/** Net income ÷ average shareholders' equity of the latest fiscal year, %. Null on negative equity. */
export function roePct(f: Fundamentals): number | null {
  const ni = latest(f.annual.netIncome)
  const eq = valueAt(f.annual.equity, ni)
  if (!ni || !finite(eq) || eq <= 0) return null
  const prev = yearBefore(f.annual.equity, { asOf: ni.asOf, value: eq })?.value
  const base = finite(prev) && prev > 0 ? (eq + prev) / 2 : eq
  return r2((ni.value / base) * 100)
}

/** Total debt ÷ equity (×). Null on negative equity; a company with no debt line counts as unknown. */
export function debtToEquity(f: Fundamentals): number | null {
  const debt = latest(f.annual.totalDebt)
  const eq = valueAt(f.annual.equity, debt)
  if (!debt || !finite(eq) || eq <= 0) return null
  return r2(debt.value / eq)
}

/** Net margin of a fiscal year, % (`back` = 0 latest, 1 the year before). */
export function netMarginPct(f: Fundamentals, back = 0): number | null {
  let ni = latest(f.annual.netIncome)
  for (let i = 0; i < back; i++) ni = yearBefore(f.annual.netIncome, ni)
  const rev = valueAt(f.annual.revenue, ni)
  if (!ni || !finite(rev) || rev <= 0) return null
  return r2((ni.value / rev) * 100)
}

/** Cash dividends paid ÷ net income of the latest fiscal year, %. Null when the year was a loss. */
export function payoutPct(f: Fundamentals): number | null {
  const div = latest(f.annual.dividendsPaid)
  const ni = valueAt(f.annual.netIncome, div)
  if (!div || !finite(ni) || ni <= 0) return null
  return r2((div.value / ni) * 100)
}

/** Free cash flow ÷ cash dividends paid (×) — how many times the dividend is covered by cash. */
export function fcfCover(f: Fundamentals): number | null {
  const div = latest(f.annual.dividendsPaid)
  const fcf = valueAt(f.annual.freeCashFlow, div)
  if (!div || div.value <= 0 || !finite(fcf)) return null
  return r2(fcf / div.value)
}

/**
 * Free-cash-flow yield, % = (FCF ÷ revenue) ÷ P/S. Both factors are unit-less, so a company that
 * reports in another currency than it trades in still gets a correct figure.
 */
export function fcfYieldPct(f: Fundamentals, ps: number | null): number | null {
  const fcf = latest(f.annual.freeCashFlow)
  const rev = valueAt(f.annual.revenue, fcf)
  if (!fcf || !finite(rev) || rev <= 0 || !finite(ps) || ps <= 0) return null
  return r2((fcf.value / rev / ps) * 100)
}

/* ───────────────────────────── quality & financial strength ───────────────────────────── */

const at = (series: readonly FiscalPoint[], asOf: ISODate | null): number | null => (asOf ? (series.find((p) => p.asOf === asOf)?.value ?? null) : null)
/** Period end one fiscal year before `asOf`, as `series` has it. */
const endBefore = (series: readonly FiscalPoint[], asOf: ISODate | null): ISODate | null => (asOf ? (yearBefore(series, { asOf, value: 0 })?.asOf ?? null) : null)
const ratio = (a: number | null, b: number | null): number | null => (finite(a) && finite(b) && b > 0 ? a / b : null)
const diff = (a: number | null, b: number | null, scale = 1): number | null => (finite(a) && finite(b) ? r2((a - b) * scale) : null)

/** Gross profit ÷ total assets of the latest fiscal year, % — Novy-Marx's "gross profitability". */
export function grossProfitabilityPct(f: Fundamentals): number | null {
  const gp = latest(f.annual.grossProfit)
  const v = ratio(gp?.value ?? null, at(f.annual.totalAssets, gp?.asOf ?? null))
  return v === null ? null : r2(v * 100)
}

/** EBIT ÷ capital employed (total assets − current liabilities) of the latest fiscal year, %. */
export function rocePct(f: Fundamentals): number | null {
  const ebit = latest(f.annual.ebit)
  const assets = at(f.annual.totalAssets, ebit?.asOf ?? null)
  const current = at(f.annual.currentLiabilities, ebit?.asOf ?? null)
  if (!ebit || !finite(assets) || !finite(current) || assets - current <= 0) return null
  return r2((ebit.value / (assets - current)) * 100)
}

/** Operating cash flow ÷ net income of the latest fiscal year (×) — below 1 means profit that did not arrive as cash. */
export function cashConversion(f: Fundamentals): number | null {
  const ni = latest(f.annual.netIncome)
  const cfo = at(f.annual.operatingCashFlow, ni?.asOf ?? null)
  if (!ni || ni.value <= 0 || !finite(cfo)) return null
  return r2(cfo / ni.value)
}

/** Change in the year-end share count against the year before, % — above 0 the owners were diluted. */
export function shareChangePct(f: Fundamentals): number | null {
  const now = latest(f.annual.shares)
  return growthPct(now?.value, yearBefore(f.annual.shares, now)?.value)
}

/** How many of the reported fiscal years ended with a profit. */
export function profitableYears(f: Fundamentals): { years: number; profitable: number } | null {
  const n = f.annual.netIncome.length
  return n ? { years: n, profitable: f.annual.netIncome.filter((p) => p.value > 0).length } : null
}

/**
 * The worst year-on-year change of `series` across the reported fiscal years, % — a plain reading
 * of earnings stability. Years that start from a loss are skipped (a % from a loss means nothing).
 */
export function worstYearlyChangePct(series: readonly FiscalPoint[]): number | null {
  let worst: number | null = null
  for (const p of series) {
    const change = growthPct(p.value, yearBefore(series, p)?.value)
    if (change !== null && (worst === null || change < worst)) worst = change
  }
  return worst
}

/**
 * Lynch's dividend-adjusted PEG: P/E ÷ (yearly earnings growth % + dividend yield %). About 1 is a
 * fair price, lower is cheaper. Null without a P/E or when growth plus yield is not positive.
 */
export function pegRatio(pe: number | null, growthPctPerYear: number | null, yieldPct = 0): number | null {
  if (!finite(pe) || pe <= 0 || !finite(growthPctPerYear)) return null
  const base = growthPctPerYear + (finite(yieldPct) && yieldPct > 0 ? yieldPct : 0)
  return base > 0 ? r2(pe / base) : null
}

/**
 * The nine signals of Piotroski's F-Score (2000) as measured figures — the lens turns each into
 * pass / fail. Ratios follow the paper: return on assets and cash flow are scaled by total assets
 * at the START of the year, leverage by average assets. Share issuance is read off the share
 * count. Anything a missing line would distort is null.
 */
export type FScoreFacts = {
  asOf: ISODate
  /** net income ÷ opening assets, % */
  roa: number | null
  /** operating cash flow ÷ opening assets, % */
  cfo: number | null
  /** change in ROA, percentage points */
  dRoa: number | null
  /** cash-flow return minus ROA, percentage points (above 0 = earnings backed by cash) */
  accrual: number | null
  /** change in long-term debt ÷ average assets, percentage points (below 0 = less leverage) */
  dLeverage: number | null
  /** change in the current ratio (×) */
  dLiquidity: number | null
  /** change in the share count, % */
  dShares: number | null
  /** change in gross margin, percentage points */
  dMargin: number | null
  /** change in revenue ÷ opening assets (×) */
  dTurnover: number | null
}

export function fScoreFacts(f: Fundamentals): FScoreFacts | null {
  const a = f.annual
  const e0 = latest(a.netIncome)?.asOf ?? null
  if (!e0) return null
  const e1 = endBefore(a.totalAssets, e0) ?? endBefore(a.netIncome, e0)
  const e2 = endBefore(a.totalAssets, e1)
  const pct = (v: number | null) => (v === null ? null : r2(v * 100))
  const avg = (x: number | null, y: number | null) => (finite(x) && finite(y) ? (x + y) / 2 : null)

  const roa0 = ratio(at(a.netIncome, e0), at(a.totalAssets, e1))
  const roa1 = ratio(at(a.netIncome, e1), at(a.totalAssets, e2))
  const cfo0 = ratio(at(a.operatingCashFlow, e0), at(a.totalAssets, e1))
  const lev0 = ratio(at(a.longTermDebt, e0), avg(at(a.totalAssets, e0), at(a.totalAssets, e1)))
  const lev1 = ratio(at(a.longTermDebt, e1), avg(at(a.totalAssets, e1), at(a.totalAssets, e2)))
  const cur0 = ratio(at(a.currentAssets, e0), at(a.currentLiabilities, e0))
  const cur1 = ratio(at(a.currentAssets, e1), at(a.currentLiabilities, e1))
  const gm0 = ratio(at(a.grossProfit, e0), at(a.revenue, e0))
  const gm1 = ratio(at(a.grossProfit, e1), at(a.revenue, e1))
  const turn0 = ratio(at(a.revenue, e0), at(a.totalAssets, e1))
  const turn1 = ratio(at(a.revenue, e1), at(a.totalAssets, e2))
  return {
    asOf: e0,
    roa: pct(roa0),
    cfo: pct(cfo0),
    dRoa: diff(roa0, roa1, 100),
    accrual: diff(cfo0, roa0, 100),
    dLeverage: diff(lev0, lev1, 100),
    dLiquidity: diff(cur0, cur1),
    dShares: growthPct(at(a.shares, e0), at(a.shares, e1)),
    dMargin: diff(gm0, gm1, 100),
    dTurnover: diff(turn0, turn1),
  }
}

/** Four quarters make a year only when they are consecutive: first to last quarter end spans about nine months. */
const TTM_SPAN_DAYS = { min: 250, max: 300 }

/** Sum of the last four consecutive quarters (trailing twelve months), dated at the latest quarter end. */
export function ttmSum(quarterly: readonly FiscalPoint[]): FiscalPoint | null {
  const four = quarterly.slice(-4)
  const first = four[0]
  const last = four.at(-1)
  if (four.length < 4 || !first || !last) return null
  const span = diffDays(first.asOf, last.asOf)
  if (span < TTM_SPAN_DAYS.min || span > TTM_SPAN_DAYS.max) return null
  return { asOf: last.asOf, value: four.reduce((a, p) => a + p.value, 0) }
}

/** `values` divided by the share count of the same period end — periods without a share count are dropped. */
export function perShare(values: readonly FiscalPoint[], shares: readonly FiscalPoint[]): FiscalPoint[] {
  const count = new Map(shares.filter((s) => s.value > 0).map((s) => [s.asOf, s.value]))
  return values.flatMap((v) => {
    const n = count.get(v.asOf)
    return n ? [{ asOf: v.asOf, value: v.value / n }] : []
  })
}

export type Multiples = {
  /** price ÷ trailing-12-month earnings per share; null when the company lost money */
  pe: number | null
  /** price ÷ book value per share; null on negative equity */
  pb: number | null
  /** price ÷ trailing-12-month sales per share */
  ps: number | null
  /** period end of the statements used */
  asOf: ISODate
}

/**
 * Valuation multiples at a given price, worked out from the share count and the statements — so
 * they are current to the day, not to the quarter end. Only when the company reports in the
 * currency it trades in (a Taiwanese ADR priced in USD reports in TWD: no mixing); null otherwise,
 * or when no share count was reported.
 */
export function multiplesAt(f: Fundamentals, price: number | null, tradingCurrency: string): Multiples | null {
  const shares = latest(f.quarterly.shares) ?? latest(f.annual.shares)
  if (!finite(price) || price <= 0 || !shares || shares.value <= 0 || !f.currency || f.currency !== tradingCurrency) return null
  const cap = price * shares.value
  const earnings = ttmSum(f.quarterly.netIncome) ?? f.ttmNetIncome ?? latest(f.annual.netIncome)
  const equity = latest(f.quarterly.equity) ?? latest(f.annual.equity)
  const sales = ttmSum(f.quarterly.revenue) ?? latest(f.annual.revenue)
  return {
    pe: earnings && earnings.value > 0 ? r2(cap / earnings.value) : null,
    pb: equity && equity.value > 0 ? r2(cap / equity.value) : null,
    ps: sales && sales.value > 0 ? r2(cap / sales.value) : null,
    asOf: shares.asOf,
  }
}

/** Latest annual period end across the statement lines, or null when nothing was reported. */
export function annualAsOf(f: Fundamentals): ISODate | null {
  const dates = Object.values(f.annual)
    .map((s) => latest(s)?.asOf)
    .filter((d): d is ISODate => !!d)
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null
}

/** Latest quarter end across the quarterly series, or null. */
export function quarterAsOf(f: Fundamentals): ISODate | null {
  const dates = Object.values(f.quarterly)
    .map((s) => latest(s)?.asOf)
    .filter((d): d is ISODate => !!d)
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null
}

export const hasFundamentals = (f: Fundamentals | null | undefined): f is Fundamentals =>
  !!f && (annualAsOf(f) !== null || quarterAsOf(f) !== null)

/** True when the newest statement is too old to describe the company today. */
export function isStale(f: Fundamentals, today: ISODate, maxAgeDays = FUNDAMENTALS_STALE_DAYS): boolean {
  const newest = [annualAsOf(f), quarterAsOf(f)].filter((d): d is ISODate => !!d).sort().at(-1)
  return !newest || diffDays(newest, today) > maxAgeDays
}
