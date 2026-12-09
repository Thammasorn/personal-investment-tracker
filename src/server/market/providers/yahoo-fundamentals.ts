/**
 * Yahoo Finance "fundamentals timeseries" endpoint (D-05: unofficial, no SLA, personal use only).
 * Unlike `quoteSummary` it needs no crumb. One request returns a handful of statement lines and
 * valuation ratios per fiscal period for a US or `.BK` ticker. Verified 2026-12-09: revenue (as
 * OperatingRevenue), net income, equity, debt, cash flows, dividends paid, ordinary shares
 * outstanding, total / current assets, current liabilities, gross profit, EBIT, long-term debt
 * and — for most but not all companies — quarter-end P/E · P/B · P/S come back (banks have no
 * current / non-current split, gross profit or EBIT); every EPS and market-cap series is empty, so
 * per-share figures and multiples are worked out from the share count (IDEA-02 proposed).
 */
import { addYears, isValidISODate, todayBkk, toDate, type ISODate } from '@/domain/dates'
import { EMPTY_FUNDAMENTALS, type FiscalPoint, type Fundamentals } from '@/domain/fundamentals'
import { fetchJson } from './http'
import { ProviderError, type FundamentalsProvider, type ProviderInstrument } from './types'
import { yahooSymbolFor } from './yahoo'

const TIMESERIES_URL = 'https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries'

/** Series we ask for → where each lands in `Fundamentals`. */
const ANNUAL = {
  annualOperatingRevenue: 'revenue',
  annualNetIncome: 'netIncome',
  annualStockholdersEquity: 'equity',
  annualTotalDebt: 'totalDebt',
  annualFreeCashFlow: 'freeCashFlow',
  annualOperatingCashFlow: 'operatingCashFlow',
  annualCashDividendsPaid: 'dividendsPaid',
  annualOrdinarySharesNumber: 'shares',
  annualTotalAssets: 'totalAssets',
  annualCurrentAssets: 'currentAssets',
  annualCurrentLiabilities: 'currentLiabilities',
  annualGrossProfit: 'grossProfit',
  annualLongTermDebt: 'longTermDebt',
  annualEBIT: 'ebit',
} as const satisfies Record<string, keyof Fundamentals['annual']>

const QUARTERLY = {
  quarterlyOperatingRevenue: 'revenue',
  quarterlyNetIncome: 'netIncome',
  quarterlyOperatingIncome: 'operatingIncome',
  quarterlyStockholdersEquity: 'equity',
  quarterlyOrdinarySharesNumber: 'shares',
  quarterlyPeRatio: 'pe',
  quarterlyPbRatio: 'pb',
  quarterlyPsRatio: 'ps',
} as const satisfies Record<string, keyof Fundamentals['quarterly']>

const TRAILING = 'trailingNetIncome'

export const YAHOO_FUNDAMENTAL_TYPES: readonly string[] = [...Object.keys(ANNUAL), ...Object.keys(QUARTERLY), TRAILING]

/** How far back to ask — Yahoo returns at most four fiscal years / five quarters anyway. */
const YEARS_BACK = 6

export type YahooTimeseriesResponse = {
  timeseries?: {
    result?:
      | ({
          meta?: { symbol?: string[]; type?: string[] }
          timestamp?: number[]
        } & Record<string, unknown>)[]
      | null
    error?: { code?: string; description?: string } | null
  }
}

type RawPoint = { asOfDate?: string; currencyCode?: string; reportedValue?: { raw?: number } } | null

function points(raw: unknown): { points: FiscalPoint[]; currency: string | null } {
  const byDate = new Map<ISODate, number>()
  let currency: string | null = null
  if (Array.isArray(raw)) {
    for (const p of raw as RawPoint[]) {
      const value = p?.reportedValue?.raw
      if (!p || typeof p.asOfDate !== 'string' || !isValidISODate(p.asOfDate) || typeof value !== 'number' || !Number.isFinite(value)) continue
      byDate.set(p.asOfDate, value)
      if (p.currencyCode && p.currencyCode !== 'XXX') currency = p.currencyCode
    }
  }
  return { points: [...byDate].map(([asOf, value]) => ({ asOf, value })).sort((a, b) => (a.asOf < b.asOf ? -1 : 1)), currency }
}

/**
 * Turns a timeseries response into `Fundamentals`: every series ascending by period end, missing
 * series left empty, dividends paid flipped to a positive number (Yahoo reports cash out as negative).
 */
export function parseYahooFundamentals(json: YahooTimeseriesResponse): Fundamentals {
  const error = json.timeseries?.error
  const result = json.timeseries?.result
  if (error || !Array.isArray(result)) {
    throw new ProviderError(error?.description ?? error?.code ?? 'empty timeseries response', { provider: 'yahoo' })
  }
  const out: Fundamentals = structuredClone(EMPTY_FUNDAMENTALS)
  for (const series of result) {
    const type = series.meta?.type?.[0]
    if (!type) continue
    const parsed = points(series[type])
    if (parsed.points.length === 0) continue
    if (type in ANNUAL) {
      const key = ANNUAL[type as keyof typeof ANNUAL]
      out.annual[key] = key === 'dividendsPaid' ? parsed.points.map((p) => ({ asOf: p.asOf, value: Math.abs(p.value) })) : parsed.points
      // statement lines carry the reporting currency; ratios and share counts do not
      if (key !== 'shares') out.currency ??= parsed.currency
    } else if (type in QUARTERLY) {
      const key = QUARTERLY[type as keyof typeof QUARTERLY]
      out.quarterly[key] = parsed.points
      if (key === 'revenue' || key === 'netIncome' || key === 'operatingIncome' || key === 'equity') out.currency ??= parsed.currency
    } else if (type === TRAILING) {
      out.ttmNetIncome = parsed.points.at(-1) ?? null
    }
  }
  return out
}

const unix = (d: ISODate) => Math.floor(toDate(d).getTime() / 1000)

export const yahooFundamentalsProvider: FundamentalsProvider = {
  id: 'yahoo',

  async fundamentals(inst: ProviderInstrument) {
    const symbol = yahooSymbolFor(inst)
    if (!symbol) throw new ProviderError(`no Yahoo symbol for ${inst.symbol} (${inst.market})`, { provider: 'yahoo' })
    const today = todayBkk()
    const url =
      `${TIMESERIES_URL}/${encodeURIComponent(symbol)}?type=${YAHOO_FUNDAMENTAL_TYPES.join(',')}` +
      `&period1=${unix(addYears(today, -YEARS_BACK))}&period2=${unix(today) + 86_400}`
    return parseYahooFundamentals(await fetchJson<YahooTimeseriesResponse>(url, { retries: 1 }))
  },
}
