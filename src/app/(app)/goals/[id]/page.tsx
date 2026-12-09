import { notFound } from 'next/navigation'
import { getLocale, getT } from '@/i18n/server'
import { GoalDetail } from '@/modules/goals/GoalDetail'
import { goalsMessages } from '@/modules/goals/messages'
import { getSettings } from '@/server/core/settings'
import { getValuation } from '@/server/core/valuation'
import { getGoalSummary, listGoalChoices, listLinkCandidates } from '@/server/goals'
import { requireUser } from '@/server/session'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** GOAL-01/02/07/08: one goal — progress ring, projection with planned events and adjustable assumptions, linked portfolios (by share) / buckets. */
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
  return <GoalDetail goal={goal} candidates={candidates} goals={goals} today={valuation.today} birthYear={settings.birthYear} t={t} locale={locale} />
}
