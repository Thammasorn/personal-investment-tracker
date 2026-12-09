import { describe, expect, it } from 'vitest'
import { buildDigest } from '../digest-content'
import { bkkDayStart, channelsFor, channelsForGroup, decidePush, groupOf, hhmmBkk, inQuietHours, isDigestDue } from '../prefs'

describe('notification preferences (pure)', () => {
  it('ALERT-02: channels resolve kind → group → default, and in-app is always on', () => {
    expect(channelsFor({ channels: {} }, 'REBALANCE')).toEqual(['IN_APP', 'PUSH'])
    expect(channelsFor(null, 'DAILY_DIGEST')).toEqual(['IN_APP', 'PUSH', 'EMAIL'])
    // group switch-off applies to every kind of the group
    const prefs = { channels: { G_PRICE: ['IN_APP' as const] } }
    expect(channelsFor(prefs, 'PRICE_ALERT')).toEqual(['IN_APP'])
    expect(channelsFor(prefs, 'WATCHLIST_HIT')).toEqual(['IN_APP'])
    expect(channelsFor(prefs, 'DIVIDEND')).toEqual(['IN_APP', 'PUSH'])
    // a per-kind key wins over the group; IN_APP is added back when missing
    expect(channelsFor({ channels: { G_PRICE: ['IN_APP'], PRICE_ALERT: ['EMAIL'] } }, 'PRICE_ALERT')).toEqual(['IN_APP', 'EMAIL'])
    expect(channelsForGroup({ channels: { G_TAX: ['PUSH'] } }, 'TAX')).toEqual(['IN_APP', 'PUSH'])
    expect(groupOf('SOMETHING_NEW')).toBe('SYSTEM')
    expect(groupOf('BUCKET_DUE')).toBe('BUCKETS')
    expect(groupOf('GOAL_EVENT')).toBe('PORTFOLIO')
  })

  it('ALERT-04: quiet hours handle windows that wrap midnight', () => {
    expect(inQuietHours('23:10', '22:00', '07:00')).toBe(true)
    expect(inQuietHours('06:59', '22:00', '07:00')).toBe(true)
    expect(inQuietHours('07:00', '22:00', '07:00')).toBe(false)
    expect(inQuietHours('12:00', '22:00', '07:00')).toBe(false)
    expect(inQuietHours('13:30', '13:00', '14:00')).toBe(true)
    expect(inQuietHours('14:00', '13:00', '14:00')).toBe(false)
    // no window configured
    expect(inQuietHours('03:00', null, null)).toBe(false)
    expect(inQuietHours('03:00', '22:00', '22:00')).toBe(false)
    expect(inQuietHours('03:00', 'bad', '07:00')).toBe(false)
  })

  it('ALERT-03/04: only CRITICAL is pushed now; quiet hours and the daily cap hold it back', () => {
    const base = { channels: ['IN_APP', 'PUSH'] as ('IN_APP' | 'PUSH')[], nowHHmm: '10:00', quietStart: '22:00', quietEnd: '07:00', pushedToday: 0, maxPushPerDay: 5 }
    expect(decidePush({ ...base, severity: 'CRITICAL' })).toBe('SEND')
    expect(decidePush({ ...base, severity: 'NORMAL' })).toBe('DIGEST')
    expect(decidePush({ ...base, severity: 'INFO' })).toBe('DIGEST')
    expect(decidePush({ ...base, severity: 'CRITICAL', channels: ['IN_APP'] })).toBe('OFF')
    expect(decidePush({ ...base, severity: 'CRITICAL', nowHHmm: '23:30' })).toBe('QUIET')
    expect(decidePush({ ...base, severity: 'CRITICAL', pushedToday: 5 })).toBe('CAPPED')
    expect(decidePush({ ...base, severity: 'CRITICAL', maxPushPerDay: 0 })).toBe('CAPPED')
  })

  it('ALERT-03: the digest is due from its time on, with a same-day catch-up outside quiet hours', () => {
    const q = { quietStart: '22:00', quietEnd: '07:00' }
    expect(isDigestDue({ nowHHmm: '07:29', digestTime: '07:30', ...q })).toBe(false)
    expect(isDigestDue({ nowHHmm: '07:30', digestTime: '07:30', ...q })).toBe(true)
    expect(isDigestDue({ nowHHmm: '15:00', digestTime: '07:30', ...q })).toBe(true)
    expect(isDigestDue({ nowHHmm: '23:00', digestTime: '07:30', ...q })).toBe(false)
    // a digest time the user put inside quiet hours is still honoured at that time
    expect(isDigestDue({ nowHHmm: '06:10', digestTime: '06:00', ...q })).toBe(true)
  })

  it('NFR-06: Bangkok wall clock and day start', () => {
    const t = new Date('2026-06-10T18:05:00Z') // 01:05 on the 11th in Bangkok
    expect(hhmmBkk(t)).toBe('01:05')
    expect(bkkDayStart(t).toISOString()).toBe('2026-06-10T17:00:00.000Z')
    expect(hhmmBkk(new Date('2026-06-10T17:00:00Z'))).toBe('00:00')
  })
})

describe('daily digest wording', () => {
  const base = {
    locale: 'th' as const,
    today: '2026-06-10',
    hasPortfolios: true,
    totalValueThb: 1234567.4,
    lastMove: { pnlThb: 3210.5, pct: 0.26, date: '2026-06-10' },
    openActions: 4,
    criticalActions: 1,
    topTitles: ['A', 'B', 'C'],
    hideAmounts: false,
  }

  it('ALERT-03: total value, latest move, number of open actions and the top three', () => {
    const d = buildDigest(base)
    expect(d.title).toBe('สรุปพอร์ตวันนี้')
    expect(d.lines[0]).toBe('มูลค่ารวม ฿1,234,567')
    expect(d.lines[1]).toBe('วันนี้ +฿3,211 (+0.26%)')
    expect(d.lines[2]).toBe('มี 4 เรื่องรอคุณ · เร่งด่วน 1 เรื่อง')
    expect(d.lines.slice(3)).toEqual(['• A', '• B', '• C', 'และอีก 1 เรื่อง'])
    expect(d.body).toContain('฿1,234,567')
    expect(d.body).toContain('มี 4 เรื่องรอคุณ: A · B · C')
  })

  it('ALERT-03: a weekend shows the latest move with its date; nothing to do is said plainly', () => {
    const d = buildDigest({ ...base, lastMove: { pnlThb: -500, pct: -0.04, date: '2026-06-08' }, openActions: 0, criticalActions: 0, topTitles: [] })
    expect(d.lines[1]).toBe('ล่าสุด (8 มิ.ย.) −฿500 (−0.04%)')
    expect(d.lines.at(-1)).toBe('วันนี้ไม่มีอะไรต้องทำ ✅')
    expect(d.body.endsWith('วันนี้ไม่มีอะไรต้องทำ ✅')).toBe(true)
  })

  it('DASH-08: privacy mode keeps amounts off the lock screen', () => {
    const d = buildDigest({ ...base, hideAmounts: true })
    expect(d.body).not.toContain('฿')
    expect(d.lines.join(' ')).not.toContain('฿')
    expect(d.body).toContain('+0.26%')
  })

  it('English and the no-portfolio case', () => {
    const d = buildDigest({ ...base, locale: 'en', hasPortfolios: false, openActions: 1, criticalActions: 0, topTitles: ['Do it'] })
    expect(d.title).toBe('Your portfolio today')
    expect(d.lines).toEqual(['Add your first portfolio to get a daily summary', '1 item waiting for you', '• Do it'])
  })
})
