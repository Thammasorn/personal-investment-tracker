import { and, eq, like } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { actionItems, alertRules, notifications, pushSubscriptions } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import type { Severity } from '@/domain/enums'
import { upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { getSettings, updateSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { runDigestIfDue, sendDigest } from '../digest'
import { dispatchNotification, flushDeferredPushes } from '../dispatch'
import { setPushTransportForTests, type PushPayload, type PushTarget } from '../push'
import { evaluate } from '../rules'

const t = useTestDb()

/** 2026-06-10 at HH:mm in Bangkok (UTC+7) */
const bkk = (hhmm: string, day = '2026-06-10') => new Date(`${day}T${hhmm}:00+07:00`)

let sent: { target: PushTarget; payload: PushPayload }[] = []
let failWith: unknown = null

beforeEach(() => {
  sent = []
  failWith = null
  setPushTransportForTests(async (target, payload) => {
    if (failWith) throw failWith
    sent.push({ target, payload })
  })
})
afterEach(() => setPushTransportForTests(null))

async function userWithDevice(settings: Parameters<typeof updateSettings>[1] = {}) {
  const userId = await t.user()
  await updateSettings(userId, { quietStart: '22:00', quietEnd: '07:00', maxPushPerDay: 5, ...settings })
  await t.db.insert(pushSubscriptions).values({ userId, endpoint: `https://push.example/${userId}`, keys: { p256dh: 'p', auth: 'a' } })
  return userId
}

async function addNotification(userId: string, severity: Severity, kind = 'DRAWDOWN') {
  const [row] = await t.db
    .insert(notifications)
    .values({ userId, kind, severity, title: `${kind} ${severity}`, body: 'body', href: '/inbox?action=x' })
    .returning()
  return row!
}

describe('dispatchNotification (ALERT-02/03/04)', () => {
  it('ALERT-03: a CRITICAL notification is pushed at once with the {title, body, href, tag} payload, and never twice', async () => {
    const userId = await userWithDevice()
    const n = await addNotification(userId, 'CRITICAL')
    const res = await dispatchNotification(userId, n.id, { now: bkk('10:00') })
    expect(res).toMatchObject({ decision: 'SEND', pushed: true })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.payload).toEqual({ title: n.title, body: 'body', href: '/inbox?action=x', tag: `n-${n.id}` })
    const [row] = await t.db.select().from(notifications).where(eq(notifications.id, n.id))
    expect(row!.pushedAt).not.toBeNull()

    expect(await dispatchNotification(userId, n.id, { now: bkk('10:05') })).toBeUndefined()
    expect(sent).toHaveLength(1)
  })

  it('ALERT-03: non-urgent notifications wait for the daily digest', async () => {
    const userId = await userWithDevice()
    for (const sev of ['NORMAL', 'INFO'] as const) {
      const n = await addNotification(userId, sev)
      expect((await dispatchNotification(userId, n.id, { now: bkk('10:00') }))?.decision).toBe('DIGEST')
    }
    expect(sent).toHaveLength(0)
  })

  it('ALERT-02: push switched off for the group keeps the notification in-app only', async () => {
    const userId = await userWithDevice({ notificationPrefs: { channels: { G_PORTFOLIO: ['IN_APP'] } } })
    const n = await addNotification(userId, 'CRITICAL', 'REBALANCE')
    expect((await dispatchNotification(userId, n.id, { now: bkk('10:00') }))?.decision).toBe('OFF')
    // another group is unaffected
    const p = await addNotification(userId, 'CRITICAL', 'PRICE_ALERT')
    expect((await dispatchNotification(userId, p.id, { now: bkk('10:00') }))?.decision).toBe('SEND')
    expect(sent).toHaveLength(1)
  })

  it('ALERT-04: inside quiet hours an urgent push is held back and retried after they end', async () => {
    const userId = await userWithDevice()
    const n = await addNotification(userId, 'CRITICAL')
    expect((await dispatchNotification(userId, n.id, { now: bkk('23:30') }))?.decision).toBe('QUIET')
    expect(sent).toHaveLength(0)
    // still quiet at 06:00 → nothing
    expect(await flushDeferredPushes(userId, bkk('06:00', '2026-06-11'))).toBe(0)
    expect(await flushDeferredPushes(userId, bkk('07:05', '2026-06-11'))).toBe(1)
    expect(sent).toHaveLength(1)
    // nothing left to retry
    expect(await flushDeferredPushes(userId, bkk('07:10', '2026-06-11'))).toBe(0)
  })

  it('ALERT-04: the daily push cap sends the rest to the digest', async () => {
    const userId = await userWithDevice({ maxPushPerDay: 2 })
    const decisions = []
    for (let i = 0; i < 3; i++) {
      const n = await addNotification(userId, 'CRITICAL')
      decisions.push((await dispatchNotification(userId, n.id, { now: bkk(`10:0${i}`) }))?.decision)
    }
    expect(decisions).toEqual(['SEND', 'SEND', 'CAPPED'])
    // a new Bangkok day resets the budget
    const n = await addNotification(userId, 'CRITICAL')
    expect((await dispatchNotification(userId, n.id, { now: bkk('09:00', '2026-06-11') }))?.decision).toBe('SEND')
  })

  it('ALERT-02: delivery problems never throw; a device reported gone (410) is removed', async () => {
    const userId = await userWithDevice()
    failWith = Object.assign(new Error('boom'), { statusCode: 500 })
    const a = await addNotification(userId, 'CRITICAL')
    expect(await dispatchNotification(userId, a.id, { now: bkk('10:00') })).toMatchObject({ decision: 'SEND', pushed: false })
    expect(await t.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))).toHaveLength(1)

    failWith = Object.assign(new Error('gone'), { statusCode: 410 })
    const b = await addNotification(userId, 'CRITICAL')
    await dispatchNotification(userId, b.id, { now: bkk('10:01') })
    expect(await t.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))).toHaveLength(0)

    // unknown id / other user's notification → quietly nothing
    expect(await dispatchNotification(userId, '00000000-0000-4000-8000-000000000000')).toBeUndefined()
    const other = await t.user()
    expect(await dispatchNotification(other, a.id)).toBeUndefined()
  })

  it('D-08: without VAPID keys push degrades to in-app only', async () => {
    setPushTransportForTests(null)
    const userId = await userWithDevice()
    const n = await addNotification(userId, 'CRITICAL')
    const res = await dispatchNotification(userId, n.id, { now: bkk('10:00') })
    expect(res).toMatchObject({ decision: 'SEND', pushed: false })
  })
})

