import { notFound } from 'next/navigation'
import { getLocale, getT } from '@/i18n/server'
import { GoalDetail } from '@/modules/goals/GoalDetail'
import { goalsMessages } from '@/modules/goals/messages'
import { getSettings } from '@/server/core/settings'
import { getValuation } from '@/server/core/valuation'
import Stack from '@mui/material/Stack'
import AskAiCard from '@/modules/ai/AskAiCard'
import { GoalAiCard } from '@/modules/goals/GoalAiCard'
import { getGoalAiReview, getGoalAskState, getGoalRiskModel, getGoalSummary, listGoalChoices, listLinkCandidates } from '@/server/goals'
import { requireUser } from '@/server/session'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** GOAL-01/02/07/08/09: one goal — progress ring, projection with planned events and adjustable assumptions, chance of reaching it (Monte Carlo), linked portfolios (by share) / buckets. */
export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const valuation = await getValuation(user.id)
  const [t, locale, goal, candidates, goals, settings] = await Promise.all([
    getT(goalsMessages),
    getLocale(),
    getGoalSummary(user.id, id, valuation),
    listLinkCandidates(user.id, valuation),
    listGoalChoices(user.id),
    getSettings(user.id),
  ])
  if (!goal) notFound()
  const risk = await getGoalRiskModel(user.id, goal, valuation, settings)
  const [review, ask] = await Promise.all([getGoalAiReview(user.id, goal, risk, valuation.today), getGoalAskState(user.id, goal.id)])
  return (
    <GoalDetail
      goal={goal}
      candidates={candidates}
      goals={goals}
      today={valuation.today}
      birthYear={settings.birthYear}
      risk={risk}
      priceAsOf={valuation.priceAsOf}
      aiCard={
        <Stack spacing={2}>
          <GoalAiCard
            goalId={goal.id}
            review={review}
            ask={ask}
            currentMix={risk?.mix ?? null}
            currentMonthly={goal.monthlyContribution}
            currentTargetDate={goal.targetDate}
            thresholds={{ confidencePct: settings.resolvedThresholds.goalConfidencePct, lowChancePct: settings.resolvedThresholds.goalLowChancePct }}
          />
          <AskAiCard scope="GOAL" scopeId={goal.id} />
        </Stack>
      }
      t={t}
      locale={locale}
    />
  )
}
