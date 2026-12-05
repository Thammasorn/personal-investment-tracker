/**
 * AI-05 / BR-08 — the user ACCEPTED an AI action item: draft the trades it implies as
 * PENDING_CONFIRM transactions (via `@/server/core/ledger-write`). Nothing touches holdings until
 * the user confirms the drafts after acting at the broker / AMC.
 *
 *   SWITCH_FUND           linked SWITCH_OUT + SWITCH_IN (units from the amount and the latest NAVs)
 *   TRIM / ADD            one SELL / BUY
 *   REBALANCE             SELL / BUY legs (target.trades, else the IPS drift plan of the portfolio)
 *   MOVE_BUCKET_TO_SAFE   SELL drafts for the bucket's volatile holdings (up to amount_thb)
 *   HOLD / REVIEW_THESIS  nothing to draft
 *
 * Called by the inbox (`@/server/dashboard/inbox` decideInboxItem) BEFORE the decision is saved.
 * Idempotent: drafts already made for the item are returned instead of new ones. When a draft
 * cannot be computed (unknown fund, no price, nothing held) no drafts are made and the accept
 * still goes through — the user records the trade by hand.
 */
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiRecommendations, aiReports, buckets, instruments, transactions } from '@/db/schema'
import { unitsFor, type AiTarget } from '@/domain/ai-report'
import { VOLATILE_ASSET_CLASSES, type AiRecommendationKind, type PortfolioType } from '@/domain/enums'
import { D, Decimal, ZERO } from '@/domain/money'
import type { ActionItem } from '@/server/core/inbox'
import { createTransactions, type TransactionInput } from '@/server/core/ledger-write'
import { getLatestPrices } from '@/server/core/prices'
import { computeValuation, type HoldingView, type Valuation } from '@/server/core/valuation'

type Inst = Pick<typeof instruments.$inferSelect, 'id' | 'symbol' | 'market' | 'currency' | 'fundType' | 'taxEligible'>
type Leg = { side: 'BUY' | 'SELL' | 'SWITCH_OUT' | 'SWITCH_IN'; portfolioId: string; instrumentId: string; quantity: Decimal; price: Decimal }

const DRAFTABLE: AiRecommendationKind[] = ['SWITCH_FUND', 'TRIM', 'ADD', 'REBALANCE', 'MOVE_BUCKET_TO_SAFE']

export async function onAcceptAiAction(userId: string, item: ActionItem): Promise<{ draftTransactionIds: string[] }> {
  const existing = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.actionItemId, item.id), ne(transactions.status, 'CANCELLED')))
  if (existing.length) return { draftTransactionIds: existing.map((r) => r.id) }

  const recId = item.ref.recommendationId ?? (typeof item.payload.recommendationId === 'string' ? item.payload.recommendationId : null)
  if (!recId) return { draftTransactionIds: [] }
  const [rec] = await db
    .select({ rec: aiRecommendations })
    .from(aiRecommendations)
    .innerJoin(aiReports, eq(aiReports.id, aiRecommendations.aiReportId))
    .where(and(eq(aiRecommendations.id, recId), eq(aiReports.userId, userId)))
  if (!rec || !DRAFTABLE.includes(rec.rec.kind as AiRecommendationKind)) return { draftTransactionIds: [] }

  const valuation = await computeValuation(userId)
  const ctx = new DraftContext(userId, valuation)
  const target = rec.rec.target as AiTarget
  const kind = rec.rec.kind as AiRecommendationKind
  let legs: Leg[] = []
  try {
    legs = await planLegs(ctx, kind, target, { instrumentId: rec.rec.instrumentId, portfolioId: item.ref.portfolioId ?? null, bucketId: item.ref.bucketId ?? null })
  } catch (e) {
    console.warn('[ai/accept] could not plan drafts', e)
    legs = []
  }
  legs = legs.filter((l) => l.quantity.gt(0) && l.price.gte(0))
  if (legs.length === 0) return { draftTransactionIds: [] }

  const linkGroupId = kind === 'SWITCH_FUND' ? randomUUID() : null
  const note = `ร่างจากคำแนะนำ AI: ${item.title}`.slice(0, 2000)
  const inputs: TransactionInput[] = legs.map((l) => ({
    portfolioId: l.portfolioId,
    instrumentId: l.instrumentId,
    type: l.side,
    tradeDate: valuation.today,
    quantity: l.quantity.toFixed(),
    price: l.price.toFixed(),
    status: 'PENDING_CONFIRM',
    source: 'AI_DRAFT',
    note,
    linkGroupId,
    actionItemId: item.id,
    meta: { aiRecommendationId: recId },
  }))
  const rows = await createTransactions(userId, inputs)
  return { draftTransactionIds: rows.map((r) => r.id) }
}

