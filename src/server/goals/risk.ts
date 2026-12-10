/**
 * GOAL-09 (proposed): the risk model of each goal's money — which risk groups the linked
 * portfolios hold today, each group's expected return / volatility (capital-market assumption
 * nudged toward the holdings' own history) and the "not too risky" ceiling for the goal.
 * The Monte Carlo itself is pure (`@/domain/monte-carlo`) and runs in the browser for the
 * what-if view, and here for the inbox rule and the AI snapshot.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { buckets, instruments } from '@/db/schema'
import { addMonths, type ISODate } from '@/domain/dates'
import { RISK_GROUPS, type AssetClass, type RiskGroup } from '@/domain/enums'
import { planCashFlows } from '@/domain/goal-plan'
import { requiredMonthlyFor, simulateGoal } from '@/domain/monte-carlo'
import { closeOnOrBefore } from '@/domain/performance'
import {
  HISTORY_FULL_MONTHS,
  badYearPct,
  blendGroup,
  growthPct,
  isOverCap,
  normalizeMix,
  portfolioMoments,
  resolveCma,
  riskCapPct,
  riskGroupOf,
  sleeveHistory,
  type Assumption,
  type GroupAssumption,
  type MixItem,
  type SeriesPoint,
} from '@/domain/risk-model'
import { getFxSeries, getPriceSeries } from '@/server/core/prices'
import { getSettings, type Settings } from '@/server/core/settings'
import type { Valuation } from '@/server/core/valuation'
import type { GoalSummary } from './goals'
import { getCurrentPolicies } from './policy'

export type GoalRiskModel = {
  goalId: string
  asOf: ISODate
  /** where the mix comes from: what the linked portfolios hold, or their IPS targets (nothing held yet) */
  source: 'HOLDINGS' | 'POLICY'
  /** % of the goal's money per risk group (sums to 100) */
  mix: MixItem[]
  /** every risk group — the ones in the mix carry their history */
  groups: GroupAssumption[]
  /** the mix's yearly expected return and volatility, % */
  returnPct: number
  volPct: number
  growthPct: number
  /** a once-in-20-years bad year for this mix, % */
  badYearPct: number
  /** "not too risky": the highest yearly volatility for this goal, % */
  riskCapPct: number
  /** the ACC-03 risk level the cap used (null = not assessed → treated as 3) */
  riskLevel: number | null
  /** settings: the chance the plan aims for, and the one below which the goal is flagged */
  confidencePct: number
  lowChancePct: number
}

/** The goal's chance in a few numbers (server-side, e.g. for the rule and the AI snapshot). */
export type GoalChance = {
  successPct: number
  p10Thb: number
  p50Thb: number
  p90Thb: number
  badCaseGapThb: number
  /** base monthly contribution for `confidencePct` % chance (null = not reachable by contributions) */
  requiredMonthlyForConfidence: number | null
  eventShortfallPct: number
  /** worst fall along the way in a 1-in-10 bad path, % */
  drawdownP10Pct: number
  overCap: boolean
}

export const assumptionsOf = (groups: GroupAssumption[]): Record<RiskGroup, Assumption> =>
  Object.fromEntries(groups.map((g) => [g.group, { returnPct: g.returnPct, volPct: g.volPct }])) as Record<RiskGroup, Assumption>

type Member = { instrumentId: string; weight: number; currency: string }

/**
 * Risk models for the given goals (one price-history load for all of them). Goals without any
 * linked money and without IPS targets are left out of the map.
 */