describe('daily digest (ALERT-03)', () => {
  async function digestRows(userId: string) {
    return t.db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.kind, 'DAILY_DIGEST')))
  }

  it('ALERT-03: one digest per Bangkok day — a second or concurrent run does not send again', async () => {
    const userId = await userWithDevice()
    await upsertAction(userId, { source: 'RULE', kind: 'REBALANCE', severity: 'NORMAL', title: 'ปรับสมดุลพอร์ต', dedupeKey: 'drift:test' })
    const waiting = await addNotification(userId, 'NORMAL')

    expect(await sendDigest(userId, bkk('07:30'))).toBe('SENT')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.payload.tag).toBe('digest-2026-06-10')
    expect(sent[0]!.payload.href).toBe('/inbox')
    const [w] = await t.db.select().from(notifications).where(eq(notifications.id, waiting.id))
    expect(w!.digestedAt).not.toBeNull()

    expect(await sendDigest(userId, bkk('12:00'))).toBe('ALREADY_SENT')
    expect(await digestRows(userId)).toHaveLength(1)

    // next day: two runs at once → exactly one digest
    const outcomes = await Promise.all([sendDigest(userId, bkk('07:31', '2026-06-11')), sendDigest(userId, bkk('07:31', '2026-06-11'))])
    expect(outcomes.filter((o) => o === 'SENT')).toHaveLength(1)
    expect(await digestRows(userId)).toHaveLength(2)
    expect(sent).toHaveLength(2)
  })

  it('ALERT-03: runDigestIfDue waits for the chosen time; nothing to say → no digest', async () => {
    const userId = await userWithDevice({ digestTime: '08:15' })
    await upsertAction(userId, { source: 'RULE', kind: 'DCA_DUE', severity: 'NORMAL', title: 'ถึงรอบ DCA', dedupeKey: 'dca:test' })
    const quiet = await userWithDevice({ digestTime: '08:15' })

    await runDigestIfDue(bkk('08:00', '2026-07-01'))
    expect(await digestRows(userId)).toHaveLength(0)
    await runDigestIfDue(bkk('08:20', '2026-07-01'))
    expect(await digestRows(userId)).toHaveLength(1)
    await runDigestIfDue(bkk('08:25', '2026-07-01'))
    expect(await digestRows(userId)).toHaveLength(1)
    expect(await digestRows(quiet)).toHaveLength(0)
    expect(await sendDigest(quiet, bkk('09:00', '2026-07-01'))).toBe('NOTHING_TO_SAY')
  })
})

