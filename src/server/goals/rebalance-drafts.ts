/**
 * GOAL-05 / BR-08 — turn the IPS rebalance plan of a portfolio into PENDING_CONFIRM draft
 * transactions, so the user confirms what they really did at the broker instead of retyping
 * every trade. Mechanical maths on the user's own plan: only plan rows that name one
 * instrument are drafted; asset-class rows are left for the user to pick (rules state facts).
 */
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, transactions } from '@/db/schema'
import { unitsFor } from '@/domain/ai-report'
import type { RebalanceMode } from '@/domain/drift'
import { D, type Decimal } from '@/domain/money'
import type { ActionItem } from '@/server/core/inbox'
import { createTransactions } from '@/server/core/ledger-write'
import { getLatestPrices } from '@/server/core/prices'
import { computeValuation, type Valuation } from '@/server/core/valuation'
import { getDriftReport } from './drift'

export type RebalanceLeg = { side: 'BUY' | 'SELL'; portfolioId: string; instrumentId: string; quantity: Decimal; price: Decimal }

export type RebalanceLegs = {
  legs: RebalanceLeg[]
  /** plan rows that could not be drafted (asset-class rows, no price, nothing held to sell) */
  skipped: number
}

/**
 * The plan's instrument rows as trade legs at the latest price. `dcaFirst` picks the plan
 * variant; omitted = the IPS's own setting.
 */
export async function planRebalanceLegs(
  userId: string,
  portfolioId: string,
  valuation: Valuation,
  opts: { dcaFirst?: boolean; mode?: RebalanceMode } = {},
): Promise<RebalanceLegs> {
  const report = await getDriftReport(userId, portfolioId, valuation)
  if (!report) return { legs: [], skipped: 0 }
  const full = opts.mode === 'TARGET'
  const plan =
    opts.dcaFirst === undefined
      ? full
        ? report.dcaFirst && report.monthlyDcaThb > 0
          ? report.planFull.dcaFirst
          : report.planFull.sellFirst
        : report.plan
      : opts.dcaFirst
        ? full
          ? report.planFull.dcaFirst
          : report.planDcaFirst
        : full
          ? report.planFull.sellFirst
          : report.planSellFirst
  const rows = plan.trades.filter((tr) => tr.kind === 'INSTRUMENT' && tr.units)
  const held = new Map((valuation.portfolios.find((p) => p.id === portfolioId)?.holdings ?? []).map((h) => [h.instrumentId, h]))
  const ids = rows.map((tr) => tr.key)
  const [insts, latest] = await Promise.all([
    ids.length ? db.select({ id: instruments.id, market: instruments.market }).from(instruments).where(inArray(instruments.id, ids)) : [],
    getLatestPrices(ids.filter((id) => !held.get(id)?.priceDate)),
  ])
  const marketOf = new Map(insts.map((i) => [i.id, i.market]))

  const legs: RebalanceLeg[] = []
  for (const tr of rows) {
    const market = marketOf.get(tr.key)
    const h = held.get(tr.key)
    const price = h?.priceDate ? D(h.price) : (latest.get(tr.key)?.close ?? null)
    if (!market || !price || price.lte(0)) continue
    let quantity = unitsFor(D(tr.units!).times(price), price, market)
    if (tr.action === 'SELL') {
      if (!h) continue
      if (quantity.gt(h.quantity)) quantity = D(h.quantity)
    }
    if (quantity.lte(0)) continue
    legs.push({ side: tr.action, portfolioId, instrumentId: tr.key, quantity, price })
  }
  return { legs, skipped: plan.trades.length - legs.length }
}

export type RebalanceDrafts = { draftTransactionIds: string[]; skipped: number }

/**
 * Drafts the plan. Idempotent: drafts already made for the action item (or, without one, drafts
 * of this portfolio's plan still waiting) are returned instead of new ones.
 */
export async function draftRebalance(
  userId: string,
  portfolioId: string,
  opts: { actionItemId?: string | null; dcaFirst?: boolean; mode?: RebalanceMode; valuation?: Valuation } = {},
): Promise<RebalanceDrafts> {
  const existing = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        opts.actionItemId
          ? and(eq(transactions.actionItemId, opts.actionItemId), ne(transactions.status, 'CANCELLED'))
          : and(eq(transactions.status, 'PENDING_CONFIRM'), sql`${transactions.meta}->>'rebalancePortfolioId' = ${portfolioId}`),
      ),
    )
  if (existing.length) return { draftTransactionIds: existing.map((r) => r.id), skipped: 0 }

  const valuation = opts.valuation ?? (await computeValuation(userId))
  const { legs, skipped } = await planRebalanceLegs(userId, portfolioId, valuation, { dcaFirst: opts.dcaFirst, mode: opts.mode })
  if (legs.length === 0) return { draftTransactionIds: [], skipped }
  const name = valuation.portfolios.find((p) => p.id === portfolioId)?.name ?? ''
  const rows = await createTransactions(
    userId,
    legs.map((l) => ({
      portfolioId: l.portfolioId,
      instrumentId: l.instrumentId,
      type: l.side,
      tradeDate: valuation.today,
      quantity: l.quantity.toFixed(),
      price: l.price.toFixed(),
      status: 'PENDING_CONFIRM' as const,
      source: 'SYSTEM' as const,
      note: `ร่างจากแผนปรับสัดส่วน${opts.mode === 'TARGET' ? ' (กลับเป้าเต็ม)' : ''}: ${name}`.slice(0, 2000),
      actionItemId: opts.actionItemId ?? null,
      meta: { rebalancePortfolioId: portfolioId },
    })),
  )
  return { draftTransactionIds: rows.map((r) => r.id), skipped }
}

/** Accept hook for the rule REBALANCE action item (called by the inbox before the decision is saved). */
export async function onAcceptRebalanceAction(userId: string, item: ActionItem): Promise<{ draftTransactionIds: string[] }> {
  if (item.kind !== 'REBALANCE' || !item.ref.portfolioId) return { draftTransactionIds: [] }
  const { draftTransactionIds } = await draftRebalance(userId, item.ref.portfolioId, { actionItemId: item.id })
  return { draftTransactionIds }
}
