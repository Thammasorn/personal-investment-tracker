import { describe, expect, it } from 'vitest'
import type { NotificationView } from '@/server/alerts/service'
import { collapseRepeats } from '../collapse'

const n = (id: string, title: string, read = true, kind = 'PRICE_ALERT'): NotificationView => ({
  id,
  kind,
  severity: 'NORMAL',
  title,
  body: null,
  href: null,
  read,
  pushed: false,
  createdAt: '2026-12-10T00:00:00.000Z',
})

describe('collapseRepeats', () => {
  it('ALERT-02: repeats of the same alert become one row (newest first) with a count', () => {
    const rows = collapseRepeats([n('a', 'AAPL ขึ้นถึง $181'), n('b', 'KO XD'), n('c', 'AAPL ขึ้นถึง $181'), n('d', 'AAPL ขึ้นถึง $181')])
    expect(rows.map((r) => [r.n.id, r.repeats, r.ids])).toEqual([
      ['a', 3, ['a', 'c', 'd']],
      ['b', 1, ['b']],
    ])
  })

  it('ALERT-02: a collapsed row is unread while any copy is unread', () => {
    const [row] = collapseRepeats([n('a', 'x', true), n('b', 'x', false)])
    expect(row!.n.read).toBe(false)
    expect(row!.n.id).toBe('a')
  })

  it('ALERT-02: same title of a different kind is not merged', () => {
    expect(collapseRepeats([n('a', 'x', true, 'DIVIDEND'), n('b', 'x')])).toHaveLength(2)
  })
})
