import { todayBkk } from '@/domain/dates'
import { DividendsView } from '@/modules/reports/DividendsView'
import { parseYear } from '@/modules/reports/params'
import { getDividendReport } from '@/server/reports'
import { requireUser } from '@/server/session'

/** RPT-02: dividends by month / year / holding, withholding tax and yield on cost. */
export default async function DividendReportPage({ searchParams }: { searchParams: Promise<{ year?: string | string[] }> }) {
  const user = await requireUser()
  const year = parseYear((await searchParams).year, Number(todayBkk().slice(0, 4)))
  const report = await getDividendReport(user.id, year)
  return <DividendsView report={report} />
}
