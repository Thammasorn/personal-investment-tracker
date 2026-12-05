import { todayBkk } from '@/domain/dates'
import { parseYear } from '@/modules/reports/params'
import { TaxReportView } from '@/modules/reports/TaxReportView'
import { getTaxReport } from '@/server/reports'
import { requireUser } from '@/server/session'

/** RPT-03: printable tax-saving summary for one tax year (`?year=`). */
export default async function TaxReportPage({ searchParams }: { searchParams: Promise<{ year?: string | string[] }> }) {
  const user = await requireUser()
  const today = todayBkk()
  const year = parseYear((await searchParams).year, Number(today.slice(0, 4)))
  const report = await getTaxReport(user.id, year, today)
  return <TaxReportView report={report} />
}
