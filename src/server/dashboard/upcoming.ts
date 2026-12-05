/**
 * DASH-05 "upcoming 14 days" — pure builder (no IO). Inputs are plain rows loaded by
 * `getDashboard`; the output is language-neutral so the UI words it per locale.
 */
import { addDays, addMonths, diffDays, endOfMonth, minDate, startOfMonth, type ISODate } from '@/domain/dates'
import type { Currency } from '@/domain/enums'
import { D } from '@/domain/money'

export type UpcomingKind =
  /** last day to hold a stock to receive its dividend */
  | 'XD'
  /** dividend cash arrives */
  | 'DIVIDEND_PAY'
  /** a sinking-fund bucket must be paid out */
  | 'BUCKET_DUE'
  /** monthly top-up of a bucket */
  | 'BUCKET_CONTRIBUTION'
  /** planned thesis review (WATCH-01) */
  | 'THESIS_REVIEW'
  /** monthly DCA day from the IPS (GOAL-03) */
  | 'DCA'

export type UpcomingEvent = {
  id: string
  kind: UpcomingKind
  date: ISODate
  /** 0 = today */
  daysLeft: number
  /** symbol / bucket name / portfolio name */
  name: string
  /** expected money involved (dividend estimate, bucket target, contribution, DCA) */
  amount: number | null
  currency: Currency
  entity: { type: 'INSTRUMENT' | 'BUCKET' | 'PORTFOLIO'; id: string }
}

export type UpcomingInput = {
  today: ISODate
  /** window length in days, inclusive of today (default 14) */
  days?: number
  dividends: {
    instrumentId: string
    symbol: string
    xdDate: ISODate
    payDate: ISODate | null
    amountPerUnit: number | string
    currency: Currency
    /** units held today */
    quantity: number
  }[]
  buckets: {
    id: string
    name: string
    dueDate: ISODate
    targetAmount: number | string
    monthlyContribution: number | string
    contributionDay: number
  }[]
  theses: { instrumentId: string; symbol: string; nextReviewDate: ISODate | null }[]
  policies: { portfolioId: string; portfolioName: string; monthlyDca: number | string | null; dcaDay: number | null }[]
}

/** Next date on/after `from` that falls on day-of-month `day` (clamped to the month's length). */
export function nextMonthlyDate(from: ISODate, day: number): ISODate {
  const d = Math.max(1, Math.min(31, Math.round(day)))
  const inMonth = (monthStart: ISODate) => minDate(addDays(monthStart, d - 1), endOfMonth(monthStart))
  const thisMonth = inMonth(startOfMonth(from))
  return thisMonth >= from ? thisMonth : inMonth(addMonths(startOfMonth(from), 1))
}

const ORDER: Record<UpcomingKind, number> = {
  BUCKET_DUE: 0,
  XD: 1,
  DIVIDEND_PAY: 2,
  BUCKET_CONTRIBUTION: 3,
  DCA: 4,
  THESIS_REVIEW: 5,
}

export function buildUpcoming(input: UpcomingInput): UpcomingEvent[] {
  const { today } = input
  const until = addDays(today, input.days ?? 14)
  const inWindow = (d: ISODate | null | undefined): d is ISODate => !!d && d >= today && d <= until
  const out: UpcomingEvent[] = []
  const push = (e: Omit<UpcomingEvent, 'daysLeft'>) => out.push({ ...e, daysLeft: diffDays(today, e.date) })

  for (const d of input.dividends) {
    if (d.quantity <= 0) continue
    const est = D(d.amountPerUnit).times(d.quantity).toDecimalPlaces(2).toNumber()
    const base = { name: d.symbol, amount: est > 0 ? est : null, currency: d.currency, entity: { type: 'INSTRUMENT' as const, id: d.instrumentId } }
    if (inWindow(d.xdDate)) push({ id: `xd:${d.instrumentId}:${d.xdDate}`, kind: 'XD', date: d.xdDate, ...base })
    if (inWindow(d.payDate)) push({ id: `pay:${d.instrumentId}:${d.payDate}`, kind: 'DIVIDEND_PAY', date: d.payDate, ...base })
  }

  for (const b of input.buckets) {
    const entity = { type: 'BUCKET' as const, id: b.id }
    if (inWindow(b.dueDate)) {
      push({ id: `due:${b.id}:${b.dueDate}`, kind: 'BUCKET_DUE', date: b.dueDate, name: b.name, amount: D(b.targetAmount).toNumber(), currency: 'THB', entity })
    }
    const monthly = D(b.monthlyContribution)
    if (monthly.gt(0)) {
      const next = nextMonthlyDate(today, b.contributionDay)
      // no more top-ups once the bucket has been paid out
      if (inWindow(next) && next <= b.dueDate) {
        push({ id: `contrib:${b.id}:${next}`, kind: 'BUCKET_CONTRIBUTION', date: next, name: b.name, amount: monthly.toNumber(), currency: 'THB', entity })
      }
    }
  }

  for (const t of input.theses) {
    if (inWindow(t.nextReviewDate)) {
      push({
        id: `thesis:${t.instrumentId}:${t.nextReviewDate}`,
        kind: 'THESIS_REVIEW',
        date: t.nextReviewDate,
        name: t.symbol,
        amount: null,
        currency: 'THB',
        entity: { type: 'INSTRUMENT', id: t.instrumentId },
      })
    }
  }

  for (const p of input.policies) {
    if (!p.dcaDay || p.monthlyDca === null) continue
    const monthly = D(p.monthlyDca)
    if (monthly.lte(0)) continue
    const next = nextMonthlyDate(today, p.dcaDay)
    if (inWindow(next)) {
      push({
        id: `dca:${p.portfolioId}:${next}`,
        kind: 'DCA',
        date: next,
        name: p.portfolioName,
        amount: monthly.toNumber(),
        currency: 'THB',
        entity: { type: 'PORTFOLIO', id: p.portfolioId },
      })
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name))
}