describe('alert rules evaluator (ALERT-01)', () => {
  async function ctxFor(userId: string, today: ISODate): Promise<RuleContext> {
    const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
    return { userId, today, valuation, settings }
  }
  const actionsOf = (userId: string, ruleId: string) =>
    t.db.select().from(actionItems).where(and(eq(actionItems.userId, userId), like(actionItems.dedupeKey, `alert:${ruleId}:%`)))

  async function holding() {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument()
    await addTx(userId, pf.id, 'BUY', '2026-06-01', { instrumentId: inst.id, quantity: 100, price: 90 })
    return { userId, inst }
  }

  it('ALERT-01: a price rule fires once per episode and re-arms only after the price comes back across the level', async () => {
    const { userId, inst } = await holding()
    const [rule] = await t.db.insert(alertRules).values({ userId, type: 'PRICE_ABOVE', instrumentId: inst.id, params: { price: 100 } }).returning()

    await setPrice(inst.id, '2026-06-02', 95)
    await evaluate(await ctxFor(userId, '2026-06-02'))
    expect(await actionsOf(userId, rule!.id)).toHaveLength(0)

    await setPrice(inst.id, '2026-06-03', 101)
    await evaluate(await ctxFor(userId, '2026-06-03'))
    let items = await actionsOf(userId, rule!.id)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ status: 'OPEN', kind: 'PRICE_ALERT', severity: 'NORMAL' })
    expect(items[0]!.title).toContain(inst.symbol)
    const [armed] = await t.db.select().from(alertRules).where(eq(alertRules.id, rule!.id))
    expect(armed!.params._armed).toBe(false)
    expect(armed!.lastTriggeredAt).not.toBeNull()

    // still above on the next days → the same single card, no new one
    await setPrice(inst.id, '2026-06-04', 103)
    await evaluate(await ctxFor(userId, '2026-06-04'))
    // dipped below the level but within the 1 % margin → still disarmed
    await setPrice(inst.id, '2026-06-05', 99.5)
    await evaluate(await ctxFor(userId, '2026-06-05'))
    items = await actionsOf(userId, rule!.id)
    expect(items).toHaveLength(1)
    expect(items[0]!.status).toBe('OPEN')

    // clearly back below → re-armed, the card expires
    await setPrice(inst.id, '2026-06-08', 97)
    await evaluate(await ctxFor(userId, '2026-06-08'))
    const [rearmed] = await t.db.select().from(alertRules).where(eq(alertRules.id, rule!.id))
    expect(rearmed!.params._armed).toBeUndefined()
    expect((await actionsOf(userId, rule!.id))[0]!.status).toBe('EXPIRED')

    // crosses again (days later in real time — the same alert is notified at most once per 24 h)
    // → a second episode, a second card + notification
    await t.db.update(notifications).set({ createdAt: new Date(Date.now() - 6 * 86_400_000) }).where(eq(notifications.userId, userId))
    await setPrice(inst.id, '2026-06-09', 100.5)
    await evaluate(await ctxFor(userId, '2026-06-09'))
    items = await actionsOf(userId, rule!.id)
    expect(items.filter((a) => a.status === 'OPEN')).toHaveLength(1)
    expect(items).toHaveLength(2)
    const notes = await t.db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.kind, 'PRICE_ALERT')))
    expect(notes).toHaveLength(2)
    expect(notes[0]!.href).toMatch(/^\/inbox\?action=/)
  })

  it('ALERT-01: a daily-change rule fires at most once per price date and an urgent rule is CRITICAL', async () => {
    const { userId, inst } = await holding()
    const [rule] = await t.db
      .insert(alertRules)
      .values({ userId, type: 'DAILY_CHANGE_PCT', instrumentId: null, params: { pct: 5, urgent: true } })
      .returning()
    await setPrice(inst.id, '2026-06-09', 100)
    await setPrice(inst.id, '2026-06-10', 93)
    await evaluate(await ctxFor(userId, '2026-06-10'))
    await evaluate(await ctxFor(userId, '2026-06-10'))
    let items = await actionsOf(userId, rule!.id)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ severity: 'CRITICAL', dedupeKey: `alert:${rule!.id}:${inst.id}:2026-06-10` })

    // a quiet next day → yesterday's card expires
    await setPrice(inst.id, '2026-06-11', 93.5)
    await evaluate(await ctxFor(userId, '2026-06-11'))
    items = await actionsOf(userId, rule!.id)
    expect(items).toHaveLength(1)
    expect(items[0]!.status).toBe('EXPIRED')
  })

  it('ALERT-01: switching a rule off (or deleting it) clears its open cards', async () => {
    const { userId, inst } = await holding()
    const [rule] = await t.db.insert(alertRules).values({ userId, type: 'PRICE_BELOW', instrumentId: inst.id, params: { price: 80 } }).returning()
    await setPrice(inst.id, '2026-06-02', 79)
    await evaluate(await ctxFor(userId, '2026-06-02'))
    expect((await actionsOf(userId, rule!.id))[0]!.status).toBe('OPEN')

    await t.db.update(alertRules).set({ enabled: false }).where(eq(alertRules.id, rule!.id))
    await evaluate(await ctxFor(userId, '2026-06-02'))
    expect((await actionsOf(userId, rule!.id))[0]!.status).toBe('EXPIRED')

    // IPS_DEFAULT rules belong to their own module and are ignored here
    await t.db.insert(alertRules).values({ userId, type: 'PRICE_BELOW', instrumentId: inst.id, params: { price: 80 }, origin: 'IPS_DEFAULT' })
    await t.db.delete(alertRules).where(eq(alertRules.id, rule!.id))
    await evaluate(await ctxFor(userId, '2026-06-02'))
    const open = await t.db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.status, 'OPEN')))
    expect(open).toHaveLength(0)
  })
})

