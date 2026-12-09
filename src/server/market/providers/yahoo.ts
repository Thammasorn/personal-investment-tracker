/**
 * Yahoo Finance chart endpoint (D-05: unofficial, no SLA, personal use only).
 *   US stocks / ETFs  AAPL, VOO          Thai stocks  PTT.BK
 *   indices           ^GSPC, ^SET.BK     USD/THB      THB=X (THB per 1 USD)
 * One request returns daily closes plus dividend events (`events=div`).
 */
import { addDays, toDate, todayBkk, type ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market } from '@/domain/enums'
import type { InstrumentCandidate } from '../index'
import { cleanFloat, fetchJson } from './http'
import {
  ProviderError,
  type ClosePoint,
  type DividendPoint,
  type FxProvider,
  type HistoryResult,
  type MarketDataProvider,
  type ProviderInstrument,
} from './types'

const CHART_HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com']
const SEARCH_URL = 'https://query2.finance.yahoo.com/v1/finance/search'
export const YAHOO_USDTHB = 'THB=X'

/* ───────────────────────────── response shapes (only what we read) ───────────────────────────── */

export type YahooChartResponse = {
  chart?: {
    result?:
      | {
          meta?: {
            currency?: string
            symbol?: string
            instrumentType?: string
            regularMarketTime?: number
            regularMarketPrice?: number
            gmtoffset?: number
            exchangeTimezoneName?: string
            longName?: string
            shortName?: string
          }
          timestamp?: number[]
          events?: { dividends?: Record<string, { amount?: number; date?: number }> }
          indicators?: { quote?: { close?: (number | null)[]; volume?: (number | null)[] }[] }
        }[]
      | null
    error?: { code?: string; description?: string } | null
  }
}

export type YahooSearchResponse = {
  quotes?: {
    symbol?: string
    exchange?: string
    quoteType?: string
    shortname?: string
    longname?: string
    sector?: string
  }[]
}

/* ───────────────────────────── symbols ───────────────────────────── */

/** The Yahoo ticker of an instrument: the stored `providerRef.yahoo`, or derived from market + symbol. */
export function yahooSymbolFor(inst: ProviderInstrument): string | null {
  if (inst.providerRef.yahoo) return inst.providerRef.yahoo
  const s = inst.symbol.trim().toUpperCase()
  switch (inst.market) {
    case 'US':
      return s.replace(/\./g, '-') // BRK.B → BRK-B
    case 'SET':
    case 'MAI':
      return s.endsWith('.BK') ? s : `${s}.BK`
    case 'INDEX':
      return s
    default:
      return null
  }
}

/* ───────────────────────────── chart parsing ───────────────────────────── */

const formatters = new Map<string, Intl.DateTimeFormat | null>()
function formatterFor(tz: string): Intl.DateTimeFormat | null {
  let f = formatters.get(tz)
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    } catch {
      f = null // unknown zone name → fall back to the fixed offset
    }
    formatters.set(tz, f)
  }
  return f
}

/**
 * Calendar date of a bar at the exchange. The zone NAME is used when Yahoo sends one because
 * `gmtoffset` is only today's offset: a July USD/THB bar is stamped 23:00 UTC of the previous
 * day (London midnight in summer time) and would land one day early with the winter offset.
 */
export function exchangeDate(unixSeconds: number, tz: string | undefined, gmtoffsetSeconds = 0): ISODate {
  const f = tz ? formatterFor(tz) : null
  if (f) return f.format(new Date(unixSeconds * 1000))
  return new Date((unixSeconds + gmtoffsetSeconds) * 1000).toISOString().slice(0, 10)
}

export type ParsedChart = HistoryResult & { symbol?: string; instrumentType?: string }

/**
 * Turns a chart response into ascending daily closes + dividend events.
 *  - bars without a close (halted / not traded yet) are skipped;
 *  - when the latest market date has no bar with a close, `meta.regularMarketPrice` is used as
 *    that day's provisional close — it is overwritten by the real close on the next refresh;
 *  - `range` (inclusive dates) trims what the caller did not ask for.
 */