class DraftContext {
  private prices = new Map<string, Decimal>()
  constructor(
    readonly userId: string,
    readonly v: Valuation,
  ) {}

  holding(portfolioId: string | null, instrumentId: string): HoldingView | null {
    const list = this.v.portfolios.filter((p) => !portfolioId || p.id === portfolioId).flatMap((p) => p.holdings)
    return list.filter((h) => h.instrumentId === instrumentId).sort((a, b) => b.valueThb - a.valueThb)[0] ?? null
  }

  fx(currency: string): Decimal {
    return currency === 'USD' ? D(this.v.usdThb) : D(1)
  }

  async price(inst: Pick<Inst, 'id'>): Promise<Decimal | null> {
    const held = this.v.portfolios.flatMap((p) => p.holdings).find((h) => h.instrumentId === inst.id && h.priceDate)
    if (held) return D(held.price)
    if (!this.prices.has(inst.id)) {
      const p = (await getLatestPrices([inst.id])).get(inst.id)
      if (!p) return null
      this.prices.set(inst.id, p.close)
    }
    return this.prices.get(inst.id) ?? null
  }

  async instrument(idOrSymbol: { id?: string | null; symbol?: string | null }, prefer?: Partial<Inst>): Promise<Inst | null> {
    const cols = { id: instruments.id, symbol: instruments.symbol, market: instruments.market, currency: instruments.currency, fundType: instruments.fundType, taxEligible: instruments.taxEligible }
    if (idOrSymbol.id) {
      const [row] = await db.select(cols).from(instruments).where(eq(instruments.id, idOrSymbol.id))
      if (row) return row
    }
    if (!idOrSymbol.symbol) return null
    const sym = idOrSymbol.symbol.trim().toUpperCase()
    const held = this.v.portfolios.flatMap((p) => p.holdings).find((h) => h.symbol.toUpperCase() === sym)
    if (held) return { id: held.instrumentId, symbol: held.symbol, market: held.market, currency: held.currency, fundType: held.fundType, taxEligible: held.taxEligible }
    const rows = await db.select(cols).from(instruments).where(inArray(sql`upper(${instruments.symbol})`, [sym]))
    const score = (r: Inst) => (prefer?.fundType && r.fundType === prefer.fundType ? 2 : 0) + (prefer?.currency && r.currency === prefer.currency ? 1 : 0)
    return rows.sort((a, b) => score(b) - score(a))[0] ?? null
  }

  /** a portfolio where an instrument not held yet would be bought */
  portfolioFor(inst: Inst): string | null {
    const want: PortfolioType[] =
      inst.market === 'US' ? ['US_STOCK', 'OTHER'] : inst.market === 'TH_FUND' ? (inst.taxEligible ? ['TAX_FUND', 'MUTUAL_FUND'] : ['MUTUAL_FUND', 'TAX_FUND']) : ['TH_STOCK', 'OTHER']
    for (const type of want) {
      const p = this.v.portfolios.find((x) => x.type === type && x.currency === inst.currency)
      if (p) return p.id
    }
    return this.v.portfolios.find((x) => x.currency === inst.currency && x.type !== 'SINKING_FUND')?.id ?? null
  }

  /** amount in THB → units at the latest price, in the instrument's currency */
  units(amountThb: number, inst: Inst, price: Decimal): Decimal {
    return unitsFor(D(amountThb).div(this.fx(inst.currency)), price, inst.market)
  }
}

