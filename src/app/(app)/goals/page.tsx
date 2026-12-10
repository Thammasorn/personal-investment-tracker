import { getLocale, getT } from '@/i18n/server'
import { GoalsOverview, type StrategyRow } from '@/modules/goals/GoalsOverview'
import { goalsMessages } from '@/modules/goals/messages'
import { getValuation } from '@/server/core/valuation'
import { getCurrentPolicies, getDriftReports, getGoalSummaries, getPortfolioSplits, listGoalChoices, listLinkCandidates } from '@/server/goals'
import { requireUser } from '@/server/session'

/** GOAL-01/02 goals, GOAL-08 money without a goal + GOAL-03/05 strategy status per portfolio. */
export default async function GoalsPage() {
  const user = await requireUser()
  const valuation = await getValuation(user.id)
  const [t, locale, goals, drifts, policies, splits, goalChoices, candidates] = await Promise.all([
    getT(goalsMessages),
    getLocale(),
    getGoalSummaries(user.id, valuation),
    getDriftReports(user.id, valuation),
    getCurrentPolicies(user.id),
    getPortfolioSplits(user.id, valuation),
    listGoalChoices(user.id),
    listLinkCandidates(user.id, valuation),
  ])
  const unassigned = [...splits.values()].filter((s) => !s.bucketBacked && s.unassignedThb > 0)
  const strategies: StrategyRow[] = valuation.portfolios
    .filter((p) => p.type !== 'SINKING_FUND' && p.type !== 'CASH')
    .map((p) => ({ portfolio: p, policy: policies.get(p.id) ?? null, drift: drifts.find((d) => d.portfolioId === p.id) ?? null }))
  return <GoalsOverview goals={goals} strategies={strategies} unassigned={unassigned} goalChoices={goalChoices} candidates={candidates} t={t} locale={locale} />
}