export function parseYahooChart(json: YahooChartResponse, range: { from?: ISODate; to?: ISODate } = {}): ParsedChart {
  const error = json.chart?.error
  const result = json.chart?.result?.[0]
  if (error || !result) {
    throw new ProviderError(error?.description ?? error?.code ?? 'empty chart response', { provider: 'yahoo' })
  }
  const meta = result.meta ?? {}
  const dateOf = (ts: number) => exchangeDate(ts, meta.exchangeTimezoneName, meta.gmtoffset ?? 0)
  const inRange = (d: ISODate) => (!range.from || d >= range.from) && (!range.to || d <= range.to)

  const byDate = new Map<ISODate, number>()
  const stamps = result.timestamp ?? []
  const closes = result.indicators?.quote?.[0]?.close ?? []
  const volumes = result.indicators?.quote?.[0]?.volume ?? []
  const volumeByDate = new Map<ISODate, number>()
  let lastBarDate: ISODate | null = null
  for (let i = 0; i < stamps.length; i++) {
    const ts = stamps[i]
    const close = closes[i]
    if (typeof ts !== 'number') continue
    const date = dateOf(ts)
    if (typeof close === 'number' && Number.isFinite(close) && close > 0) {
      byDate.set(date, cleanFloat(close))
      // indices and FX pairs report 0 — that is "not reported", not "nothing traded"
      const volume = volumes[i]
      if (typeof volume === 'number' && Number.isFinite(volume) && volume > 0) volumeByDate.set(date, Math.round(volume))
      else volumeByDate.delete(date)
      if (!lastBarDate || date > lastBarDate) lastBarDate = date
    }
  }

  const price = meta.regularMarketPrice
  if (typeof price === 'number' && price > 0 && typeof meta.regularMarketTime === 'number') {
    const marketDate = dateOf(meta.regularMarketTime)
    if (!lastBarDate || marketDate > lastBarDate) byDate.set(marketDate, cleanFloat(price))
  }

  const dividends: DividendPoint[] = []
  for (const ev of Object.values(result.events?.dividends ?? {})) {
    if (typeof ev.date !== 'number' || typeof ev.amount !== 'number' || !(ev.amount > 0)) continue
    const xdDate = dateOf(ev.date)
    if (inRange(xdDate)) dividends.push({ xdDate, payDate: null, amount: cleanFloat(ev.amount) })
  }
  dividends.sort((a, b) => (a.xdDate < b.xdDate ? -1 : 1))

  const points: ClosePoint[] = [...byDate]
    .filter(([date]) => inRange(date))
    .map(([date, close]) => {
      const volume = volumeByDate.get(date)
      return volume === undefined ? { date, close } : { date, close, volume }
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1))

  return {
    closes: points,
    dividends,
    info: { name: meta.longName ?? meta.shortName, currency: meta.currency },
    symbol: meta.symbol,
    instrumentType: meta.instrumentType,
  }
}

/* ───────────────────────────── search parsing ───────────────────────────── */

/** NASDAQ (NMS/NGM/NCM), NYSE (NYQ), NYSE American (ASE), NYSE Arca (PCX), Cboe BZX (BTS). */
const US_EXCHANGES = new Set(['NMS', 'NGM', 'NCM', 'NYQ', 'ASE', 'PCX', 'BTS'])
/** S&P, Dow Jones, Nasdaq, Cboe, Russell / NYSE index feeds. */
const US_INDEX_EXCHANGES = new Set(['SNP', 'DJI', 'NIM', 'CXI', 'WCB', 'NYS'])
const KEEP_TYPES = new Set(['EQUITY', 'ETF', 'INDEX'])

