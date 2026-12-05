/**
 * Review periods (REV-01 / REV-02) — pure date logic, no IO.
 *
 *  weekly   ISO week Mon–Sun, key '2026-W49'. The review window opens on Saturday (the AI weekly
 *           report arrives Saturday morning, Flow C) and the review is due by Sunday evening.
 *  monthly  calendar month, key '2026-12'. Due by the 3rd of the month.
 */
import { addDays, endOfMonth, isoWeekKey, monthKey, toDate, type ISODate } from '@/domain/dates'
import type { ReviewKind } from '@/domain/enums'

export type WizardKind = Extract<ReviewKind, 'WEEKLY' | 'MONTHLY'>

export type ReviewPeriod = {
  kind: WizardKind
  periodKey: string
  start: ISODate
  end: ISODate
  /** first day the review shows as "due" */
  windowStart: ISODate
  /** the review should be done by the end of this day */
  dueDate: ISODate
}

export type ReviewTiming = 'DONE' | 'UPCOMING' | 'DUE' | 'OVERDUE'

/** Monday of the ISO week containing `d`. */
export function mondayOf(d: ISODate): ISODate {
  const dow = (toDate(d).getUTCDay() + 6) % 7 // Mon = 0
  return addDays(d, -dow)
}

export function weeklyPeriod(today: ISODate): ReviewPeriod {
  const start = mondayOf(today)
  const end = addDays(start, 6)
  return { kind: 'WEEKLY', periodKey: isoWeekKey(today), start, end, windowStart: addDays(start, 5), dueDate: end }
}

/** Day of the month the monthly review is due by. */
export const MONTHLY_DUE_DAY = 3

export function monthlyPeriod(today: ISODate): ReviewPeriod {
  const start = `${today.slice(0, 7)}-01`
  return {
    kind: 'MONTHLY',
    periodKey: monthKey(today),
    start,
    end: endOfMonth(today),
    windowStart: start,
    dueDate: `${today.slice(0, 7)}-${String(MONTHLY_DUE_DAY).padStart(2, '0')}`,
  }
}

export function periodFor(kind: WizardKind, today: ISODate): ReviewPeriod {
  return kind === 'WEEKLY' ? weeklyPeriod(today) : monthlyPeriod(today)
}

/** The period a key names ('2026-W49' / '2026-12'), or null when the key is malformed. */
export function periodFromKey(kind: WizardKind, key: string): ReviewPeriod | null {
  if (kind === 'WEEKLY') {
    const m = /^(\d{4})-W(\d{2})$/.exec(key)
    if (!m) return null
    const year = Number(m[1])
    const week = Number(m[2])
    if (week < 1 || week > 53) return null
    const monday = addDays(mondayOf(`${year}-01-04`), (week - 1) * 7)
    const p = weeklyPeriod(monday)
    return p.periodKey === key ? p : null
  }
  const m = /^(\d{4})-(\d{2})$/.exec(key)
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null
  return monthlyPeriod(`${key}-01`)
}

/** Where a period stands on `today`. */
export function timingOf(period: ReviewPeriod, completed: boolean, today: ISODate): ReviewTiming {
  if (completed) return 'DONE'
  if (today > period.dueDate) return 'OVERDUE'
  if (today >= period.windowStart) return 'DUE'
  return 'UPCOMING'
}

/**
 * REVIEW_DUE: raise a reminder on the due day and keep it until the period ends (weekly: on
 * Sunday; monthly: from the 3rd), unless the review was completed.
 */
export function shouldRemind(period: ReviewPeriod, completed: boolean, today: ISODate): boolean {
  return !completed && today >= period.dueDate && today <= period.end
}

export const reviewDedupeKey = (kind: WizardKind, periodKey: string) => `review:${kind.toLowerCase()}:${periodKey}`
