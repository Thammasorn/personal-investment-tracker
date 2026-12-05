/** Watchlist of instruments the user does not hold yet, with a target buy price (WATCH-05). */
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, watchlistItems } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market } from '@/domain/enums'
import { getLatestPrices } from '@/server/core/prices'
import { getValuation, type Valuation } from '@/server/core/valuation'
import { AppError, notFound } from '@/server/errors'

export type WatchItemRow = typeof watchlistItems.$inferSelect

export type WatchItemView = {
  id: string
  instrumentId: string
  symbol: string
  name: string
  market: Market
  assetClass: AssetClass
  currency: Currency
  price: number | null
  priceDate: ISODate | null
  dayChangePct: number | null
  targetBuyPrice: number | null
  /** (price − target) ÷ target, %: how far the price still has to fall (≤ 0 = target reached) */
  distancePct: number | null
  /** price ≤ target buy price */
  hit: boolean
  note: string | null
  /** already in one of the portfolios */
  held: boolean
}

/** Pure: distance to the target buy price and whether it has been reached. */
export function watchDistance(price: number | null, target: number | null): { distancePct: number | null; hit: boolean } {
  if (price === null || target === null || !(target > 0)) return { distancePct: null, hit: false }
  return { distancePct: Math.round((price / target - 1) * 10000) / 100, hit: price <= target }
}

/** WATCH-05: items closest to (or already at) their buy price first. */
export async function listWatchlist(userId: string, valuation?: Valuation): Promise<WatchItemView[]> {
  const rows = await db
    .select({ item: watchlistItems, inst: instruments })
    .from(watchlistItems)
    .innerJoin(instruments, eq(instruments.id, watchlistItems.instrumentId))
    .where(eq(watchlistItems.userId, userId))
    .orderBy(asc(watchlistItems.createdAt))
  if (rows.length === 0) return []
  const [prices, v] = await Promise.all([
    getLatestPrices(rows.map((r) => r.inst.id)),
    valuation ? Promise.resolve(valuation) : getValuation(userId),
  ])
  const held = new Set(v.portfolios.flatMap((p) => p.holdings.map((h) => h.instrumentId)))
  return rows
    .map(({ item, inst }) => {
      const q = prices.get(inst.id)
      const price = q ? q.close.toNumber() : null
      const target = item.targetBuyPrice === null ? null : Number(item.targetBuyPrice)
      return {
        id: item.id,
        instrumentId: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        market: inst.market,
        assetClass: inst.assetClass,
        currency: inst.currency,
        price,
        priceDate: q?.date ?? null,
        dayChangePct: q?.prevClose && q.prevClose.gt(0) ? q.close.div(q.prevClose).minus(1).times(100).toDecimalPlaces(2).toNumber() : null,
        targetBuyPrice: target,
        ...watchDistance(price, target),
        note: item.note,
        held: held.has(inst.id),
      }
    })
    .sort((a, b) => (a.distancePct ?? Infinity) - (b.distancePct ?? Infinity) || a.symbol.localeCompare(b.symbol))
}

export type WatchItemInput = { instrumentId: string; targetBuyPrice?: number | null; note?: string | null }

const price = (v: number | null | undefined) => (v && v > 0 ? String(v) : null)

export async function addWatchlistItem(userId: string, input: WatchItemInput): Promise<WatchItemRow> {
  const [inst] = await db.select({ id: instruments.id }).from(instruments).where(eq(instruments.id, input.instrumentId))
  if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
  const [row] = await db
    .insert(watchlistItems)
    .values({ userId, instrumentId: input.instrumentId, targetBuyPrice: price(input.targetBuyPrice), note: input.note?.trim() || null })
    .onConflictDoNothing()
    .returning()
  if (!row) throw new AppError('CONFLICT', 'ตัวนี้อยู่ใน watchlist แล้ว')
  return row
}

export async function updateWatchlistItem(
  userId: string,
  id: string,
  patch: { targetBuyPrice?: number | null; note?: string | null },
): Promise<WatchItemRow> {
  const [row] = await db
    .update(watchlistItems)
    // a new target is a new alert: forget that the old one fired
    .set({ targetBuyPrice: price(patch.targetBuyPrice), note: patch.note?.trim() || null, alertedAt: null })
    .where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.id, id)))
    .returning()
  if (!row) throw notFound('ไม่พบรายการนี้ใน watchlist')
  return row
}

export async function removeWatchlistItem(userId: string, id: string): Promise<void> {
  await db.delete(watchlistItems).where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.id, id)))
}