export async function getGoalRiskModels(
  userId: string,
  goals: GoalSummary[],
  valuation: Valuation,
  settings?: Settings,
): Promise<Map<string, GoalRiskModel>> {
  const out = new Map<string, GoalRiskModel>()
  if (goals.length === 0) return out
  const s = settings ?? (await getSettings(userId))
  const asOf = valuation.today

  // the portfolio behind every link, with the THB the link counts toward the goal
  const bucketIds = goals.flatMap((g) => g.links.filter((l) => l.kind === 'BUCKET').map((l) => l.id))
  const bucketPortfolio = new Map<string, string | null>()
  if (bucketIds.length) {
    const rows = await db
      .select({ id: buckets.id, portfolioId: buckets.portfolioId })
      .from(buckets)
      .where(and(eq(buckets.userId, userId), inArray(buckets.id, bucketIds)))
    for (const r of rows) bucketPortfolio.set(r.id, r.portfolioId)
  }
  const pfOf = (g: GoalSummary) =>
    g.links
      .map((l) => ({ id: l.kind === 'PORTFOLIO' ? l.id : (bucketPortfolio.get(l.id) ?? null), valueThb: l.valueThb }))
      .filter((l): l is { id: string; valueThb: number } => !!l.id)

  const allPf = new Set(goals.flatMap((g) => pfOf(g).map((l) => l.id)))
  const portfolios = valuation.portfolios.filter((p) => allPf.has(p.id))
  const instrumentIds = [...new Set(portfolios.flatMap((p) => p.holdings.map((h) => h.instrumentId)))]
  const extra = new Map<string, { category: string | null; sector: string | null }>()
  if (instrumentIds.length) {
    const rows = await db
      .select({ id: instruments.id, category: instruments.category, sector: instruments.sector })
      .from(instruments)
      .where(inArray(instruments.id, instrumentIds))
    for (const r of rows) extra.set(r.id, { category: r.category, sector: r.sector })
  }

  // three years of month-end closes in THB
  const from = addMonths(asOf, -(HISTORY_FULL_MONTHS + 2))
  const [prices, fx] = await Promise.all([getPriceSeries(instrumentIds, from, asOf), getFxSeries(undefined, from, asOf)])
  const thbSeries = new Map<string, SeriesPoint[]>()
  const currencyOf = new Map(portfolios.flatMap((p) => p.holdings.map((h) => [h.instrumentId, h.currency] as const)))
  for (const [id, points] of prices) {
    const usd = currencyOf.get(id) === 'USD'
    thbSeries.set(
      id,
      points.flatMap((p) => {
        if (!usd) return [{ date: p.date, close: p.value.toNumber() }]
        const rate = closeOnOrBefore(fx, p.date)
        return rate ? [{ date: p.date, close: p.value.times(rate.value).toNumber() }] : []
      }),
    )
  }

  const policies = await getCurrentPolicies(userId, [...allPf])
  const cma = resolveCma()
  const cap = (g: GoalSummary) => riskCapPct(s.riskLevel, g.monthsLeft)
  const t = s.resolvedThresholds

  for (const g of goals) {
    const links = pfOf(g)
    const weights = new Map<RiskGroup, number>()
    const members = new Map<RiskGroup, Member[]>()
    const add = (group: RiskGroup, w: number, member?: Member) => {
      if (!(w > 0)) return
      weights.set(group, (weights.get(group) ?? 0) + w)
      if (member) members.set(group, [...(members.get(group) ?? []), member])
    }
    for (const link of links) {
      const p = portfolios.find((x) => x.id === link.id)
      if (!p || !(p.valueThb > 0) || !(link.valueThb > 0)) continue
      // a link may count only part of a portfolio: its holdings count in proportion
      const share = link.valueThb / p.valueThb
      for (const h of p.holdings) {
        const info = extra.get(h.instrumentId)
        const group = riskGroupOf({ assetClass: h.assetClass, market: h.market, currency: h.currency, category: info?.category ?? info?.sector })
        add(group, h.valueThb * share, { instrumentId: h.instrumentId, weight: h.valueThb * share, currency: h.currency })
      }
      add('CASH_LIKE', p.cashThb * share)
    }
    let source: GoalRiskModel['source'] = 'HOLDINGS'
    if (weights.size === 0) {
      // nothing held yet: the IPS asset-class targets of the linked portfolios, equally weighted
      for (const link of links) {
        for (const item of policies.get(link.id)?.targetAllocation ?? []) {
          if (item.kind !== 'ASSET_CLASS') continue
          add(riskGroupOf({ assetClass: item.key as AssetClass, market: 'TH_FUND', currency: 'THB', category: item.label ?? null }), item.targetPct)
        }
      }
      source = 'POLICY'
    }
    const mix = normalizeMix(RISK_GROUPS.filter((gr) => weights.has(gr)).map((gr) => ({ group: gr, weightPct: weights.get(gr)! })))
    if (mix.length === 0) continue

    const groups = RISK_GROUPS.map((gr) => {
      const m = members.get(gr) ?? []
      const hist = m.length ? sleeveHistory(m.map((x) => ({ weight: x.weight, points: thbSeries.get(x.instrumentId) ?? [] })), asOf) : null
      return blendGroup(gr, cma[gr], hist)
    })
    const moments = portfolioMoments(mix, assumptionsOf(groups))
    out.set(g.id, {
      goalId: g.id,
      asOf,
      source,
      mix: mix.map((m) => ({ group: m.group, weightPct: Math.round(m.weightPct * 100) / 100 })),
      groups,
      ...moments,
      growthPct: growthPct(mix),
      badYearPct: badYearPct(moments),
      riskCapPct: cap(g),
      riskLevel: s.riskLevel ?? null,
      confidencePct: t.goalConfidencePct,
      lowChancePct: t.goalLowChancePct,
    })
  }
  return out
}

