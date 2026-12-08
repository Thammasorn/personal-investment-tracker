/**
 * Pure helpers of the database calendar view (NOTE-17): month navigation, what a drop / a bar gesture / a bar key
 * writes, and the phone agenda. No React — unit tested in ./__tests__.
 */
import { addDays, diffDays } from '@/domain/dates'
import { dateSpanOf, isDateRangeValue, resizeDateRange, shiftDateRange, type CalendarDay } from '@/domain/note-db'
import type { DateRangeValue, DbRowModel, ISODate } from '@/domain/note-db/types'

export interface YearMonth {
  year: number
  /** 1–12 */
  month: number
}

/** The month a date is in. */
export function monthOf(d: ISODate): YearMonth {
  return { year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)) }
}

/** The 1st of the month as an ISO date. */
export function firstOfMonth(m: YearMonth): ISODate {
  return `${String(m.year).padStart(4, '0')}-${String(m.month).padStart(2, '0')}-01`
}

/** `by` months later (negative = earlier). */
export function shiftMonth(m: YearMonth, by: number): YearMonth {
  const i = m.year * 12 + (m.month - 1) + by
  const year = Math.floor(i / 12)
  return { year, month: i - year * 12 + 1 }
}

/** dnd ids: a day `d|<date>`, the "ไม่มีวันที่" list, a card `c|<rowId>`. */
export const NO_DATE_ID = 'n'
export const dayDropId = (d: ISODate): string => `d|${d}`
export const cardDragId = (rowId: string): string => `c|${rowId}`
export function rowIdOfDrag(id: string): string | null {
  return id.startsWith('c|') ? id.slice(2) : null
}

/**
 * The start date a drop on `overId` gives (`d|<date>` → that day, the no-date list → null); null = nothing to write
 * (same day, already without a date, or not a drop target).
 */
export function dropValue(overId: string, current: ISODate | null): { value: ISODate | null } | null {
  if (overId === NO_DATE_ID) return current === null ? null : { value: null }
  if (!overId.startsWith('d|')) return null
  const date = overId.slice(2)
  return date === current ? null : { value: date }
}

/**
 * The new DATE cell when a row moves to start on `to`: a single date becomes `to`, a range keeps its length;
 * `to = null` clears the date.
 */
export function movedDateValue(current: unknown, to: ISODate | null): ISODate | DateRangeValue | null {
  if (to === null) return null
  if (isDateRangeValue(current)) return shiftDateRange(current, diffDays(current.start, to))
  return to
}

/** The first day of a DATE cell (a single date = itself), null without a valid date. */
export function startOf(value: unknown): ISODate | null {
  return dateSpanOf(value)?.start ?? null
}

/**
 * The range a bar gesture produces: `move` shifts the whole range by the days between the grabbed day and the day
 * under the pointer (length kept); `start` / `end` move that edge to the day (never past the other edge).
 */
export function dragRange(mode: 'move' | 'start' | 'end', orig: DateRangeValue, grab: ISODate, over: ISODate): DateRangeValue {
  return mode === 'move' ? shiftDateRange(orig, diffDays(grab, over)) : resizeDateRange(orig, mode, over)
}

/** Keyboard on a focused bar: Alt+←/→ moves the range a day, Alt+Shift+←/→ moves its end; anything else → null. */
export function rangeKey(
  e: { key: string; altKey: boolean; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean },
  r: DateRangeValue,
): DateRangeValue | null {
  if (!e.altKey || e.metaKey || e.ctrlKey) return null
  const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
  if (by === 0) return null
  if (!e.shiftKey) return shiftDateRange(r, by)
  const next = resizeDateRange(r, 'end', addDays(r.end, by))
  return next.end === r.end ? null : next
}

/** Phone agenda: the month's days that have rows (cards or ranges), plus today when it is in the month. */
export function agendaDays<R extends DbRowModel>(weeks: readonly (readonly CalendarDay<R>[])[], today: ISODate): CalendarDay<R>[] {
  return weeks.flat().filter((d) => d.inMonth && (d.rows.length + d.rangeRows.length > 0 || d.date === today))
}

/** At most `max` items, then how many are left over ("+N เพิ่มเติม"). */
export function splitVisible<T>(items: readonly T[], max: number): { shown: T[]; more: number } {
  return { shown: items.slice(0, max), more: Math.max(0, items.length - max) }
}
