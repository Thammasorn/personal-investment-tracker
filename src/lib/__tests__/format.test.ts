import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime } from '../format'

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
