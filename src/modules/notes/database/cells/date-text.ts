/** Date texts of the database cells (NOTE-17): what a typed date edit starts from and how a DATE value reads. */
import type { DateRangeValue } from '@/domain/note-db/types'
import type { Locale } from '@/domain/enums'
import { formatDate } from '@/lib/format'

/** `D/M/YYYY` of an ISO date — Thai uses the Buddhist year (parseDateInput reads a year ≥ 2400 as พ.ศ.). */
export function dateEditText(iso: string, locale: Locale): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return `${d}/${m}/${locale === 'th' ? y + 543 : y}`
}

/** A DATE value for reading: "5 ธ.ค. 2569", a range "3 ธ.ค. 2569 – 7 ธ.ค. 2569". */
export function dateDisplayText(v: string | DateRangeValue, locale: Locale): string {
  if (typeof v === 'string') return formatDate(v, locale, 'medium')
  if (v.start === v.end) return formatDate(v.start, locale, 'medium')
  return `${formatDate(v.start, locale, 'medium')} – ${formatDate(v.end, locale, 'medium')}`
}
