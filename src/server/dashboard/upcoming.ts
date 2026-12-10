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
  /** economic release / central-bank decision, from the latest Claude report */
  | 'MACRO'
  /** results date of a company — from the market-data source (MKT-05), else from the latest Claude report */
  | 'EARNINGS'
  /** something Claude (or the user) scheduled for a future research run (AI-15) */
  | 'AI_FOLLOW_UP'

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
  entity: { type: 'INSTRUMENT' | 'BUCKET' | 'PORTFOLIO' | 'AI_REPORT' | 'AI_FOLLOW_UP'; id: string }
  /** Bangkok time "HH:mm" (MACRO / EARNINGS, when known) */
  time?: string | null
  /** one line from Claude: why it matters (MACRO / EARNINGS) */
  detail?: string | null
  /** the row (or its detail) comes from Claude — the screen shows the AI disclaimer (AI-08) */
  fromAi?: boolean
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
  /** `upcoming_events` of the latest Claude report that has any; LOW importance is skipped */
  marketEvents?: {
    reportId: string
    events: {
      kind: 'MACRO' | 'EARNINGS'
      date: ISODate
      time?: string | null
      /** already worded for display: macro title or company symbol */
      name: string
      importance?: 'HIGH' | 'MEDIUM' | 'LOW'
      note?: string | null
      /** EARNINGS of an instrument known to the app */
      instrumentId?: string | null
    }[]
  } | null
  /**
   * Next scheduled earnings release of held companies, from the market-data source (MKT-05).
   * Authoritative: Claude's earnings rows for these instruments are dropped (its note is kept).
   */
  earnings?: { instrumentId: string; symbol: string; date: ISODate }[]
  /** AI-15: open follow-ups (what the AI will check on that day) */
  followUps?: { id: string; dueDate: ISODate; task: string; symbol: string | null; instrumentId: string | null }[]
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
  EARNINGS: 6,
  MACRO: 7,
  AI_FOLLOW_UP: 8,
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

  // instrument → its sourced row in this window (null: the date is known but outside it)
  const sourced = new Map<string, UpcomingEvent | null>()
  for (const e of input.earnings ?? []) {
    if (sourced.has(e.instrumentId)) continue
    if (!inWindow(e.date)) {
      sourced.set(e.instrumentId, null)
      continue
    }
    push({ id: `earn:${e.symbol}:${e.date}`, kind: 'EARNINGS', date: e.date, name: e.symbol, amount: null, currency: 'THB', entity: { type: 'INSTRUMENT', id: e.instrumentId } })
    sourced.set(e.instrumentId, out[out.length - 1]!)
  }

  const market = input.marketEvents
  const seen = new Set<string>()
  for (const e of market?.events ?? []) {
    if (e.kind === 'EARNINGS' && e.instrumentId && sourced.has(e.instrumentId)) {
      // the data source's date wins; Claude's note still says why it matters
      const row = sourced.get(e.instrumentId)
      if (row && e.note && !row.detail) Object.assign(row, { detail: e.note, time: row.time ?? e.time ?? null, fromAi: true })
      continue
    }
    if (e.importance === 'LOW' || !inWindow(e.date) || !e.name) continue
    const id = `${e.kind === 'MACRO' ? 'macro' : 'earn'}:${e.name}:${e.date}`
    if (seen.has(id)) continue
    seen.add(id)
    push({
      fromAi: true,
      id,
      kind: e.kind,
      date: e.date,
      name: e.name,
      amount: null,
      currency: 'THB',
      entity: e.instrumentId ? { type: 'INSTRUMENT', id: e.instrumentId } : { type: 'AI_REPORT', id: market!.reportId },
      time: e.time ?? null,
      detail: e.note ?? null,
    })
  }

  for (const f of input.followUps ?? []) {
    if (!inWindow(f.dueDate)) continue
    push({
      id: `followup:${f.id}`,
      kind: 'AI_FOLLOW_UP',
      date: f.dueDate,
      name: f.symbol ?? 'AI',
      amount: null,
      currency: 'THB',
      entity: f.instrumentId ? { type: 'INSTRUMENT', id: f.instrumentId } : { type: 'AI_FOLLOW_UP', id: f.id },
      detail: f.task,
      fromAi: true,
    })
  }

  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind] || (a.time ?? '').localeCompare(b.time ?? '') || a.name.localeCompare(b.name),
  )
}
