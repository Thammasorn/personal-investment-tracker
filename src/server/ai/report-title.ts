import { REPORT_TYPE_LABEL } from '@/domain/ai-report'
import type { ISODate } from '@/domain/dates'
import type { AiReportType } from '@/domain/enums'
import { formatDate } from '@/lib/format'

/** "รายงานประจำสัปดาห์ 1 ธ.ค. – 7 ธ.ค. 2026" (ค.ศ., via @/lib/format) — the name of a report in lists, notes and links. */
export function reportTitle(type: AiReportType, periodStart: string | null, periodEnd: string | null, received: ISODate): string {
  const label = REPORT_TYPE_LABEL[type].th
  if (periodStart && periodEnd && periodStart !== periodEnd) {
    return `${label} ${formatDate(periodStart, 'th', 'dayMonth')} – ${formatDate(periodEnd, 'th')}`
  }
  return `${label} ${formatDate(periodEnd ?? periodStart ?? received, 'th')}`
}
