/**
 * GOAL-10 (proposed): the goal side of "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า".
 *
 *   buildGoalContext(userId, goalId?)  what Claude reads before proposing (GET /api/ai/goal-context,
 *                                       MCP get_goal_context): the goal, the money behind it, the risk
 *                                       model, the Monte Carlo now and the mechanical mix options
 *   getGoalAiReview(userId, goal, …)    the newest `goal_reviews` entry for a goal, re-simulated by the
 *                                       app on Claude's proposed mix — the "not too risky" check the
 *                                       user sees before → after
 * Nothing here picks holdings: Claude does, the user decides (rules flag, AI decides).
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { actionItems, aiRecommendations, aiReports, user } from '@/db/schema'
import { portfolioRefs, scrubText, type GoalReviewInput } from '@/domain/ai-report'
import type { ISODate } from '@/domain/dates'
import { RISK_GROUPS, type RiskGroup } from '@/domain/enums'
import { eventTiming, planCashFlows } from '@/domain/goal-plan'
import { compareMixes } from '@/domain/monte-carlo'
import { isOverCap, normalizeMix, portfolioMoments, riskGroupOf, type MixItem } from '@/domain/risk-model'
import { getSettings } from '@/server/core/settings'
import { computeValuation, type Valuation } from '@/server/core/valuation'
import { getGoalSummaries, type GoalSummary } from './goals'
import { getCurrentPolicies } from './policy'
import { assumptionsOf, getGoalRiskModels, goalChance, returnOffset, type GoalChance, type GoalRiskModel } from './risk'

const r2 = (n: number) => Math.round(n * 100) / 100

/** Plain-Thai meaning of each risk group, for Claude. */
export const RISK_GROUP_GUIDE: Record<RiskGroup, string> = {
  EQUITY_TH: 'หุ้นไทย / กองทุนหุ้นไทย / ETF ไทย',
  EQUITY_INTL: 'หุ้นต่างประเทศ / กองทุนหุ้นต่างประเทศ / ETF ต่างประเทศ (รวมความเสี่ยงค่าเงิน)',
  MIXED: 'กองทุนผสม (หุ้น + ตราสารหนี้)',
  BOND: 'กองทุนตราสารหนี้ทั่วไป (ไม่ใช่ระยะสั้น)',
  CASH_LIKE: 'เงินสด เงินฝาก กองทุนตลาดเงิน ตราสารหนี้ระยะสั้น',
  OTHER: 'อสังหา REIT โครงสร้างพื้นฐาน ทองคำ สินค้าโภคภัณฑ์ และอื่น ๆ',
}

export type GoalContextItem = {
  goal: {
    id: string
    label: string | null
    category: string
    target_thb: number
    target_date: ISODate
    months_left: number
    current_thb: number
    progress_pct: number
    verdict: string
    monthly_contribution_thb: number
    monthly_now_thb: number
    contribution_growth_pct: number
    /** the user's own single-rate assumption (the deterministic projection) */
    expected_return_pct: number
    projected_thb: number
    shortfall_date: ISODate | null
    planned_events: { label: string | null; kind: string; date: ISODate; lump_sum_thb: number; monthly_thb: number; instalments_left: number | null; status: string }[]
  }
  funding: {
    kind: 'PORTFOLIO' | 'BUCKET'
    portfolio_ref: string | null
    portfolio_id: string | null
    label: string | null
    /** share of the portfolio that belongs to this goal, % */
    share_pct: number
    value_thb: number
    portfolio_value_thb: number
    /** other goals using the same portfolio — changing its mix changes theirs too */
    shared_with: string[]
    cash_thb: number
    ips_targets: { label: string | null; kind: string; target_pct: number }[]
    holdings: { symbol: string; market: string; name: string; asset_class: string; risk_group: RiskGroup; value_thb: number; weight_pct: number }[]
  }[]
  risk: {
    risk_level: number | null
    risk_cap_vol_pct: number
    confidence_pct: number
    low_chance_pct: number
    source: GoalRiskModel['source']
    mix: { group: RiskGroup; weight_pct: number }[]
    expected_return_pct: number
    vol_pct: number
    bad_year_pct: number
    groups: { group: RiskGroup; return_pct: number; vol_pct: number; assumption: { return_pct: number; vol_pct: number }; history_months: number; history_return_pct: number | null; history_vol_pct: number | null }[]
  } | null
  simulation: {
    success_pct: number
    p10_thb: number
    p50_thb: number
    p90_thb: number
    bad_case_gap_thb: number
    /** base monthly contribution for `risk.confidence_pct` % chance (null = contributions alone cannot) */
    required_monthly_for_confidence_thb: number | null
    event_shortfall_pct: number
    drawdown_p10_pct: number
    over_cap: boolean
  } | null
  mix_options: { growth_pct: number; current: boolean; mix: { group: RiskGroup; weight_pct: number }[]; expected_return_pct: number; vol_pct: number; success_pct: number; p10_thb: number; over_cap: boolean }[]
  requests: { id: string; task: string; created_at: string }[]
}

