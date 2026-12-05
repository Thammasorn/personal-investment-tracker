/**
 * Calendar-date helpers. Business dates are plain 'YYYY-MM-DD' strings in Asia/Bangkok
 * (NFR-06); all arithmetic is done in UTC on the date part so there is no DST drift.
 */
export type ISODate = string // 'YYYY-MM-DD'

export const BANGKOK_TZ = 'Asia/Bangkok'

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: BANGKOK_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Today's business date in Bangkok. */
export function todayBkk(now: Date = new Date()): ISODate {
  return fmt.format(now)
}

export function toDate(d: ISODate): Date {
  return new Date(`${d}T00:00:00Z`)
}

export function fromDate(d: Date): ISODate {
  return d.toISOString().slice(0, 10)
}

export function addDays(d: ISODate, n: number): ISODate {
  const dt = toDate(d)
  dt.setUTCDate(dt.getUTCDate() + n)
  return fromDate(dt)
}

/** Adds calendar months, clamping the day (Jan 31 + 1 month → Feb 28/29). */
export function addMonths(d: ISODate, n: number): ISODate {
  const dt = toDate(d)
  const day = dt.getUTCDate()
  dt.setUTCDate(1)
  dt.setUTCMonth(dt.getUTCMonth() + n)
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate()
  dt.setUTCDate(Math.min(day, last))
  return fromDate(dt)
}

export function addYears(d: ISODate, n: number): ISODate {
  return addMonths(d, n * 12)
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000)
}

/** Whole calendar months from a to b (b ≥ a), e.g. 2026-01-31 → 2026-02-28 = 0, → 2026-03-01 = 1. */
export function diffMonths(a: ISODate, b: ISODate): number {
  const da = toDate(a)
  const dbb = toDate(b)
  let months = (dbb.getUTCFullYear() - da.getUTCFullYear()) * 12 + (dbb.getUTCMonth() - da.getUTCMonth())
  if (dbb.getUTCDate() < da.getUTCDate()) months -= 1
  return months
}

/** Fractional months between two dates (30.4375-day month) — used by the sinking-fund ladder. */
export function monthsBetween(a: ISODate, b: ISODate): number {
  return diffDays(a, b) / 30.4375
}

export function startOfMonth(d: ISODate): ISODate {
  return `${d.slice(0, 7)}-01`
}
export function endOfMonth(d: ISODate): ISODate {
  return addDays(addMonths(startOfMonth(d), 1), -1)
}
export function startOfYear(d: ISODate): ISODate {
  return `${d.slice(0, 4)}-01-01`
}
export function yearOf(d: ISODate): number {
  return Number(d.slice(0, 4))
}
export function monthKey(d: ISODate): string {
  return d.slice(0, 7)
}

/** Inclusive list of dates from a to b. */
export function eachDay(a: ISODate, b: ISODate): ISODate[] {
  const out: ISODate[] = []
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d)
  return out
}

/** ISO-8601 week key, e.g. '2026-W49'. */
export function isoWeekKey(d: ISODate): string {
  const dt = toDate(d)
  const dayNum = (dt.getUTCDay() + 6) % 7 // Mon=0
  dt.setUTCDate(dt.getUTCDate() - dayNum + 3) // Thursday of this week
  const firstThursday = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4))
  const week =
    1 +
    Math.round(
      ((dt.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7,
    )
  return `${dt.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

export function isValidISODate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const dt = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(dt.getTime()) && fromDate(dt) === s
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a >= b ? a : b
}
export function minDate(a: ISODate, b: ISODate): ISODate {
  return a <= b ? a : b
}
