import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime, formatMonthLabel, formatRelativeDays, formatWeekLabel } from '../format'

describe('formatDate years', () => {
  it('UX: Thai dates show the Christian-era year (2026, not 2569)', () => {
    expect(formatDate('2026-12-09', 'th', 'medium')).toBe('9 ธ.ค. 2026')
    expect(formatDate('2026-12-09', 'th', 'year')).toBe('2026')
    expect(formatDate('2026-12-09', 'th', 'monthYear')).toBe('ธ.ค. 2026')
    expect(formatDate('2026-12-09', 'th', 'long')).toContain('2026')
    expect(formatDate('2026-12-09', 'th', 'short')).toBe('9/12/26')
    expect(formatDateTime('2026-12-09T03:00:00Z', 'th')).toBe('9 ธ.ค. 26 10:00')
  })
})

describe('week and month labels', () => {
  it('UX: weeks read as a date range, never an ISO week code', () => {
    expect(formatWeekLabel('2026-11-30', 'th')).toBe('สัปดาห์ 30 พ.ย.–6 ธ.ค.')
    expect(formatWeekLabel('2026-11-30', 'th', { prefix: false })).toBe('30 พ.ย.–6 ธ.ค.')
    expect(formatWeekLabel('2026-11-30', 'en')).toBe('Week of Nov 30 – Dec 6')
    expect(formatWeekLabel('2026-12-28', 'th')).toBe('สัปดาห์ 28 ธ.ค. 2026–3 ม.ค. 2027')
    expect(formatWeekLabel('2026-12-01', 'th', { end: '2026-12-05' })).toBe('สัปดาห์ 1 ธ.ค.–5 ธ.ค.')
    expect(formatWeekLabel('2026-W49', 'th')).toBe('–')
  })

  it('UX: month labels in ค.ศ.', () => {
    expect(formatMonthLabel('2026-11', 'th')).toBe('พ.ย. 2026')
    expect(formatMonthLabel('2026-11-15', 'th', 'long')).toBe('พฤศจิกายน 2026')
    expect(formatMonthLabel('2026-11', 'en')).toBe('Nov 2026')
    expect(formatMonthLabel('bad', 'th')).toBe('–')
  })

  it('relative days', () => {
    expect(formatRelativeDays(-1, 'th')).toBe('เมื่อวาน')
  })
})
