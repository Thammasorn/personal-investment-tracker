/**
 * Financial Modeling Prep "stable" API (https://financialmodelingprep.com/stable). Needs
 * `FMP_API_KEY`; without one it is not used. What the app asks it for:
 *
 *   history-price-eod/light   daily closes — the BACKUP for indices (^GSPC, ^VIX) behind Yahoo
 *   earnings                  past and scheduled earnings releases of a US company (MKT-05)
 *   dividends                 ex-date, pay date and amount, including declared future ones (MKT-03)
 *
 * The free plan (probed 2026-12-10) covers a fixed list of large US names and the main US
 * indices only; anything else answers HTTP 402. A paid plan covers every US listing — the code
 * is the same. 250 requests a day on the free plan, so callers ask each symbol at most once a day.
 * The free plan also caps `limit` at 5 (a larger one is a 402 like an uncovered symbol).
 * The key travels in the query string: never log a request URL.
 */
import { addDays, isValidISODate, todayBkk, type ISODate } from '@/domain/dates'
import type { DividendDate, EarningsRelease } from '@/domain/company-events'
import { cleanFloat, fetchJson } from './http'
import { ProviderError, type ClosePoint, type MarketDataProvider, type ProviderInstrument } from './types'
import { yahooSymbolFor } from './yahoo'

const BASE = 'https://financialmodelingprep.com/stable'

export function fmpApiKey(): string | null {
  return process.env.FMP_API_KEY?.trim() || null
}

/** HTTP 402 — the key's plan does not cover this symbol / endpoint (not an outage). */
export function isFmpPlanError(err: unknown): boolean {
  return err instanceof ProviderError && err.status === 402
}

/** FMP uses Yahoo's spelling for US listings (BRK-B) and indices (^GSPC). */
export function fmpSymbolFor(inst: ProviderInstrument): string | null {
  return inst.market === 'US' || inst.market === 'INDEX' ? yahooSymbolFor(inst) : null
}

async function get<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = fmpApiKey()
  if (!key) throw new ProviderError('FMP_API_KEY is not set', { provider: 'fmp' })
  try {
    return await fetchJson<T>(`${BASE}/${path}?${new URLSearchParams({ ...params, apikey: key })}`, { timeoutMs: 15_000 })
  } catch (err) {
    if (err instanceof ProviderError) throw new ProviderError(`fmp ${path}: ${err.message}`, { ...err.opts, provider: 'fmp' })
    throw err
  }
}

/* ───────────────────────────── parsing ───────────────────────────── */

export type FmpEodRow = { symbol?: string; date?: string; price?: number; volume?: number }
export type FmpEarningsRow = {
  symbol?: string
  date?: string
  epsActual?: number | null
  epsEstimated?: number | null
  revenueActual?: number | null
  revenueEstimated?: number | null
}
export type FmpDividendRow = { symbol?: string; date?: string; paymentDate?: string; dividend?: number; adjDividend?: number }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const isoOrNull = (v: unknown): ISODate | null => (typeof v === 'string' && isValidISODate(v) ? v : null)

/** Ascending closes; index rows report volume 0, which is "not reported". */
export function parseFmpEod(rows: unknown): ClosePoint[] {
  if (!Array.isArray(rows)) return []
  const byDate = new Map<ISODate, ClosePoint>()
  for (const r of rows as FmpEodRow[]) {
    const date = isoOrNull(r.date)
    const close = num(r.price)
    if (!date || close === null || !(close > 0)) continue
    const volume = num(r.volume)
    byDate.set(date, volume && volume > 0 ? { date, close: cleanFloat(close), volume: Math.round(volume) } : { date, close: cleanFloat(close) })
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}

export function parseFmpEarnings(rows: unknown): EarningsRelease[] {
  if (!Array.isArray(rows)) return []
  return (rows as FmpEarningsRow[]).flatMap((r) => {
    const date = isoOrNull(r.date)
    if (!date) return []
    return [
      {
        date,
        epsActual: num(r.epsActual),
        epsEstimated: num(r.epsEstimated),
        revenueActual: num(r.revenueActual),
        revenueEstimated: num(r.revenueEstimated),
      },
    ]
  })
}

/** `date` is the ex-date; `dividend` is the amount as declared (not split-adjusted). */
export function parseFmpDividends(rows: unknown): DividendDate[] {
  if (!Array.isArray(rows)) return []
  return (rows as FmpDividendRow[]).flatMap((r) => {
    const xdDate = isoOrNull(r.date)
    const amount = num(r.dividend) ?? num(r.adjDividend)
    if (!xdDate || amount === null || !(amount > 0)) return []
    return [{ xdDate, payDate: isoOrNull(r.paymentDate), amount: cleanFloat(amount) }]
  })
}

/* ───────────────────────────── calls ───────────────────────────── */

export async function fmpCloses(symbol: string, from: ISODate, to: ISODate): Promise<ClosePoint[]> {
  return parseFmpEod(await get<unknown>('historical-price-eod/light', { symbol, from, to }))
}

/** At most 5 rows per list on the free plan. */
const MAX_LIMIT = 5

/** Releases around today: the next scheduled one and the last few reported (newest first). */
export async function fmpEarnings(symbol: string, limit = MAX_LIMIT): Promise<EarningsRelease[]> {
  return parseFmpEarnings(await get<unknown>('earnings', { symbol, limit: String(limit) }))
}

export async function fmpDividends(symbol: string, limit = MAX_LIMIT): Promise<DividendDate[]> {
  return parseFmpDividends(await get<unknown>('dividends', { symbol, limit: String(limit) }))
}

const unsupported = (inst: ProviderInstrument) => new ProviderError(`fmp: no symbol for ${inst.market}:${inst.symbol}`, { provider: 'fmp' })

/**
 * Closes only — the backup source behind Yahoo for indices (`withBackup`). Dividends, search
 * and details belong to the primary source.
 */
export const fmpProvider: MarketDataProvider = {
  id: 'fmp',
  async history(inst, from, to) {
    const symbol = fmpSymbolFor(inst)
    if (!symbol) throw unsupported(inst)
    return { closes: await fmpCloses(symbol, from, to), dividends: [] }
  },
  async quote(inst) {
    const symbol = fmpSymbolFor(inst)
    if (!symbol) return null
    const today = todayBkk()
    const closes = await fmpCloses(symbol, addDays(today, -10), today)
    return closes[closes.length - 1] ?? null
  },
  async dividends() {
    return []
  },
  async search() {
    return []
  },
  async details() {
    return null
  },
}
