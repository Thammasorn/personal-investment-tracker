/**
 * GOALS & STRATEGY — public server contract of the GOAL module (GOAL-01…06, ALERT-05).
 *
 * For other modules (AI snapshot, dashboard, review wizard):
 *
 *   getGoalSummaries(userId, valuation?) → GoalSummary[]
 *       every active goal: target, current value (linked portfolios + buckets), progress %,
 *       projected value on the target date, verdict (ACHIEVED | ON_TRACK | AT_RISK | BEHIND |
 *       OVERDUE), required monthly contribution, links. The projection follows the goal's `plan`
 *       (GOAL-07: dated events, yearly step-up) month by month.
 *
 *   getPortfolioSplits(userId, valuation?) → Map<portfolioId, PortfolioSplit>      (GOAL-08)
 *       one portfolio can serve several goals: each goal owns a share (%), slices move with the
 *       market and with every deposit / withdrawal; `setPortfolioSplit` replaces the split,
 *       `getUnassignedMoney` is what no goal owns yet. A bucket's portfolio is never split.
 *
 *   getDriftReports(userId, valuation?) → DriftReportView[]
 *       one per portfolio with a live IPS: actual vs target per item ("อื่น ๆ" = untargeted
 *       remainder), out-of-band flags (BR-03), the rebalance plan (THB + units, with and
 *       without DCA-first), drawdown vs the IPS limit. Check `hasTargets` first.
 *
 *   getGoalRiskModels(userId, goals, valuation, settings?) → Map<goalId, GoalRiskModel>
 *       GOAL-09 (proposed): the risk groups the linked money sits in, each group's return /
 *       volatility (assumption nudged toward the holdings' history), the mix's moments and the
 *       "not too risky" volatility cap. `goalChance(goal, model, today)` runs the Monte Carlo.
 *
 *   getPolicy / getCurrentPolicies / listPolicyVersions / savePolicy   IPS (GOAL-03/06)
 *
 *   planRebalanceLegs / draftRebalance / onAcceptRebalanceAction
 *       the plan's instrument rows as PENDING_CONFIRM drafts (BR-08) — used by the inbox accept
 *       hook, the strategy page and the AI accept flow.
 *
 * `valuation` is optional everywhere: pages rely on the request-memoised `getValuation`,
 * jobs / tests pass the one they already computed. All numbers in the views are display
 * numbers (rounded) — THB unless a field says otherwise. `monthlyDca` of an IPS is THB.
 *
 * Action items raised by `./rules` (dedupe keys): `drift:<portfolioId>:<YYYY-MM>` (REBALANCE,
 * payload.plan = PlanView), `drawdown:<portfolioId>:<YYYY-MM>` (DRAWDOWN, CRITICAL),
 * `dca:<portfolioId>:<YYYY-MM>` (DCA_DUE), `goal-event:<goalId>:<eventId>:<start|end>:<date>`
 * (GOAL_EVENT — a planned event of a goal is within 30 days; `evaluateGoalEvents` re-checks only
 * these, without a valuation), `goal-split:<portfolioId>:<date>` (GOAL_SPLIT_REVIEW, INFO — money
 * left a portfolio shared by several goals; payload has the outflow and the current shares),
 * `goal-chance:<goalId>:<YYYY-MM>` (GOAL_LOW_CHANCE — the Monte Carlo
 * chance is below `goalLowChancePct`, or the money swings more than the goal's cap).
 */
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { evaluate } from './rules'

export * from './goals'
export * from './allocations'
export * from './policy'
export * from './drift'
export * from './rebalance-drafts'
export * from './risk'
export * from './ai-contract'
export { describePlan, evaluateGoalEvents } from './rules'

/** Re-evaluates the GOAL rules right away (after an IPS change) instead of waiting for the daily job. */
export async function runGoalRules(userId: string): Promise<void> {
  const [valuation, settings] = await Promise.all([computeValuation(userId), getSettings(userId)])
  await evaluate({ userId, today: valuation.today, valuation, settings })
}
