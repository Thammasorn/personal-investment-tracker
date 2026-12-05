import { WeeklyWizard } from '@/modules/review/WeeklyWizard'
import { getWeeklyReviewData } from '@/server/review'
import { requireUser } from '@/server/session'

/** REV-01: 5-minute weekly review wizard (`?period=2026-W49` for a past week). */
export default async function WeeklyReviewPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireUser()
  const { period } = await searchParams
  const data = await getWeeklyReviewData(user.id, typeof period === 'string' ? period : null)
  return <WeeklyWizard key={data.period.periodKey} data={data} />
}