describe('notification history (ALERT-02)', () => {
  it('ALERT-02: the same alert (kind + title) is stored once per 24 h — a repeat returns the earlier id', async () => {
    const { notify } = await import('@/server/core/notify')
    const userId = await t.user()
    const a = await notify(userId, { kind: 'PRICE_ALERT', title: 'AAPL ขึ้นถึง $181.00 แล้ว' }, { now: bkk('09:00') })
    const b = await notify(userId, { kind: 'PRICE_ALERT', title: 'AAPL ขึ้นถึง $181.00 แล้ว' })
    const other = await notify(userId, { kind: 'PRICE_ALERT', title: 'NVDA ลงถึง $188.00 แล้ว' })
    expect(b).toBe(a)
    expect(other).not.toBe(a)
    const rows = await t.db.select().from(notifications).where(eq(notifications.userId, userId))
    expect(rows).toHaveLength(2)
  })

  it('ALERT-02: pages newest first with a cursor and filters by category', async () => {
    const { listNotificationPage } = await import('../service')
    const userId = await t.user()
    for (let i = 0; i < 5; i++) {
      await t.db.insert(notifications).values({ userId, kind: i % 2 ? 'DIVIDEND' : 'PRICE_ALERT', title: `n${i}`, createdAt: new Date(Date.UTC(2026, 11, 1, i)) })
    }
    await t.db.insert(notifications).values({ userId, kind: 'BUCKET_DUE', title: 'bucket', createdAt: new Date(Date.UTC(2026, 10, 1)) })
    const p1 = await listNotificationPage(userId, { limit: 2 })
    expect(p1.items.map((n) => n.title)).toEqual(['n4', 'n3'])
    expect(p1.hasMore).toBe(true)
    const p2 = await listNotificationPage(userId, { limit: 10, before: p1.items[1]!.id })
    expect(p2.items.map((n) => n.title)).toEqual(['n2', 'n1', 'n0', 'bucket'])
    expect(p2.hasMore).toBe(false)
    expect((await listNotificationPage(userId, { filter: 'DIVIDEND' })).items.map((n) => n.title)).toEqual(['n3', 'n1'])
    expect((await listNotificationPage(userId, { filter: 'OTHER' })).items.map((n) => n.title)).toEqual(['bucket'])
  })
})
