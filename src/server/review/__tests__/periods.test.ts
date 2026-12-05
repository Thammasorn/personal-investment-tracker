import { describe, expect, it } from 'vitest'
import { mondayOf, monthlyPeriod, periodFor, periodFromKey, reviewDedupeKey, shouldRemind, timingOf, weeklyPeriod } from '../periods'
import { parseState } from '../state'

describe('review periods (REV-01 / REV-02)', () => {
  it('REV-01: the weekly period is the ISO week, due on Sunday, window opens Saturday', () => {
    const p = weeklyPeriod('2026-12-02') // Wednesday
    expect(p).toMatchObject({
      kind: 'WEEKLY',
      periodKey: '2026-W49',
      start: '2026-11-30',
      end: '2026-12-06',
      windowStart: '2026-12-05',
      dueDate: '2026-12-06',
    })
    expect(mondayOf('2026-12-06')).toBe('2026-11-30') // Sunday belongs to the week before Monday
    expect(mondayOf('2026-11-30')).toBe('2026-11-30')
  })

  it('REV-02: the monthly period is the calendar month, due by the 3rd', () => {
    expect(monthlyPeriod('2026-02-17')).toMatchObject({
      periodKey: '2026-02',
      start: '2026-02-01',
      end: '2026-02-28',
      dueDate: '2026-02-03',
    })
    expect(periodFor('MONTHLY', '2026-12-06').periodKey).toBe('2026-12')
    expect(periodFor('WEEKLY', '2026-12-06').periodKey).toBe('2026-W49')
  })

  it('parses period keys and rejects malformed ones', () => {
    expect(periodFromKey('WEEKLY', '2026-W49')?.start).toBe('2026-11-30')
    expect(periodFromKey('WEEKLY', '2026-W01')?.start).toBe('2025-12-29')
    expect(periodFromKey('WEEKLY', '2020-W53')?.start).toBe('2020-12-28')
    expect(periodFromKey('WEEKLY', '2026-W53')?.start).toBe('2026-12-28') // 2026 starts on a Thursday → 53 weeks
    expect(periodFromKey('WEEKLY', '2025-W53')).toBeNull() // 2025 has 52 ISO weeks
    expect(periodFromKey('WEEKLY', '2026-W00')).toBeNull()
    expect(periodFromKey('WEEKLY', 'nope')).toBeNull()
    expect(periodFromKey('MONTHLY', '2026-07')?.end).toBe('2026-07-31')
    expect(periodFromKey('MONTHLY', '2026-13')).toBeNull()
    expect(periodFromKey('MONTHLY', '2026-W10')).toBeNull()
  })

  it('timing: upcoming → due → overdue, or done', () => {
    const w = weeklyPeriod('2026-12-01')
    expect(timingOf(w, false, '2026-12-01')).toBe('UPCOMING')
    expect(timingOf(w, false, '2026-12-05')).toBe('DUE')
    expect(timingOf(w, false, '2026-12-06')).toBe('DUE')
    expect(timingOf(w, false, '2026-12-07')).toBe('OVERDUE')
    expect(timingOf(w, true, '2026-12-07')).toBe('DONE')
    const m = monthlyPeriod('2026-12-01')
    expect(timingOf(m, false, '2026-12-02')).toBe('DUE')
    expect(timingOf(m, false, '2026-12-04')).toBe('OVERDUE')
  })

  it('REVIEW_DUE: remind from the due day until the period ends, never once done', () => {
    const w = weeklyPeriod('2026-12-01')
    expect(shouldRemind(w, false, '2026-12-05')).toBe(false) // Saturday: not yet
    expect(shouldRemind(w, false, '2026-12-06')).toBe(true) // Sunday
    expect(shouldRemind(w, true, '2026-12-06')).toBe(false)
    expect(shouldRemind(w, false, '2026-12-07')).toBe(false) // a new week has started
    const m = monthlyPeriod('2026-12-01')
    expect(shouldRemind(m, false, '2026-12-02')).toBe(false)
    expect(shouldRemind(m, false, '2026-12-03')).toBe(true)
    expect(shouldRemind(m, false, '2026-12-31')).toBe(true)
    expect(reviewDedupeKey('MONTHLY', '2026-12')).toBe('review:monthly:2026-12')
  })

  it('state parsing falls back to step 0 on garbage', () => {
    expect(parseState(null)).toEqual({ step: 0 })
    expect(parseState({ step: 'x' })).toEqual({ step: 0 })
    expect(parseState({ step: 3, note: 'hi' })).toEqual({ step: 3, note: 'hi' })
  })
})
