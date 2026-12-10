import { describe, expect, it } from 'vitest'
import { bodyPreview, groupOf, moneyImpact, prioritise, type Prioritisable } from '../priority'

const today = '2026-12-10'
const item = (id: string, p: Partial<Prioritisable> = {}) => ({ id, severity: 'NORMAL' as const, dueDate: null, createdAt: '2026-12-01T00:00:00Z', payload: {}, ...p })

describe('inbox priority (DASH-03)', () => {
  it('DASH-03: urgent → due soon → to consider → info', () => {
    expect(groupOf(item('a', { severity: 'CRITICAL' }), today)).toBe('urgent')
    expect(groupOf(item('b', { dueDate: '2026-12-17' }), today)).toBe('soon')
    expect(groupOf(item('c', { dueDate: '2026-12-05' }), today)).toBe('soon') // overdue
    expect(groupOf(item('d', { dueDate: '2026-12-18' }), today)).toBe('consider')
    expect(groupOf(item('e', { severity: 'INFO', dueDate: '2026-12-11' }), today)).toBe('info')
  })

  it('DASH-03: nearest due date first in "soon"; biggest amount first in "consider"', () => {
    const groups = prioritise(
      [
        item('late', { dueDate: '2026-12-15', payload: { amountThb: 1_000_000 } }),
        item('early', { dueDate: '2026-12-06' }),
        item('small', { payload: { amountThb: 5000 } }),
        item('big', { payload: { shortfall: '11443.5' } }),
        item('none'),
        item('crit', { severity: 'CRITICAL' }),
      ],
      today,
    )
    expect(groups.map((g) => g.group)).toEqual(['urgent', 'soon', 'consider'])
    expect(groups[1]!.items.map((i) => i.id)).toEqual(['early', 'late'])
    expect(groups[2]!.items.map((i) => i.id)).toEqual(['big', 'small', 'none'])
  })

  it('moneyImpact reads the known amount fields (numbers or Decimal strings)', () => {
    expect(moneyImpact({ amountToMove: 37950, saving: 38125 })).toBe(38125)
    expect(moneyImpact({ price: 180 })).toBe(0)
  })

  it('bodyPreview skips section headings and bullets', () => {
    expect(bodyPreview('เหตุผล\n- แพ้กลุ่ม 6 เดือน\n\nข้อควรระวัง\nค่าธรรมเนียม')).toBe('แพ้กลุ่ม 6 เดือน')
    expect(bodyPreview(null)).toBeNull()
  })
})
