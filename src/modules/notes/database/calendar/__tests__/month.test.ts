import { describe, expect, it } from 'vitest'
import { calendarMonth } from '@/domain/note-db'
import {
  agendaDays,
  cardDragId,
  dayDropId,
  dragRange,
  dropValue,
  firstOfMonth,
  monthOf,
  movedDateValue,
  NO_DATE_ID,
  rangeKey,
  rowIdOfDrag,
  shiftMonth,
  splitVisible,
  startOf,
} from '../month'

const key = (k: string, mods: Partial<{ altKey: boolean; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }> = {}) => ({
  key: k,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  ...mods,
})

describe('calendar month helpers', () => {
  it('NOTE-17: month of a date, its first day, and shifting across years', () => {
    expect(monthOf('2026-12-08')).toEqual({ year: 2026, month: 12 })
    expect(firstOfMonth({ year: 2026, month: 3 })).toBe('2026-03-01')
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 })
    expect(shiftMonth({ year: 2026, month: 5 }, -17)).toEqual({ year: 2024, month: 12 })
  })

  it('NOTE-17: dnd ids round-trip', () => {
    expect(rowIdOfDrag(cardDragId('r1'))).toBe('r1')
    expect(rowIdOfDrag(dayDropId('2026-12-01'))).toBeNull()
  })

  it('NOTE-17: a drop on a day sets it, on the no-date list clears it, same day / no target writes nothing', () => {
    expect(dropValue(dayDropId('2026-12-10'), '2026-12-08')).toEqual({ value: '2026-12-10' })
    expect(dropValue(dayDropId('2026-12-08'), '2026-12-08')).toBeNull()
    expect(dropValue(NO_DATE_ID, '2026-12-08')).toEqual({ value: null })
    expect(dropValue(NO_DATE_ID, null)).toBeNull()
    expect(dropValue('x|1', null)).toBeNull()
    expect(dropValue(dayDropId('2026-12-10'), null)).toEqual({ value: '2026-12-10' })
  })

  it('NOTE-17: moving a row keeps a range length, a single date becomes the day, null clears', () => {
    expect(movedDateValue('2026-12-01', '2026-12-05')).toBe('2026-12-05')
    expect(movedDateValue({ start: '2026-12-01', end: '2026-12-03' }, '2026-12-30')).toEqual({ start: '2026-12-30', end: '2027-01-01' })
    expect(movedDateValue({ start: '2026-12-01', end: '2026-12-03' }, null)).toBeNull()
    expect(movedDateValue(undefined, '2026-12-05')).toBe('2026-12-05')
    expect(startOf({ start: '2026-12-01', end: '2026-12-03' })).toBe('2026-12-01')
    expect(startOf('2026-12-09')).toBe('2026-12-09')
    expect(startOf('nope')).toBeNull()
  })

  it('NOTE-17: bar gestures move the whole range or one edge, never past the other edge', () => {
    const r = { start: '2026-12-07', end: '2026-12-09' }
    expect(dragRange('move', r, '2026-12-08', '2026-12-10')).toEqual({ start: '2026-12-09', end: '2026-12-11' })
    expect(dragRange('start', r, '2026-12-07', '2026-12-05')).toEqual({ start: '2026-12-05', end: '2026-12-09' })
    expect(dragRange('start', r, '2026-12-07', '2026-12-12')).toEqual({ start: '2026-12-09', end: '2026-12-09' })
    expect(dragRange('end', r, '2026-12-09', '2026-12-01')).toEqual({ start: '2026-12-07', end: '2026-12-07' })
  })

  it('NOTE-17: Alt+arrows move a focused bar, Alt+Shift+arrows change its end', () => {
    const r = { start: '2026-12-07', end: '2026-12-09' }
    expect(rangeKey(key('ArrowRight', { altKey: true }), r)).toEqual({ start: '2026-12-08', end: '2026-12-10' })
    expect(rangeKey(key('ArrowLeft', { altKey: true }), r)).toEqual({ start: '2026-12-06', end: '2026-12-08' })
    expect(rangeKey(key('ArrowLeft', { altKey: true, shiftKey: true }), r)).toEqual({ start: '2026-12-07', end: '2026-12-08' })
    expect(rangeKey(key('ArrowLeft', { altKey: true, shiftKey: true }), { start: '2026-12-07', end: '2026-12-07' })).toBeNull()
    expect(rangeKey(key('ArrowRight'), r)).toBeNull()
    expect(rangeKey(key('ArrowRight', { altKey: true, ctrlKey: true }), r)).toBeNull()
    expect(rangeKey(key('ArrowUp', { altKey: true }), r)).toBeNull()
  })

  it('NOTE-17: the phone agenda lists the month days with rows, plus today', () => {
    const cols = [
      { id: 'title', type: 'TITLE' as const, config: {} },
      { id: 'd', type: 'DATE' as const, config: {} },
    ]
    const rows = [
      { id: 'a', title: 'A', position: 'a', cells: { d: '2026-12-03' } },
      { id: 'b', title: 'B', position: 'b', cells: { d: { start: '2026-11-30', end: '2026-12-01' } } },
      { id: 'c', title: 'C', position: 'c', cells: { d: '2026-11-30' } },
    ]
    const cal = calendarMonth({ year: 2026, month: 12 }, rows, 'd', [], cols, { today: '2026-12-08' })
    expect(agendaDays(cal.weeks, '2026-12-08').map((d) => d.date)).toEqual(['2026-12-01', '2026-12-03', '2026-12-08'])
    expect(agendaDays(cal.weeks, '2027-01-02').map((d) => d.date)).toEqual(['2026-12-01', '2026-12-03'])
  })

  it('NOTE-17: at most N cards a day, then the count left over', () => {
    expect(splitVisible([1, 2, 3, 4, 5], 3)).toEqual({ shown: [1, 2, 3], more: 2 })
    expect(splitVisible([1], 3)).toEqual({ shown: [1], more: 0 })
  })
})