export type GoalContext = {
  version: 1
  as_of: ISODate
  risk_groups: Record<RiskGroup, string>
  notes: string[]
  goals: GoalContextItem[]
}

const toMixOut = (mix: MixItem[]) => mix.map((m) => ({ group: m.group, weight_pct: r2(m.weightPct) }))

/**
 * Everything Claude needs to propose a plan for a goal. Without `goalId`: every goal with an open
 * review request (empty list = nothing to do).
 */
export async function buildGoalContext(userId: string, goalId?: string | null, opts: { valuation?: Valuation } = {}): Promise<GoalContext> {
  const { goalIdOfRequest, listGoalRequests } = await import('@/server/ai/followups')
  const [valuation, settings, owner, requests] = await Promise.all([
    opts.valuation ?? computeValuation(userId),
    getSettings(userId),
    db.select({ name: user.name }).from(user).where(eq(user.id, userId)),
    listGoalRequests(userId, goalId ? { goalId } : {}),
  ])
  const today = valuation.today
  const names = [owner[0]?.name ?? '', ...(owner[0]?.name ?? '').split(/\s+/).filter((p) => p.length >= 3)]
  const scrub = (s: string | null | undefined) => scrubText(s, names)
  const wanted = goalId ? new Set([goalId]) : new Set(requests.map(goalIdOfRequest).filter((v): v is string => !!v))
  const all = await getGoalSummaries(userId, valuation)
  const goals = all.filter((g) => wanted.has(g.id))
  const models = await getGoalRiskModels(userId, goals, valuation, settings)
  const refs = portfolioRefs(valuation.portfolios)
  const pfIds = [...new Set(goals.flatMap((g) => g.links.filter((l) => l.kind === 'PORTFOLIO').map((l) => l.id)))]
  const policies = await getCurrentPolicies(userId, pfIds)

  return {
    version: 1,
    as_of: today,
    risk_groups: RISK_GROUP_GUIDE,
    notes: [
      'ตัวเลขผลตอบแทน/ความผันผวนเป็นรายปี (%) — risk.groups คือสมมติฐานระยะยาวของแต่ละกลุ่มที่ปรับเข้าหาประวัติจริงของสิ่งที่ถืออยู่แล้ว',
      'simulation ใช้แผนที่ผู้ใช้บันทึกไว้ (เงินเติม เหตุการณ์ การเพิ่มเงินเติมทุกปี) และสัดส่วนตอนนี้; mix_options เปลี่ยนแค่สัดส่วนสินทรัพย์เสี่ยง',
      'over_cap = ความผันผวนเกิน risk_cap_vol_pct (ยอมให้เกินได้ 1 จุด) — แอปถือว่า "เสี่ยงเกินไป" สำหรับเป้าหมายนี้',
    ],
    goals: goals.map((g) => {
      const m = models.get(g.id) ?? null
      const chance = m ? goalChance(g, m, today) : null
      const mixOptions = m
        ? compareMixes(
            {
              flows: planCashFlows({ currentValue: g.currentValueThb, targetAmount: g.targetAmount, targetDate: g.targetDate, today, monthlyContribution: g.monthlyContribution, annualReturnPct: 0, plan: g.plan }),
              base: g.monthlyContribution,
              target: g.targetAmount,
            },
            m.mix,
            assumptionsOf(m.groups),
          )
        : []
      return {
        goal: {
          id: g.id,
          label: scrub(g.name),
          category: g.category,
          target_thb: r2(g.targetAmount),
          target_date: g.targetDate,
          months_left: g.monthsLeft,
          current_thb: r2(g.currentValueThb),
          progress_pct: r2(g.progressPct),
          verdict: g.verdict,
          monthly_contribution_thb: r2(g.monthlyContribution),
          monthly_now_thb: r2(g.monthlyNow),
          contribution_growth_pct: g.plan.contributionGrowthPct,
          expected_return_pct: g.expectedReturnPct,
          projected_thb: r2(g.projectedValueThb),
          shortfall_date: g.shortfallDate,
          planned_events: g.plan.events
            .map((e) => ({ e, timing: eventTiming(e, today) }))
            .filter((x) => x.timing.status !== 'PAST')
            .map(({ e, timing }) => ({
              label: scrub(e.name),
              kind: e.kind,
              date: e.date,
              lump_sum_thb: e.date > today ? r2(e.lumpSum) : 0,
              monthly_thb: r2(e.monthly),
              instalments_left: e.monthly !== 0 ? timing.left : 0,
              status: timing.status,
            })),
        },
        funding: g.links.map((l) => {
          const pf = l.kind === 'PORTFOLIO' ? valuation.portfolios.find((p) => p.id === l.id) : undefined
          const ips = pf ? (policies.get(pf.id)?.targetAllocation ?? []) : []
          return {
            kind: l.kind,
            portfolio_ref: pf ? (refs.get(pf.id) ?? null) : null,
            portfolio_id: pf?.id ?? null,
            label: scrub(l.name),
            share_pct: l.sharePct ?? 100,
            value_thb: r2(l.valueThb),
            portfolio_value_thb: r2(l.portfolioValueThb),
            shared_with: l.sharedWith.map((n) => scrub(n) ?? ''),
            cash_thb: r2(pf?.cashThb ?? 0),
            ips_targets: ips.map((t) => ({ label: scrub(t.label ?? null), kind: t.kind, target_pct: t.targetPct })),
            holdings: (pf?.holdings ?? []).map((h) => ({
              symbol: h.symbol,
              market: h.market,
              name: h.name,
              asset_class: h.assetClass,
              risk_group: riskGroupOf({ assetClass: h.assetClass, market: h.market, currency: h.currency, category: h.sector }),
              value_thb: r2(h.valueThb),
              weight_pct: r2(h.weightPct),
            })),
          }
        }),
        risk: m
          ? {
              risk_level: m.riskLevel,
              risk_cap_vol_pct: m.riskCapPct,
              confidence_pct: m.confidencePct,
              low_chance_pct: m.lowChancePct,
              source: m.source,
              mix: toMixOut(m.mix),
              expected_return_pct: m.returnPct,
              vol_pct: m.volPct,
              bad_year_pct: m.badYearPct,
              groups: m.groups.map((x) => ({
                group: x.group,
                return_pct: x.returnPct,
                vol_pct: x.volPct,
                assumption: { return_pct: x.cma.returnPct, vol_pct: x.cma.volPct },
                history_months: x.hist?.months ?? 0,
                history_return_pct: x.hist?.returnPct ?? null,
                history_vol_pct: x.hist?.volPct ?? null,
              })),
            }
          : null,
        simulation: chance
          ? {
              success_pct: chance.successPct,
              p10_thb: chance.p10Thb,
              p50_thb: chance.p50Thb,
              p90_thb: chance.p90Thb,
              bad_case_gap_thb: chance.badCaseGapThb,
              required_monthly_for_confidence_thb: chance.requiredMonthlyForConfidence,
              event_shortfall_pct: chance.eventShortfallPct,
              drawdown_p10_pct: chance.drawdownP10Pct,
              over_cap: chance.overCap,
            }
          : null,
        mix_options: m
          ? mixOptions.map((o) => ({
              growth_pct: o.growthPct,
              current: o.current,
              mix: toMixOut(o.mix),
              expected_return_pct: o.returnPct,
              vol_pct: o.volPct,
              success_pct: o.successPct,
              p10_thb: Math.round(o.p10),
              over_cap: isOverCap(o.volPct, m.riskCapPct),
            }))
          : [],
        requests: requests.filter((r) => goalIdOfRequest(r) === g.id).map((r) => ({ id: r.id, task: r.task, created_at: r.createdAt })),
      }
    }),
  }
}

