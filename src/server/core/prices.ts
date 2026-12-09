/**
 * Read side of market data (price_history / fx_rates). Writing is the MKT module's job
 * (`@/server/market`). Everything returns Decimals; nothing here calls the network.
 */
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { db } from '@/db'
import { fxRates, priceHistory } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import type { Currency } from '@/domain/enums'
import { D, Decimal, ONE } from '@/domain/money'

export const USDTHB = 'USDTHB'
/** Used only when no FX row exists at all, so a fresh install still renders. */
export const FALLBACK_USDTHB = new Decimal(35)

export type LatestPrice = {
  instrumentId: string
  close: Decimal
  date: ISODate
  prevClose: Decimal | null
  prevDate: ISODate | null
}

/** Latest and previous close per instrument (MKT-07: carries the date of the data). */
export async function getLatestPrices(
  instrumentIds: string[],
  asOf?: ISODate,
): Promise<Map<string, LatestPrice>> {
  const out = new Map<string, LatestPrice>()
  if (instrumentIds.length === 0) return out
  const ranked = db
    .select({
      instrumentId: priceHistory.instrumentId,
      date: priceHistory.date,
      close: priceHistory.close,
      rn: sql<number>`row_number() over (partition by ${priceHistory.instrumentId} order by ${priceHistory.date} desc)`.as(
        'rn',
      ),
    })
    .from(priceHistory)
    .where(
      and(inArray(priceHistory.instrumentId, instrumentIds), asOf ? lte(priceHistory.date, asOf) : undefined),
    )
    .as('ranked')
  const rows = await db.select().from(ranked).where(lte(ranked.rn, 2)).orderBy(ranked.instrumentId, ranked.rn)
  for (const r of rows) {
    const cur = out.get(r.instrumentId)
    if (!cur) {
      out.set(r.instrumentId, {
        instrumentId: r.instrumentId,
        close: D(r.close),
        date: r.date,
        prevClose: null,
        prevDate: null,
      })
    } else {
      cur.prevClose = D(r.close)
      cur.prevDate = r.date
    }
  }
  return out
}

export type PricePoint = { date: ISODate; value: Decimal }

/** Ascending close series per instrument within [from, to]. */
export async function getPriceSeries(
  instrumentIds: string[],
  from?: ISODate,
  to?: ISODate,
): Promise<Map<string, PricePoint[]>> {
  const out = new Map<string, PricePoint[]>()
  if (instrumentIds.length === 0) return out
  const rows = await db
    .select({ instrumentId: priceHistory.instrumentId, date: priceHistory.date, close: priceHistory.close })
    .from(priceHistory)
    .where(
      and(
        inArray(priceHistory.instrumentId, instrumentIds),
        from ? gte(priceHistory.date, from) : undefined,
        to ? lte(priceHistory.date, to) : undefined,
      ),
    )
    .orderBy(priceHistory.instrumentId, asc(priceHistory.date))
  for (const r of rows) {
    let list = out.get(r.instrumentId)
    if (!list) out.set(r.instrumentId, (list = []))
    list.push({ date: r.date, value: D(r.close) })
  }
  return out
}

export type PriceBar = { date: ISODate; close: number; volume: number | null }

/**
 * Ascending daily bars (close + volume) per instrument within [from, to], as plain numbers — for
 * indicators (moving averages, momentum, volume ratios), never for money maths.
 */
export async function getBars(instrumentIds: string[], from?: ISODate, to?: ISODate): Promise<Map<string, PriceBar[]>> {
  const out = new Map<string, PriceBar[]>()
  if (instrumentIds.length === 0) return out
  const rows = await db
    .select({ instrumentId: priceHistory.instrumentId, date: priceHistory.date, close: priceHistory.close, volume: priceHistory.volume })
    .from(priceHistory)
    .where(
      and(
        inArray(priceHistory.instrumentId, instrumentIds),
        from ? gte(priceHistory.date, from) : undefined,
        to ? lte(priceHistory.date, to) : undefined,
      ),
    )
    .orderBy(priceHistory.instrumentId, asc(priceHistory.date))
  for (const r of rows) {
    let list = out.get(r.instrumentId)
    if (!list) out.set(r.instrumentId, (list = []))
    list.push({ date: r.date, close: Number(r.close), volume: r.volume })
  }
  return out
}

export async function getFxSeries(pair = USDTHB, from?: ISODate, to?: ISODate): Promise<PricePoint[]> {
  const rows = await db
    .select({ date: fxRates.date, rate: fxRates.rate })
    .from(fxRates)
    .where(
      and(eq(fxRates.pair, pair), from ? gte(fxRates.date, from) : undefined, to ? lte(fxRates.date, to) : undefined),
    )
    .orderBy(asc(fxRates.date))
  return rows.map((r) => ({ date: r.date, value: D(r.rate) }))
}

export type FxQuote = { rate: Decimal; date: ISODate | null; prevRate: Decimal | null }

/** Latest USD/THB on or before `asOf` (default: latest). Falls back to a constant when the table is empty. */
export async function getUsdThb(asOf?: ISODate): Promise<FxQuote> {
  const rows = await db
    .select({ date: fxRates.date, rate: fxRates.rate })
    .from(fxRates)
    .where(and(eq(fxRates.pair, USDTHB), asOf ? lte(fxRates.date, asOf) : undefined))
    .orderBy(desc(fxRates.date))
    .limit(2)
  if (rows.length === 0) return { rate: FALLBACK_USDTHB, date: null, prevRate: null }
  return { rate: D(rows[0]!.rate), date: rows[0]!.date, prevRate: rows[1] ? D(rows[1].rate) : null }
}

/** THB per 1 unit of `currency`. */
export function fxFor(currency: Currency, usdThb: Decimal): Decimal {
  return currency === 'USD' ? usdThb : ONE
}

/** Manual / provider upsert of one close (also used by "กรอกราคาเอง"). */
export async function upsertPrice(instrumentId: string, date: ISODate, close: Decimal | string | number, source = 'manual') {
  const value = D(close).toFixed(6)
  await db
    .insert(priceHistory)
    .values({ instrumentId, date, close: value, source })
    .onConflictDoUpdate({ target: [priceHistory.instrumentId, priceHistory.date], set: { close: value, source } })
}

export async function upsertFx(date: ISODate, rate: Decimal | string | number, pair = USDTHB, source = 'manual') {
  const value = D(rate).toFixed(6)
  await db
    .insert(fxRates)
    .values({ pair, date, rate: value, source })
    .onConflictDoUpdate({ target: [fxRates.pair, fxRates.date], set: { rate: value, source } })
}
