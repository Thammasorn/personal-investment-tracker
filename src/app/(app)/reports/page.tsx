import { todayBkk } from '@/domain/dates'
import { ReportsHub } from '@/modules/reports/ReportsHub'
import { getDividendReport, getPerformanceReport, getTaxReport } from '@/server/reports'
import { requireUser } from '@/server/session'

async function safe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p
  } catch (err) {
    console.warn('[reports] hub card unavailable', err)
    return null
  }
}

/** Reports hub: RPT-01 / RPT-02 / RPT-03 with one headline number each, plus the RPT-04 export. */
export default async function ReportsPage() {
  const user = await requireUser()
  const today = todayBkk()
  const year = Number(today.slice(0, 4))
  const [perf, div, tax] = await Promise.all([
    safe(getPerformanceReport(user.id)),
    safe(getDividendReport(user.id, year)),
    safe(getTaxReport(user.id, year, today)),
  ])
  return (
    <ReportsHub
      data={{
        year,
        ytdTwrPct: perf?.total.periods.YTD.twrPct ?? null,
        dividendsNetThisYear: div?.totals.net ?? null,
        taxSaved: tax?.available ? tax.savedSoFar : null,
      }}
    />
  )
}