/* ───────────────────────────── the review on the goal page ───────────────────────────── */

export type GoalAiRecommendation = {
  id: string
  kind: string
  title: string
  actionItemId: string | null
  status: string | null
  rationale: string | null
}

export type GoalAiReview = {
  reportId: string
  receivedAt: string
  summary: string
  rationale: string | null
  risks: string | null
  steps: string | null
  sources: string[]
  confidence: number | null
  proposedMix: MixItem[] | null
  proposedMonthly: number | null
  proposedTargetDate: ISODate | null
  proposedTarget: number | null
  /** the app's own simulation, before (plan + mix today) and after (Claude's proposal) */
  before: GoalChance & { volPct: number; returnPct: number }
  after: (GoalChance & { volPct: number; returnPct: number }) | null
  riskCapPct: number
  recommendations: GoalAiRecommendation[]
}

/** Reports that carry a review for a goal, newest first. */
async function reviewRows(userId: string, goal: Pick<GoalSummary, 'id'>, limit = 5) {
  return db
    .select({ id: aiReports.id, payload: aiReports.payload, receivedAt: aiReports.receivedAt })
    .from(aiReports)
    .where(and(eq(aiReports.userId, userId), sql`${aiReports.payload} -> 'goal_reviews' @> ${JSON.stringify([{ goal_ref: goal.id }])}::jsonb`))
    .orderBy(desc(aiReports.receivedAt))
    .limit(limit)
}