async function planLegs(
  ctx: DraftContext,
  kind: AiRecommendationKind,
  t: AiTarget,
  ref: { instrumentId: string | null; portfolioId: string | null; bucketId: string | null },
): Promise<Leg[]> {
  switch (kind) {
    case 'SWITCH_FUND': {
      const from = await ctx.instrument({ id: ref.instrumentId, symbol: t.from ?? t.symbol })
      if (!from) return []
      const to = await ctx.instrument({ symbol: t.to }, { fundType: from.fundType, currency: from.currency })
      if (!to || to.id === from.id || to.currency !== from.currency) return []
      const h = ctx.holding(ref.portfolioId, from.id) ?? ctx.holding(null, from.id)
      if (!h) return []
      const [pOut, pIn] = await Promise.all([ctx.price(from), ctx.price(to)])
      if (!pOut || !pIn || pOut.lte(0) || pIn.lte(0)) return []
      const held = D(h.quantity)
      let out = t.units ? D(t.units) : t.amount_thb ? ctx.units(t.amount_thb, from, pOut) : held
      if (out.gt(held)) out = held
      const unitsIn = unitsFor(out.times(pOut), pIn, to.market)
      return [
        { side: 'SWITCH_OUT', portfolioId: h.portfolioId, instrumentId: from.id, quantity: out, price: pOut },
        { side: 'SWITCH_IN', portfolioId: h.portfolioId, instrumentId: to.id, quantity: unitsIn, price: pIn },
      ]
    }
    case 'TRIM':
    case 'ADD': {
      const inst = await ctx.instrument({ id: ref.instrumentId, symbol: t.symbol })
      if (!inst) return []
      const price = await ctx.price(inst)
      if (!price || price.lte(0)) return []
      const h = ctx.holding(ref.portfolioId, inst.id)
      if (kind === 'TRIM') {
        if (!h) return []
        const held = D(h.quantity)
        let qty = t.units ? D(t.units) : t.pct ? unitsFor(held.times(t.pct).div(100).times(price), price, inst.market) : t.amount_thb ? ctx.units(t.amount_thb, inst, price) : ZERO
        if (qty.gt(held)) qty = held
        return [{ side: 'SELL', portfolioId: h.portfolioId, instrumentId: inst.id, quantity: qty, price }]
      }
      const portfolioId = ref.portfolioId ?? h?.portfolioId ?? ctx.portfolioFor(inst)
      if (!portfolioId) return []
      const qty = t.units ? D(t.units) : t.amount_thb ? ctx.units(t.amount_thb, inst, price) : ZERO
      return [{ side: 'BUY', portfolioId, instrumentId: inst.id, quantity: qty, price }]
    }
    case 'REBALANCE': {
      const portfolioId = ref.portfolioId
      if (!portfolioId) return []
      const legs: Leg[] = []
      if (t.trades?.length) {
        for (const leg of t.trades) {
          const inst = await ctx.instrument({ symbol: leg.symbol })
          if (!inst) continue
          const price = await ctx.price(inst)
          if (!price || price.lte(0)) continue
          const side = leg.side ?? 'BUY'
          let qty = leg.units ? D(leg.units) : leg.amount_thb ? ctx.units(Math.abs(leg.amount_thb), inst, price) : ZERO
          if (side === 'SELL') {
            const h = ctx.holding(portfolioId, inst.id)
            if (!h) continue
            if (qty.gt(h.quantity)) qty = D(h.quantity)
          }
          legs.push({ side, portfolioId, instrumentId: inst.id, quantity: qty, price })
        }
        return legs
      }
      // no explicit legs: use the IPS drift plan of the portfolio (GOAL module, optional)
      try {
        const goals = await import('@/server/goals')
        const report = (await goals.getDriftReports(ctx.userId, ctx.v)).find((d) => d.portfolioId === portfolioId)
        for (const tr of report?.plan.trades ?? []) {
          if (tr.kind !== 'INSTRUMENT' || !tr.units) continue
          const inst = await ctx.instrument({ id: tr.key })
          if (!inst) continue
          const price = await ctx.price(inst)
          if (!price || price.lte(0)) continue
          let qty = unitsFor(D(tr.units).times(price), price, inst.market)
          if (tr.action === 'SELL') {
            const h = ctx.holding(portfolioId, inst.id)
            if (!h) continue
            if (qty.gt(h.quantity)) qty = D(h.quantity)
          }
          legs.push({ side: tr.action, portfolioId, instrumentId: inst.id, quantity: qty, price })
        }
      } catch (e) {
        console.warn('[ai/accept] drift plan unavailable', e)
      }
      return legs
    }
    case 'MOVE_BUCKET_TO_SAFE': {
      let portfolioId = ref.portfolioId
      if (ref.bucketId) {
        const [b] = await db.select({ portfolioId: buckets.portfolioId }).from(buckets).where(and(eq(buckets.id, ref.bucketId), eq(buckets.userId, ctx.userId)))
        portfolioId = b?.portfolioId ?? portfolioId
      }
      const pf = ctx.v.portfolios.find((p) => p.id === portfolioId)
      if (!pf) return []
      const risky = pf.holdings.filter((h) => VOLATILE_ASSET_CLASSES.includes(h.assetClass) && h.quantity > 0).sort((a, b) => b.valueThb - a.valueThb)
      let left = t.amount_thb && t.amount_thb > 0 ? D(t.amount_thb) : null
      const legs: Leg[] = []
      for (const h of risky) {
        if (left !== null && left.lte(0)) break
        const price = D(h.price)
        if (price.lte(0)) continue
        let qty = D(h.quantity)
        if (left !== null && D(h.valueThb).gt(left)) {
          const unitThb = price.times(ctx.fx(h.currency))
          qty = Decimal.min(qty, left.div(unitThb).toDecimalPlaces(h.market === 'SET' || h.market === 'MAI' ? 0 : 4, Decimal.ROUND_UP))
        }
        legs.push({ side: 'SELL', portfolioId: pf.id, instrumentId: h.instrumentId, quantity: qty, price })
        if (left !== null) left = left.minus(qty.times(price).times(ctx.fx(h.currency)))
      }
      return legs
    }
    default:
      return []
  }
}
