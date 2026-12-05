import type { Locale } from '@/domain/enums'

/** "เมื่อสักครู่ · 5 นาทีที่แล้ว · 3 ชม.ที่แล้ว · เมื่อวาน · 12 พ.ย." — short relative time for lists. */
export function timeAgo(iso: string, locale: Locale, now: number = Date.now()): string {
  const then = new Date(iso).getTime()
  const min = Math.floor((now - then) / 60_000)
  const th = locale === 'th'
  if (!Number.isFinite(min)) return ''
  if (min < 1) return th ? 'เมื่อสักครู่' : 'just now'
  if (min < 60) return th ? `${min} นาทีที่แล้ว` : `${min} min ago`
  const hours = Math.floor(min / 60)
  if (hours < 24) return th ? `${hours} ชม.ที่แล้ว` : `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return th ? 'เมื่อวาน' : 'yesterday'
  if (days < 7) return th ? `${days} วันที่แล้ว` : `${days} days ago`
  const d = new Date(then)
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return new Intl.DateTimeFormat(th ? 'th-TH-u-ca-gregory' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'Asia/Bangkok',
  }).format(d)
}