/** Keeps equities / ETFs / indices listed in the US or on the Thai exchange (`.BK`). */
export function parseYahooSearch(json: YahooSearchResponse, opts: { market?: Market; limit?: number } = {}): InstrumentCandidate[] {
  const out: InstrumentCandidate[] = []
  const seen = new Set<string>()
  for (const q of json.quotes ?? []) {
    const ySymbol = q.symbol?.trim()
    const type = q.quoteType?.toUpperCase()
    if (!ySymbol || !type || !KEEP_TYPES.has(type)) continue
    const thai = ySymbol.toUpperCase().endsWith('.BK')
    const exchange = q.exchange ?? ''
    let market: Market
    let symbol = ySymbol
    let currency: Currency
    let assetClass: AssetClass
    if (type === 'INDEX') {
      if (!thai && !US_INDEX_EXCHANGES.has(exchange)) continue
      market = 'INDEX'
      currency = thai ? 'THB' : 'USD'
      assetClass = 'OTHER'
    } else if (thai) {
      market = 'SET' // Yahoo does not tell SET from mai
      symbol = ySymbol.slice(0, -3)
      currency = 'THB'
      assetClass = type === 'ETF' ? 'ETF' : 'EQUITY'
    } else {
      if (!US_EXCHANGES.has(exchange) || ySymbol.includes('.')) continue
      market = 'US'
      currency = 'USD'
      assetClass = type === 'ETF' ? 'ETF' : 'EQUITY'
    }
    if (opts.market && opts.market !== market && !(opts.market === 'MAI' && market === 'SET')) continue
    const key = `${market}:${symbol}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      symbol,
      market,
      name: q.longname?.trim() || q.shortname?.trim() || symbol,
      currency,
      assetClass,
      sector: type === 'ETF' ? 'ETF' : (q.sector ?? null),
      providerRef: { yahoo: ySymbol },
      source: 'yahoo',
    })
    if (opts.limit && out.length >= opts.limit) break
  }
  return out
}

/* ───────────────────────────── provider ───────────────────────────── */

const DAY = 86_400
const unix = (d: ISODate) => Math.floor(toDate(d).getTime() / 1000)

async function fetchChart(ySymbol: string, from: ISODate, to: ISODate): Promise<ParsedChart> {
  // pad the window: bars are stamped in exchange time, the range is in calendar dates
  const query = `period1=${unix(from) - DAY}&period2=${unix(to) + 2 * DAY}&interval=1d&events=div`
  let lastError: unknown
  for (const host of CHART_HOSTS) {
    try {
      const json = await fetchJson<YahooChartResponse>(`${host}/v8/finance/chart/${encodeURIComponent(ySymbol)}?${query}`, {
        retries: 1,
      })
      return parseYahooChart(json, { from, to })
    } catch (err) {
      lastError = err
      // an unknown symbol is unknown on every host
      if (err instanceof ProviderError && err.status === 404) break
    }
  }
  throw lastError
}

const searchCache = new Map<string, { at: number; results: InstrumentCandidate[] }>()
const SEARCH_TTL_MS = 5 * 60_000

function requireSymbol(inst: ProviderInstrument): string {
  const s = yahooSymbolFor(inst)
  if (!s) throw new ProviderError(`no Yahoo symbol for ${inst.symbol} (${inst.market})`, { provider: 'yahoo' })
  return s
}

export const yahooProvider: MarketDataProvider & FxProvider = {
  id: 'yahoo',

  async history(inst, from, to) {
    const { closes, dividends, info } = await fetchChart(requireSymbol(inst), from, to)
    return { closes, dividends, info }
  },

  async quote(inst) {
    const today = todayBkk()
    const { closes } = await fetchChart(requireSymbol(inst), addDays(today, -7), today)
    return closes.at(-1) ?? null
  },

  async dividends(inst, from, to) {
    return (await fetchChart(requireSymbol(inst), from, to)).dividends
  },

  async search(query, opts = {}) {
    const q = query.trim()
    if (!q || opts.market === 'TH_FUND' || opts.market === 'CASH') return []
    const key = `${opts.market ?? '*'}:${q.toLowerCase()}`
    const hit = searchCache.get(key)
    if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.results
    const json = await fetchJson<YahooSearchResponse>(
      `${SEARCH_URL}?q=${encodeURIComponent(q)}&quotesCount=15&newsCount=0&listsCount=0`,
      { timeoutMs: 6_000, retries: 1 },
    )
    const results = parseYahooSearch(json, opts)
    if (searchCache.size > 200) searchCache.clear()
    searchCache.set(key, { at: Date.now(), results })
    return results
  },

  /** The chart endpoint carries no company facts beyond the name, which `history` already returns. */
  async details() {
    return null
  },

  async usdThb(from, to) {
    return (await fetchChart(YAHOO_USDTHB, from, to)).closes
  },
}
