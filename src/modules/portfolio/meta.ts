/** Presentation metadata shared by the PORT components (tones, emoji, small pure helpers). */
import { addDays, addMonths, startOfYear, type ISODate } from '@/domain/dates'
import type { Currency, PortfolioType, TransactionType } from '@/domain/enums'
import { PASTEL_NAMES, pastelFor, type PastelName } from '@/theme/tokens'

export const PORTFOLIO_TONE: Record<PortfolioType, PastelName> = {
  US_STOCK: 'sky',
  TH_STOCK: 'mint',
  TAX_FUND: 'butter',
  MUTUAL_FUND: 'lilac',
  SINKING_FUND: 'peach',
  CASH: 'grey',
  OTHER: 'lavender',
}

export const PORTFOLIO_EMOJI: Record<PortfolioType, string> = {
  US_STOCK: '🇺🇸',
  TH_STOCK: '🇹🇭',
  TAX_FUND: '🧾',
  MUTUAL_FUND: '📦',
  SINKING_FUND: '🐷',
  CASH: '💵',
  OTHER: '🗂️',
}

export function portfolioTone(p: { color: string | null; type: PortfolioType; id?: string }): PastelName {
  if (p.color && (PASTEL_NAMES as readonly string[]).includes(p.color)) return p.color as PastelName
  return PORTFOLIO_TONE[p.type] ?? pastelFor(p.id ?? p.type)
}

export const TX_TONE: Record<TransactionType, PastelName> = {
  BUY: 'mint',
  SELL: 'coral',
  DIVIDEND: 'butter',
  INTEREST: 'butter',
  SWITCH_IN: 'lilac',
  SWITCH_OUT: 'lilac',
  DEPOSIT: 'sky',
  WITHDRAW: 'peach',
  FEE: 'grey',
  TAX_WITHHOLDING: 'grey',
  FX_CONVERT: 'lavender',
  SPLIT: 'pink',
  ADJUSTMENT: 'grey',
}

export const unitOf = (currency: Currency) => (currency === 'USD' ? '$' : '฿')

export const RANGES = ['1M', '3M', '6M', 'YTD', '1Y', 'ALL'] as const
export type RangeKey = (typeof RANGES)[number]

/** First date included by a chart range ending at `today`; null = everything. */
export function rangeStart(range: RangeKey, today: ISODate): ISODate | null {
  switch (range) {
    case '1M':
      return addMonths(today, -1)
    case '3M':
      return addMonths(today, -3)
    case '6M':
      return addMonths(today, -6)
    case 'YTD':
      return addDays(startOfYear(today), -1)
    case '1Y':
      return addMonths(today, -12)
    default:
      return null
  }
}

/** Keeps at most `max` points (always the first and last) so long histories stay light to draw. */
export function thin<T>(points: T[], max = 260): T[] {
  if (points.length <= max) return points
  const out: T[] = []
  for (let i = 0; i < max; i++) out.push(points[Math.round((i * (points.length - 1)) / (max - 1))]!)
  return out
}

/** Trims a numeric DB string for inputs: '10.50000000' → '10.5'. */
export function trimNum(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === '') return ''
  const s = String(v)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}
