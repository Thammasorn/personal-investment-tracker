/**
 * NOTE-17 LIVE columns: price / day change / holding values of the instruments a database references. Prices come
 * from `getLatestPrices`, holdings from the valuation (positions are derived, never stored). Values travel as
 * canonical decimal strings — display only, never written back.
 */
import { inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { D, pctOf, sum, type Decimal } from '@/domain/money'
import type { LiveValues } from '@/domain/note-db/types'
import type { DbInstrumentRef } from '@/modules/notes/database/contract'
import { isUuid } from '@/modules/notes/lib/page-content'
import { getLatestPrices } from '@/server/core/prices'
import { getValuation } from '@/server/core/valuation'

/** Decimal → canonical decimal string (≤ 6 decimals, no trailing zeros, no `-0`). */
export function canonical(v: Decimal): string {
  const s = v.toDecimalPlaces(6).toFixed()
  const out = s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
  return out === '-0' ? '0' : out
}

export async function getInstrumentRefs(ids: readonly string[]): Promise<Record<string, DbInstrumentRef>> {
  const list = [...new Set(ids.filter(isUuid))]
  if (list.length === 0) return {}
  const rows = await db
    .select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name, currency: instruments.currency })
    .from(instruments)
    .where(inArray(instruments.id, list))
  return Object.fromEntries(rows.map((r) => [r.id, { symbol: r.symbol, name: r.name, currency: r.currency }]))
}

/** Live values of `ids` for this owner, plus the newest price date behind them. */
export async function getLiveData(
  userId: string,
  ids: readonly string[],
): Promise<{ live: Record<string, LiveValues>; priceAsOf: string | null }> {
  const list = [...new Set(ids.filter(isUuid))]
  if (list.length === 0) return { live: {}, priceAsOf: null }
  const [prices, valuation] = await Promise.all([getLatestPrices(list), getValuation(userId)])
  const holdings = valuation.portfolios.flatMap((p) => p.holdings).filter((h) => list.includes(h.instrumentId))
  const live: Record<string, LiveValues> = {}
  let priceAsOf: string | null = null
  for (const id of list) {
    const p = prices.get(id)
    const mine = holdings.filter((h) => h.instrumentId === id)
    const v: LiveValues = {}
    if (p) {
      v.price = canonical(p.close)
      if (p.prevClose && !p.prevClose.isZero()) v.dayChangePct = canonical(pctOf(p.close.minus(p.prevClose), p.prevClose).toDecimalPlaces(2))
      if (priceAsOf === null || p.date > priceAsOf) priceAsOf = p.date
    }
    if (mine.length > 0) {
      // the valuation hands out display numbers; sums stay in Decimal
      const qty = sum(mine.map((h) => h.quantity))
      const value = sum(mine.map((h) => h.valueThb))
      const cost = sum(mine.map((h) => h.costThb))
      const pnl = sum(mine.map((h) => h.unrealizedThb))
      v.quantity = canonical(qty)
      v.valueThb = canonical(value.toDecimalPlaces(2))
      v.unrealizedThb = canonical(pnl.toDecimalPlaces(2))
      if (!cost.isZero()) v.unrealizedPct = canonical(pctOf(pnl, cost).toDecimalPlaces(2))
      if (!p && mine[0]!.price) v.price = canonical(D(mine[0]!.price))
    }
    live[id] = v
  }
  return { live, priceAsOf }
}
