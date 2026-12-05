import { PerformanceView } from '@/modules/reports/PerformanceView'
import { getPerformanceReport } from '@/server/reports'
import { requireUser } from '@/server/session'

/** RPT-01: TWR and XIRR per portfolio and in total, against the benchmark. */
export default async function PerformanceReportPage() {
  const user = await requireUser()
  const report = await getPerformanceReport(user.id)
  return <PerformanceView report={report} />
}
