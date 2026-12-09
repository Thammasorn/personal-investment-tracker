/** Date texts of the database cells (NOTE-17): what a typed date edit starts from and how a DATE value reads. */
import type { DateRangeValue } from '@/domain/note-db/types'
import type { Locale } from '@/domain/enums'
import { formatDate } from '@/lib/format'

/** `D/M/YYYY` of an ISO date, year in ค.ศ. (parseDateInput still accepts a typed พ.ศ. year ≥ 2400). */
export function dateEditText(iso: string, locale: Locale): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return `${d}/${m}/${y}`
}

/** A DATE value for reading: "5 ธ.ค. 2026", a range "3 ธ.ค. 2026 – 7 ธ.ค. 2026". */
export function dateDisplayText(v: string | DateRangeValue, locale: Locale): string {
  if (typeof v === 'string') return formatDate(v, locale, 'medium')
  if (v.start === v.end) return formatDate(v.start, locale, 'medium')
  return `${formatDate(v.start, locale, 'medium')} – ${formatDate(v.end, locale, 'medium')}`
}
