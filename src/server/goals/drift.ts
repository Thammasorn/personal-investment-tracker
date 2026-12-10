/** Live drift vs the IPS target allocation + the rebalance plan (GOAL-05, BR-03). */
import { inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import {
  buildRebalancePlan,
  computeDrift,
  type DriftHolding,
  type DriftItem,
  type DriftStatus,
  type RebalanceMode,
  type RebalancePlan,
} from '@/domain/drift'
import type { Currency, PortfolioType } from '@/domain/enums'
import { D, toNum } from '@/domain/money'
import { getLatestPrices } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { getValuation, type PortfolioView, type Valuation } from '@/server/core/valuation'
import { getCurrentPolicies, type PolicyView } from './policy'

export type DriftItemView = {
  kind: DriftItem['kind']
  key: string
  label: string
  targetPct: number
  actualPct: number
  /** BR-03: actual − target (percentage points) */
  driftPct: number
  valueThb: number
  targetValueThb: number
  /** THB to add (+) / remove (−) to sit on target */
  gapThb: number
  status: DriftStatus
  outOfBand: boolean
  /** symbols counted in this item */
  members: string[]
  cashThb: number
}

export type TradeView = {
  kind: DriftItem['kind']
  key: string
  label: string
  action: 'BUY' | 'SELL'
  amountThb: number
  /** part of a BUY paid with this month's DCA money */
  fromDcaThb: number
  units: number | null
  amountNative: number | null
  currency: Currency | null
  targetPct: number
  beforePct: number
  afterPct: number
  /** brings an out-of-band item back to target (false = balancing leg) */
  toTarget: boolean
  members: string[]
}

export type PlanView = {
  /** BAND = minimal trades back inside the band (default) · TARGET = all the way to target */
  mode: RebalanceMode
  needed: boolean
  dcaFirst: boolean
  dcaThb: number
  trades: TradeView[]
  totalSellThb: number
  totalBuyThb: number
  /** the DCA money alone is enough — nothing has to be sold */
  dcaOnly: boolean
}

export type DriftReportView = {
  portfolioId: string
  portfolioName: string
  portfolioType: PortfolioType
  currency: Currency
  policyVersion: number
  totalThb: number
  bandPct: number
  /** false → the IPS has no target allocation, so drift is not checked */
  hasTargets: boolean
  targetSumPct: number
  items: DriftItemView[]
  outOfBand: boolean
  maxAbsDriftPct: number
  worst: { label: string; driftPct: number; kind: DriftItem['kind'] } | null
  /** IPS settings */
  monthlyDcaThb: number
  dcaFirst: boolean
  /** default plan: back inside the band (minimal trades), with the IPS's own DCA-first setting */
  plan: PlanView
  /** both DCA variants of the default (BAND) plan, for the on-screen toggle */
  planDcaFirst: PlanView
  planSellFirst: PlanView
  /** the alternative: every out-of-band item all the way back to its target */
  planFull: { dcaFirst: PlanView; sellFirst: PlanView }
  /** D-10 portfolio drawdown (≤ 0) vs the IPS limit */
  drawdownPct: number
  drawdownLimitPct: number | null
  drawdownBreached: boolean
  maxHoldings: number | null
  holdingCount: number
  priceAsOf: ISODate | null
}

const itemView = (i: DriftItem): DriftItemView => ({
  kind: i.kind,
  key: i.key,
  label: i.label,
  targetPct: toNum(i.targetPct, 2),
  actualPct: toNum(i.actualPct, 2),
  driftPct: toNum(i.driftPct, 2),
  valueThb: toNum(i.valueThb, 2),
  targetValueThb: toNum(i.targetValueThb, 2),
  gapThb: toNum(i.gapThb, 2),
  status: i.status,
  outOfBand: i.outOfBand,
  members: i.members.filter((m) => m.valueThb.gt(0)).map((m) => m.symbol),
  cashThb: toNum(i.cashThb, 2),
})

const planView = (p: RebalancePlan): PlanView => ({
  mode: p.mode,
  needed: p.needed,
  dcaFirst: p.dcaFirst,
  dcaThb: toNum(p.dcaThb, 2),
  trades: p.trades.map((t) => ({
    kind: t.kind,
    key: t.key,
    label: t.label,
    action: t.action,
    amountThb: toNum(t.amountThb, 2),
    fromDcaThb: toNum(t.fromDcaThb, 2),
    units: t.units === null ? null : toNum(t.units, 4),
    amountNative: t.amountNative === null ? null : toNum(t.amountNative, 2),
    currency: t.currency,
    targetPct: toNum(t.targetPct, 2),
    beforePct: toNum(t.beforePct, 2),
    afterPct: toNum(t.afterPct, 2),
    toTarget: t.toTarget,
    members: t.members,
  })),
  totalSellThb: toNum(p.totalSellThb, 2),
  totalBuyThb: toNum(p.totalBuyThb, 2),
  dcaOnly: p.dcaOnly,
})

type Quote = { symbol: string; price: number; currency: Currency; assetClass: DriftHolding['assetClass'] }

/** Prices of target instruments that are not held yet, so the plan can still say how many units to buy. */
async function quotesForMissingTargets(policies: PolicyView[], valuation: Valuation): Promise<Map<string, Quote>> {
  const held = new Set(valuation.portfolios.flatMap((p) => p.holdings.map((h) => h.instrumentId)))
  const missing = [
    ...new Set(
      policies.flatMap((p) => p.targetAllocation.filter((t) => t.kind === 'INSTRUMENT' && !held.has(t.key)).map((t) => t.key)),
    ),
  ].filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  const out = new Map<string, Quote>()
  if (missing.length === 0) return out
  const [rows, prices] = await Promise.all([
    db.select().from(instruments).where(inArray(instruments.id, missing)),
    getLatestPrices(missing),
  ])
  for (const r of rows) {
    const q = prices.get(r.id)
    if (q) out.set(r.id, { symbol: r.symbol, price: q.close.toNumber(), currency: r.currency, assetClass: r.assetClass })
  }
  return out
}

function buildReport(
  pf: PortfolioView,
  policy: PolicyView,
  valuation: Valuation,
  defaultBandPct: number,
  quotes: Map<string, Quote>,
): DriftReportView {
  const fx = (c: Currency) => (c === 'USD' ? valuation.usdThb : 1)
  const holdings: DriftHolding[] = pf.holdings.map((h) => ({
    instrumentId: h.instrumentId,
    symbol: h.symbol,
    assetClass: h.assetClass,
    valueThb: h.valueThb,
    price: h.price,
    fxRate: fx(h.currency),
    currency: h.currency,
  }))
  const heldIds = new Set(holdings.map((h) => h.instrumentId))
  for (const t of policy.targetAllocation) {
    if (t.kind !== 'INSTRUMENT' || heldIds.has(t.key)) continue
    const q = quotes.get(t.key)
    if (q) holdings.push({ instrumentId: t.key, symbol: q.symbol, assetClass: q.assetClass, valueThb: 0, price: q.price, fxRate: fx(q.currency), currency: q.currency })
  }
  const bandPct = policy.rebalanceBandPct ?? defaultBandPct
  const report = computeDrift({ targets: policy.targetAllocation, holdings, cashThb: pf.cashThb, bandPct })
  const monthlyDcaThb = policy.monthlyDca ?? 0
  // balancing legs under 0.2 % of the portfolio are noise for a person placing orders by hand
  const minTradeThb = D(report.totalThb).times('0.002')
  const planDcaFirst = planView(buildRebalancePlan(report, { dcaFirst: true, monthlyDcaThb, minTradeThb, mode: 'BAND' }))
  const planSellFirst = planView(buildRebalancePlan(report, { dcaFirst: false, minTradeThb, mode: 'BAND' }))
  const planFull = {
    dcaFirst: planView(buildRebalancePlan(report, { dcaFirst: true, monthlyDcaThb, minTradeThb, mode: 'TARGET' })),
    sellFirst: planView(buildRebalancePlan(report, { dcaFirst: false, minTradeThb, mode: 'TARGET' })),
  }
  const useDca = policy.dcaFirst && monthlyDcaThb > 0
  const limit = policy.drawdownLimitPct
  return {
    portfolioId: pf.id,
    portfolioName: pf.name,
    portfolioType: pf.type,
    currency: pf.currency,
    policyVersion: policy.version,
    totalThb: toNum(report.totalThb, 2),
    bandPct,
    hasTargets: report.hasTargets,
    targetSumPct: toNum(report.targetSumPct, 2),
    items: report.items.map(itemView),
    outOfBand: report.outOfBand,
    maxAbsDriftPct: toNum(report.maxAbsDriftPct, 2),
    worst: report.worst ? { label: report.worst.label, driftPct: toNum(report.worst.driftPct, 2), kind: report.worst.kind } : null,
    monthlyDcaThb,
    dcaFirst: policy.dcaFirst,
    plan: useDca ? planDcaFirst : planSellFirst,
    planDcaFirst,
    planSellFirst,
    planFull,
    drawdownPct: pf.drawdownPct,
    drawdownLimitPct: limit,
    drawdownBreached: limit !== null && limit > 0 && Math.abs(pf.drawdownPct) >= limit,
    maxHoldings: policy.maxHoldings,
    holdingCount: pf.holdings.length,
    priceAsOf: pf.priceAsOf,
  }
}

/**
 * GOAL-05: one report per portfolio that has a live IPS (check `hasTargets` before reading the
 * drift numbers). Pass a valuation in jobs / tests; pages use the request-memoised one.
 */
export async function getDriftReports(userId: string, valuation?: Valuation): Promise<DriftReportView[]> {
  const v = valuation ?? (await getValuation(userId))
  const policies = await getCurrentPolicies(
    userId,
    v.portfolios.map((p) => p.id),
  )
  if (policies.size === 0) return []
  const [settings, quotes] = await Promise.all([getSettings(userId), quotesForMissingTargets([...policies.values()], v)])
  const out: DriftReportView[] = []
  for (const pf of v.portfolios) {
    const policy = policies.get(pf.id)
    if (policy) out.push(buildReport(pf, policy, v, settings.resolvedThresholds.defaultRebalanceBandPct, quotes))
  }
  return out
}

export async function getDriftReport(userId: string, portfolioId: string, valuation?: Valuation): Promise<DriftReportView | null> {
  const all = await getDriftReports(userId, valuation)
  return all.find((r) => r.portfolioId === portfolioId) ?? null
}