/**
 * GOAL-10: Claude's newest review of this goal with the app's check of it: the same Monte Carlo
 * on the proposed mix / contribution / date, and whether the proposal stays within the cap.
 */
export async function getGoalAiReview(userId: string, goal: GoalSummary, model: GoalRiskModel | null, today: ISODate): Promise<GoalAiReview | null> {
  const [row] = await reviewRows(userId, goal, 1)
  if (!row) return null
  const list = (row.payload.goal_reviews ?? []) as GoalReviewInput[]
  const review = list.find((r) => r.goal_ref === goal.id)
  if (!review) return null

  const proposedMix = review.proposed_mix?.length ? normalizeMix(review.proposed_mix.filter((m) => RISK_GROUPS.includes(m.group)).map((m) => ({ group: m.group, weightPct: Number(m.weight_pct) || 0 }))) : null
  let before: GoalAiReview['before'] | null = null
  let after: GoalAiReview['after'] = null
  if (model) {
    // one return assumption: the goal's own; a proposed mix moves it by what the model says the mix changes
    const offset = returnOffset(goal, model)
    before = { ...goalChance(goal, model, today), volPct: model.volPct, returnPct: goal.expectedReturnPct }
    const changes = proposedMix?.length || review.monthly_contribution_thb != null || review.target_date || review.target_thb != null
    if (changes) {
      const raw = proposedMix?.length ? portfolioMoments(proposedMix, assumptionsOf(model.groups)) : { returnPct: model.returnPct, volPct: model.volPct }
      const moments = { returnPct: raw.returnPct + offset, volPct: raw.volPct }
      const proposed = {
        ...goal,
        targetDate: review.target_date && review.target_date > today ? review.target_date : goal.targetDate,
        targetAmount: review.target_thb && review.target_thb > 0 ? review.target_thb : goal.targetAmount,
      }
      after = {
        ...goalChance(proposed, model, today, { mix: moments, monthlyContribution: review.monthly_contribution_thb ?? undefined }),
        volPct: moments.volPct,
        returnPct: moments.returnPct,
      }
    }
  }
  if (!before) return null

  const recs = await db
    .select({ id: aiRecommendations.id, kind: aiRecommendations.kind, target: aiRecommendations.target, rationale: aiRecommendations.rationale, actionItemId: aiRecommendations.actionItemId })
    .from(aiRecommendations)
    .where(eq(aiRecommendations.aiReportId, row.id))
    .orderBy(aiRecommendations.position)
  const mine = recs.filter((r) => {
    const ref = (r.target as { goal_ref?: string; goal_id?: string }) ?? {}
    return ref.goal_id === goal.id || ref.goal_ref === goal.id
  })
  const items = mine.length
    ? await db
        .select({ id: actionItems.id, title: actionItems.title, status: actionItems.status })
        .from(actionItems)
        .where(and(eq(actionItems.userId, userId), inArray(actionItems.id, mine.map((r) => r.actionItemId).filter((v): v is string => !!v))))
    : []
  const itemBy = new Map(items.map((i) => [i.id, i]))

  return {
    reportId: row.id,
    receivedAt: row.receivedAt.toISOString(),
    summary: review.summary,
    rationale: review.rationale ?? null,
    risks: review.risks ?? null,
    steps: review.steps ?? null,
    sources: (review.sources ?? []).filter((s) => /^https?:\/\//.test(s)),
    confidence: review.confidence ?? null,
    proposedMix: proposedMix?.length ? proposedMix : null,
    proposedMonthly: review.monthly_contribution_thb ?? null,
    proposedTargetDate: review.target_date ?? null,
    proposedTarget: review.target_thb ?? null,
    before,
    after,
    riskCapPct: model!.riskCapPct,
    recommendations: mine.map((r) => {
      const item = r.actionItemId ? itemBy.get(r.actionItemId) : undefined
      return { id: r.id, kind: r.kind, title: item?.title ?? r.kind, actionItemId: r.actionItemId, status: item?.status ?? null, rationale: r.rationale }
    }),
  }
}

/**
 * Resolves `goal_ref` values (a goal id, or a snapshot ref like "goal-2") to goal ids of this user.
 * Goal reviews must carry the id itself (the raw report is kept as received); a recommendation's
 * snapshot ref is accepted.
 */
export async function resolveGoalRefs(userId: string, refs: string[], valuation?: Valuation): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (refs.length === 0) return out
  const goals = await getGoalSummaries(userId, valuation)
  for (const ref of refs) {
    const byId = goals.find((g) => g.id === ref)
    const bySnapshot = /^goal-(\d+)$/.exec(ref)
    const id = byId?.id ?? (bySnapshot ? goals[Number(bySnapshot[1]) - 1]?.id : undefined)
    if (id) out.set(ref, id)
  }
  return out
}

export type GoalAskState = {
  state: 'IDLE' | 'QUEUED' | 'RUNNING'
  requestedAt: string | null
  /** RUNNER = picked up within minutes · TOKEN = Claude connected some other way · NONE = not connected */
  connection: 'RUNNER' | 'TOKEN' | 'NONE'
}

/** GOAL-10: where the goal's "ขอ AI ช่วยปรับพอร์ต" request stands. */
export async function getGoalAskState(userId: string, goalId: string): Promise<GoalAskState> {
  const [{ listGoalRequests }, { getAiStatus }] = await Promise.all([import('@/server/ai/followups'), import('@/server/ai/status')])
  const [requests, status] = await Promise.all([listGoalRequests(userId, { goalId }), getAiStatus(userId)])
  const request = requests[0] ?? null
  return {
    state: !request ? 'IDLE' : status.running && status.running.startedAt >= request.createdAt ? 'RUNNING' : 'QUEUED',
    requestedAt: request?.createdAt ?? null,
    connection: status.runnerSeen ? 'RUNNER' : status.hasToken ? 'TOKEN' : 'NONE',
  }
}
