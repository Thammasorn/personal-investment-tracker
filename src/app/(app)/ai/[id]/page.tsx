import { notFound } from 'next/navigation'
import AskAiCard from '@/modules/ai/AskAiCard'
import { ReportDetail } from '@/modules/ai/ReportDetail'
import { getReportDetail, markReportRead } from '@/server/ai/reports'
import { AppError } from '@/server/errors'
import { requireUser } from '@/server/session'

export const metadata = { title: 'รายงานจาก AI' }
export const dynamic = 'force-dynamic'

/** AI-04 / AI-12: one report — summary, recommendations with their inbox status, findings, sources, full analysis. */
export default async function AiReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser()
  const { id } = await params
  const report = await getReportDetail(user.id, id).catch((e: unknown) => {
    if (e instanceof AppError && e.code === 'NOT_FOUND') notFound()
    throw e
  })
  if (report.unread) await markReportRead(user.id, id)
  return <ReportDetail report={report} askAi={<AskAiCard scope="REPORT" scopeId={report.id} disclaimer={false} />} />
}
