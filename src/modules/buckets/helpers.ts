/** Small presentation helpers shared by the bucket components. Pure. */
import type { Locale, PortfolioStatus } from '@/domain/enums'
import { formatMoney } from '@/lib/format'
import type { BucketSummary } from '@/server/buckets/types'
import type { PastelName } from '@/theme/tokens'
import type { BucketT } from './messages'

export const baht0 = (n: number) => formatMoney(n, { dp: 0 })

/** "อีก 15 วัน" / "อีก 11 เดือน" / "เลยกำหนด 3 วัน". */
export function dueIn(t: BucketT, b: Pick<BucketSummary, 'daysLeft' | 'monthsLeft'>): string {
  if (b.daysLeft < 0) return t.overdueDays(-b.daysLeft)
  if (b.daysLeft === 0) return t.dueToday
  if (b.monthsLeft < 2) return t.inDays(b.daysLeft)
  return t.inMonths(b.monthsLeft)
}

export function rungRange(t: BucketT, r: { minMonths: number; maxMonths: number | null }): string {
  if (r.maxMonths === null) return t.rungGt(r.minMonths)
  if (r.minMonths === 0) return t.rungLt(r.maxMonths)
  return t.rungBetween(r.minMonths, r.maxMonths)
}

/** One short label + tone that answers "is it enough / do I have to act?". */
export function statusOf(t: BucketT, b: BucketSummary): { status: PortfolioStatus; label: string; tone: PastelName } {
  if (b.overdue) return { status: 'RED', label: t.statusOverdue, tone: 'coral' }
  if (b.glide.severity === 'CRITICAL') return { status: 'RED', label: t.statusMove, tone: 'coral' }
  if (!b.onTrack) return { status: b.status === 'RED' ? 'RED' : 'YELLOW', label: t.shortChip, tone: b.status === 'RED' ? 'coral' : 'butter' }
  if (b.glide.severity === 'NORMAL') return { status: 'YELLOW', label: t.statusMove, tone: 'butter' }
  if (b.contributionOverdue) return { status: 'YELLOW', label: t.statusConfirm, tone: 'butter' }
  return { status: 'GREEN', label: t.onTrack, tone: 'mint' }
}

export const purposeTone = (purpose: BucketSummary['purpose']): PastelName => (purpose === 'TAX_FUND' ? 'mint' : purpose === 'INSURANCE' ? 'pink' : 'lavender')

export const defaultIcon = (purpose: BucketSummary['purpose']): string => (purpose === 'TAX_FUND' ? '🌿' : purpose === 'INSURANCE' ? '🛡️' : '🪣')

export const monthLabel = (month: string, locale: Locale): string =>
  new Intl.DateTimeFormat(locale === 'th' ? 'th-TH' : 'en-US', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))
