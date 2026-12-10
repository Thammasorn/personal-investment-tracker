/** Display formatting. Pure; safe on client and server. */
import type { Currency, Locale } from '@/domain/enums'

/** Intl locale tag: Thai month names with Gregorian (ค.ศ.) years — the app never shows Buddhist-era years. */
export const intlLocale = (locale: Locale) => (locale === 'th' ? 'th-TH-u-ca-gregory' : 'en-US')
const intl = intlLocale

export type MoneyOpts = {
  currency?: Currency
  /** decimals (default 2; 0 when compact) */
  dp?: number
  /** 1.2M / 12.5K style */
  compact?: boolean
  /** always show + for positive numbers */
  sign?: boolean
  /** show the currency symbol/code (default true) */
  symbol?: boolean
}

export function formatMoney(value: number | string | null | undefined, opts: MoneyOpts = {}): string {
  if (value === null || value === undefined || value === '') return '–'
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n)) return '–'
  const { currency = 'THB', compact = false, sign = false, symbol = true } = opts
  const dp = opts.dp ?? (compact ? 1 : 2)
  const body = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: compact ? 0 : dp,
    maximumFractionDigits: dp,
    notation: compact ? 'compact' : 'standard',
  }).format(Math.abs(n))
  const prefix = n < 0 ? '−' : sign && n > 0 ? '+' : ''
  const sym = !symbol ? '' : currency === 'USD' ? '$' : '฿'
  return `${prefix}${sym}${body}`
}

export function formatNumber(value: number | string | null | undefined, dp = 2): string {
  if (value === null || value === undefined || value === '') return '–'
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n)) return '–'
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dp }).format(n)
}

/** Quantity: up to 6 decimals, trailing zeros trimmed. */
export function formatQty(value: number | string | null | undefined): string {
  return formatNumber(value, 6)
}

export function formatPct(value: number | null | undefined, opts: { dp?: number; sign?: boolean } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–'
  const { dp = 2, sign = false } = opts
  const body = Math.abs(value).toFixed(dp)
  const prefix = value < 0 ? '−' : sign && value > 0 ? '+' : ''
  return `${prefix}${body}%`
}

/** 'YYYY-MM-DD' or Date → short human date. Years are always ค.ศ. (2026), also in Thai. */
export function formatDate(
  value: string | Date | null | undefined,
  locale: Locale = 'th',
  style: 'short' | 'medium' | 'long' | 'monthYear' | 'dayMonth' | 'year' = 'medium',
): string {
  if (!value) return '–'
  const d = typeof value === 'string' ? new Date(value.length === 10 ? `${value}T00:00:00+07:00` : value) : value
  if (Number.isNaN(d.getTime())) return '–'
  const base: Intl.DateTimeFormatOptions = { timeZone: 'Asia/Bangkok' }
  const map: Record<string, Intl.DateTimeFormatOptions> = {
    short: { day: 'numeric', month: 'numeric', year: '2-digit' },
    medium: { day: 'numeric', month: 'short', year: 'numeric' },
    long: { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' },
    monthYear: { month: 'short', year: 'numeric' },
    dayMonth: { day: 'numeric', month: 'short' },
    year: { year: 'numeric' },
  }
  return new Intl.DateTimeFormat(intl(locale), { ...base, ...map[style] }).format(d)
}

export function formatDateTime(value: string | Date | null | undefined, locale: Locale = 'th'): string {
  if (!value) return '–'
  const d = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return '–'
  return new Intl.DateTimeFormat(intl(locale), {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

/** "3 วันที่แล้ว" / "in 2 days" style relative day distance from today (Bangkok). */
export function formatRelativeDays(days: number, locale: Locale = 'th'): string {
  const rtf = new Intl.RelativeTimeFormat(intl(locale), { numeric: 'auto' })
  if (Math.abs(days) >= 60) return rtf.format(Math.round(days / 30), 'month')
  return rtf.format(days, 'day')
}

export function signOf(n: number | null | undefined): 'gain' | 'loss' | 'flat' {
  if (!n || Math.abs(n) < 1e-9) return 'flat'
  return n > 0 ? 'gain' : 'loss'
}

/** "พ.ย. 2026" / "Nov 2026" — a month label from 'YYYY-MM' or any 'YYYY-MM-DD' in it (ค.ศ.). */
export function formatMonthLabel(value: string | null | undefined, locale: Locale = 'th', style: 'short' | 'long' = 'short'): string {
  if (!value || !/^\d{4}-\d{2}/.test(value)) return '–'
  const d = new Date(`${value.slice(0, 7)}-01T00:00:00+07:00`)
  if (Number.isNaN(d.getTime())) return '–'
  return new Intl.DateTimeFormat(intl(locale), { timeZone: 'Asia/Bangkok', month: style, year: 'numeric' }).format(d)
}

/**
 * A week as people say it — "สัปดาห์ 30 พ.ย.–6 ธ.ค." / "Week of Nov 30 – Dec 6" — never an ISO week
 * code ("2026-W49"). `end` defaults to start + 6 days; the year is added only when the week spans two.
 * `prefix: false` gives just the range ("30 พ.ย.–6 ธ.ค.").
 */
export function formatWeekLabel(start: string, locale: Locale = 'th', opts: { end?: string; prefix?: boolean } = {}): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return '–'
  const s = new Date(`${start}T00:00:00Z`)
  if (Number.isNaN(s.getTime())) return '–'
  const end = opts.end && /^\d{4}-\d{2}-\d{2}$/.test(opts.end) ? opts.end : new Date(s.getTime() + 6 * 86_400_000).toISOString().slice(0, 10)
  const twoYears = start.slice(0, 4) !== end.slice(0, 4)
  const style = twoYears ? 'medium' : 'dayMonth'
  const range = locale === 'th' ? `${formatDate(start, locale, style)}–${formatDate(end, locale, style)}` : `${formatDate(start, locale, style)} – ${formatDate(end, locale, style)}`
  if (opts.prefix === false) return range
  return locale === 'th' ? `สัปดาห์ ${range}` : `Week of ${range}`
}
