/**
 * Watch list (WATCH-05) — every entry is a conditional buy plan now (WATCH-07…16, see ./buy-plans).
 * The old single-price API is kept for existing callers: a target buy price becomes a
 * PRICE_AT_OR_BELOW condition.
 */
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { watchlistItems } from '@/db/schema'
import type { Valuation } from '@/server/core/valuation'
import { notFound } from '@/server/errors'
import { createBuyPlan, deleteBuyPlan, getBuyPlan, listBuyPlans, updateBuyPlan, type BuyPlanInput, type BuyPlanView } from './buy-plans'

export * from './buy-plans'

export type WatchItemRow = typeof watchlistItems.$inferSelect
/** A watch-list entry = a buy plan view (`hit` = status READY). */
export type WatchItemView = BuyPlanView

/** Pure: distance to a target buy price, % of the target (≤ 0 = reached). */
export function watchDistance(price: number | null, target: number | null): { distancePct: number | null; hit: boolean } {
  if (price === null || target === null || !(target > 0)) return { distancePct: null, hit: false }
  return { distancePct: Math.round((price / target - 1) * 10000) / 100, hit: price <= target }
}

/** WATCH-05 / WATCH-07: all plans (READY first). */
export async function listWatchlist(userId: string, valuation?: Valuation): Promise<WatchItemView[]> {
  return listBuyPlans(userId, valuation)
}

export type WatchItemInput = { instrumentId: string; targetBuyPrice?: number | null; note?: string | null }

const priceCondition = (target: number | null | undefined): BuyPlanInput['conditions'] =>
  target && target > 0 ? [{ key: 'target', type: 'PRICE_AT_OR_BELOW', params: { price: target } }] : []

export async function addWatchlistItem(userId: string, input: WatchItemInput): Promise<WatchItemRow> {
  return createBuyPlan(userId, { instrumentId: input.instrumentId, note: input.note, conditions: priceCondition(input.targetBuyPrice) })
}

/** Old single-price edit: keeps the other conditions, replaces the price target. */
export async function updateWatchlistItem(userId: string, id: string, patch: { targetBuyPrice?: number | null; note?: string | null }): Promise<WatchItemRow> {
  const plan = await getBuyPlan(userId, id)
  if (!plan) throw notFound('ไม่พบรายการนี้ใน watchlist')
  const others = plan.conditions
    .filter((c) => !c.legacy && c.type !== 'PRICE_AT_OR_BELOW')
    .map((c) => ({ key: c.id, type: c.type, params: c.params, enabled: c.enabled, note: c.note }))
  const row = await updateBuyPlan(userId, id, {
    instrumentId: plan.instrumentId,
    note: patch.note,
    portfolioId: plan.portfolioId,
    plannedAmount: plan.plannedAmount,
    plannedUnits: plan.plannedUnits,
    matchMode: plan.matchMode,
    expiresAt: plan.expiresAt,
    cooldownDays: plan.cooldownDays,
    conditions: [...others, ...(priceCondition(patch.targetBuyPrice) ?? [])],
    tranches: plan.tranches.map((t) => ({ id: t.id, label: t.label, pct: t.pct, conditionKeys: t.conditionIds.filter((id) => others.some((o) => o.key === id)) })),
  })
  // a new target is a new alert
  await db.update(watchlistItems).set({ alertedAt: null }).where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.id, id)))
  return row
}

export async function removeWatchlistItem(userId: string, id: string): Promise<void> {
  await deleteBuyPlan(userId, id)
}
