import { ReportList } from '@/modules/ai/ReportList'
import { getAiOverview, listReports } from '@/server/ai/reports'
import { requireUser } from '@/server/session'

export const metadata = { title: 'งานวิจัยจาก AI' }
export const dynamic = 'force-dynamic'

/** AI-04: reports by date with a 3-line summary, recommendation count and unread marker. */
export default async function AiReportsPage() {
  const user = await requireUser()
  const [reports, overview] = await Promise.all([listReports(user.id), getAiOverview(user.id)])
  return <ReportList reports={reports} openAiActions={overview.openAiActions} />
}
