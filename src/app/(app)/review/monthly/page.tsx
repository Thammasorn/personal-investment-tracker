import { MonthlyWizard } from '@/modules/review/MonthlyWizard'
import { getMonthlyReviewData } from '@/server/review'
import { requireUser } from '@/server/session'

/** REV-02: 15-minute monthly review wizard (`?period=2026-12` for a past month). */
export default async function MonthlyReviewPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireUser()
  const { period } = await searchParams
  const data = await getMonthlyReviewData(user.id, typeof period === 'string' ? period : null)
  return <MonthlyWizard key={data.period.periodKey} data={data} />
}
