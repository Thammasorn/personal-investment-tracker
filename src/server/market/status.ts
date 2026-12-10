/**
 * Read models for Settings → System (MKT-07): how fresh is every tracked price, where did it
 * come from, and which sources are in use. Nothing here calls a provider.
 */
import { and, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { fxRates, instruments, portfolios, priceHistory } from '@/db/schema'
import { diffDays, todayBkk, type ISODate } from '@/domain/dates'
import type { Currency, Market } from '@/domain/enums'
import { USDTHB } from '@/server/core/prices'
import { trackedInstrumentIds } from './index'
import { fmpEnabled, isMarketPriced, marketDataMode, providerFor, secEnabled, type MarketDataMode } from './providers'
import { fundCatalogueStatus } from './providers/finnomena'
import { fredApiKey } from './providers/fred'

/** Same threshold as the valuation engine: older than this many days = "ราคาค้าง". */
export const STALE_AFTER_DAYS = 5

export type PriceFreshness = {
  instrumentId: string
  symbol: string
  name: string
  market: Market
  currency: Currency
  /** false → priced by hand (manual instrument, cash, deposit) and never fetched */
  marketPriced: boolean
  /** which provider refreshes it: 'yahoo' | 'finnomena' (+ SEC backup) | 'mock' | null (manual) */
  provider: string | null
  lastDate: ISODate | null
  lastClose: number | null
  /** source of the last stored close: provider id, 'manual', 'synthetic' (demo seed) … */
  source: string | null
  ageDays: number | null
  /** market-priced and (no price at all or older than STALE_AFTER_DAYS) */
  stale: boolean
}

/** Instruments already stored for the portfolios' benchmark symbols (never creates any). */
async function benchmarkInstrumentIds(): Promise<string[]> {
  const symbols = (
    await db.selectDistinct({ s: portfolios.benchmarkSymbol }).from(portfolios).where(isNotNull(portfolios.benchmarkSymbol))
  )
    .map((r) => r.s?.trim().toLowerCase() ?? '')
    .filter(Boolean)
  if (symbols.length === 0) return []
  const rows = await db
    .select({ id: instruments.id })
    .from(instruments)
    .where(
      or(
        inArray(sql`lower(${instruments.symbol})`, symbols),
        inArray(sql`lower(${instruments.providerRef}->>'yahoo')`, symbols),
      ),
    )
  return rows.map((r) => r.id)
}

/**
 * One row per tracked instrument (held, watch-listed, thesis, fund peer, benchmark) with its
 * last stored close. Stale rows first, then by symbol.
 */
export async function getPriceFreshness(today: ISODate = todayBkk()): Promise<PriceFreshness[]> {
  const ids = [...new Set([...(await trackedInstrumentIds()), ...(await benchmarkInstrumentIds())])]
  if (ids.length === 0) return []
  const [rows, latest] = await Promise.all([
    db.select().from(instruments).where(inArray(instruments.id, ids)),
    db
      .selectDistinctOn([priceHistory.instrumentId], {
        instrumentId: priceHistory.instrumentId,
        date: priceHistory.date,
        close: priceHistory.close,
        source: priceHistory.source,
      })
      .from(priceHistory)
      .where(inArray(priceHistory.instrumentId, ids))
      .orderBy(priceHistory.instrumentId, desc(priceHistory.date)),
  ])
  const last = new Map(latest.map((l) => [l.instrumentId, l]))
  const out = rows.map((r): PriceFreshness => {
    const l = last.get(r.id)
    const marketPriced = isMarketPriced(r)
    const ageDays = l ? Math.max(0, diffDays(l.date, today)) : null
    return {
      instrumentId: r.id,
      symbol: r.symbol,
      name: r.name,
      market: r.market,
      currency: r.currency,
      marketPriced,
      provider: providerFor(r)?.id ?? null,
      lastDate: l?.date ?? null,
      lastClose: l ? Number(l.close) : null,
      source: l?.source ?? null,
      ageDays,
      stale: marketPriced && (ageDays === null || ageDays > STALE_AFTER_DAYS),
    }
  })
  return out.sort((a, b) => Number(b.stale) - Number(a.stale) || a.symbol.localeCompare(b.symbol))
}

export type FxStatus = {
  pair: string
  rate: number | null
  date: ISODate | null
  source: string | null
  ageDays: number | null
  stale: boolean
}

export async function getFxStatus(today: ISODate = todayBkk()): Promise<FxStatus> {
  const [row] = await db
    .select()
    .from(fxRates)
    .where(and(eq(fxRates.pair, USDTHB)))
    .orderBy(desc(fxRates.date))
    .limit(1)
  const ageDays = row ? Math.max(0, diffDays(row.date, today)) : null
  return {
    pair: USDTHB,
    rate: row ? Number(row.rate) : null,
    date: row?.date ?? null,
    source: row?.source ?? null,
    ageDays,
    stale: ageDays === null || ageDays > STALE_AFTER_DAYS,
  }
}

export type DataSourceStatus = {
  mode: MarketDataMode
  /** Finnomena fund list held in memory (search / peers); null until first used */
  fundList: { loadedAt: Date | null; funds: number; error: string | null }
  /** SEC Open Data: official fund facts + backup NAVs, on when SEC_API_KEY is set (live mode) */
  sec: { enabled: boolean }
  /** FMP: earnings / pay dates + backup index closes, on when FMP_API_KEY is set (live mode) */
  fmp: { enabled: boolean }
  /** FRED: with FRED_API_KEY the official API, otherwise the public CSV download */
  fred: { keyed: boolean }
}

export function getDataSourceStatus(): DataSourceStatus {
  return {
    mode: marketDataMode(),
    fundList: fundCatalogueStatus(),
    sec: { enabled: secEnabled() },
    fmp: { enabled: fmpEnabled() },
    fred: { keyed: fredApiKey() !== null },
  }
}

/**
 * What FMP answered for the tracked US stocks / ETFs: how many it covers and which ones the
 * key's plan does not (MKT-05) — so the owner can see what a paid plan would add.
 */
export async function getFmpCoverage(): Promise<{ covered: number; notCovered: string[] }> {
  const rows = await db
    .select({ symbol: instruments.symbol, fmp: sql<{ unsupported?: boolean } | null>`${instruments.meta}->'fmp'` })
    .from(instruments)
    .where(and(eq(instruments.market, 'US'), sql`${instruments.meta} ? 'fmp'`))
    .orderBy(instruments.symbol)
  return { covered: rows.filter((r) => !r.fmp?.unsupported).length, notCovered: rows.filter((r) => r.fmp?.unsupported).map((r) => r.symbol) }
}