export async function getGoalRiskModel(userId: string, goal: GoalSummary, valuation: Valuation, settings?: Settings): Promise<GoalRiskModel | null> {
  return (await getGoalRiskModels(userId, [goal], valuation, settings)).get(goal.id) ?? null
}

/**
 * One return assumption per goal (GOAL-02 ↔ GOAL-09): the user's own expected return drives both
 * the projection and the Monte Carlo; the mix only sets the volatility. Comparing other mixes
 * keeps the user's view by shifting every group's return by the same amount, so the "current"
 * row equals the headline and the differences between mixes stay what the model says.
 */
export function returnOffset(goal: Pick<GoalSummary, 'expectedReturnPct'>, model: Pick<GoalRiskModel, 'returnPct'>): number {
  return goal.expectedReturnPct - model.returnPct
}

/**
 * The goal's chance with its saved plan: the goal's expected return and the mix's volatility
 * (`opts.mix` overrides both, e.g. a proposed mix already shifted by `returnOffset`).
 * Same seed as the page, so the numbers agree with what the user sees.
 */
export function goalChance(
  goal: Pick<GoalSummary, 'currentValueThb' | 'targetAmount' | 'targetDate' | 'monthlyContribution' | 'expectedReturnPct' | 'plan'>,
  model: GoalRiskModel,
  today: ISODate,
  opts: { mix?: Assumption; monthlyContribution?: number; paths?: number } = {},
): GoalChance {
  const m = opts.mix ?? { returnPct: goal.expectedReturnPct, volPct: model.volPct }
  const base = opts.monthlyContribution ?? goal.monthlyContribution
  const flows = planCashFlows({
    currentValue: goal.currentValueThb,
    targetAmount: goal.targetAmount,
    targetDate: goal.targetDate,
    today,
    monthlyContribution: base,
    annualReturnPct: m.returnPct,
    plan: goal.plan,
  })
  const sim = simulateGoal({ flows, base, target: goal.targetAmount, ...m, paths: opts.paths, maxPoints: 2 })
  return {
    successPct: sim.successPct,
    p10Thb: Math.round(sim.terminal.p10),
    p50Thb: Math.round(sim.terminal.p50),
    p90Thb: Math.round(sim.terminal.p90),
    badCaseGapThb: Math.round(sim.badCaseGap),
    requiredMonthlyForConfidence: roundOrNull(requiredMonthlyFor(sim, model.confidencePct)),
    eventShortfallPct: sim.eventShortfallPct,
    drawdownP10Pct: sim.drawdown.p10,
    overCap: isOverCap(m.volPct, model.riskCapPct),
  }
}

const roundOrNull = (v: number | null) => (v === null ? null : Math.round(v))
