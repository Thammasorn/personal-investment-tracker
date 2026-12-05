/**
 * Notification delivery (ALERT-02/03/04). `notify()` in `@/server/core/notify` stores the
 * in-app notification and then calls `dispatchNotification`, which decides whether it also
 * goes out right now:
 *
 *   push switched off for this kind        → in-app only
 *   not CRITICAL                           → waits for the one daily digest (ALERT-03)
 *   CRITICAL, inside quiet hours           → held back; `flushDeferredPushes` retries after
 *   CRITICAL, daily push budget used up    → goes into the digest instead (ALERT-04)
 *   CRITICAL otherwise                     → pushed immediately (+ email when enabled)
 *
 * Contract: never throws for delivery problems (they are logged).
 */
import { and, eq, gte, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import { notifications } from '@/db/schema'
import { routes } from '@/lib/routes'
import { getSettings } from '@/server/core/settings'
import { appUrl, escapeHtml, isEmailConfigured, sendEmailToUser } from './email'
import { DIGEST_KIND, bkkDayStart, channelsFor, decidePush, hhmmBkk, type PushDecision } from './prefs'
import { sendPushToUser } from './push'

export type DispatchResult = {
  decision: PushDecision
  /** a push reached at least one device */
  pushed: boolean
  emailed: boolean
}

/** Immediate pushes already sent today (Bangkok day) — the digest does not count. */
export async function countPushedToday(userId: string, now: Date = new Date()): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        isNotNull(notifications.pushedAt),
        gte(notifications.pushedAt, bkkDayStart(now)),
        ne(notifications.kind, DIGEST_KIND),
      ),
    )
  return row?.n ?? 0
}

export async function dispatchNotification(
  userId: string,
  notificationId: string,
  opts: { now?: Date; /** a later attempt for a held-back notification */ retry?: boolean } = {},
): Promise<DispatchResult | undefined> {
  try {
    const now = opts.now ?? new Date()
    const [n] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.id, notificationId)))
    // the digest delivers itself; an already-pushed notification is never pushed twice
    if (!n || n.kind === DIGEST_KIND || n.pushedAt) return undefined

    const settings = await getSettings(userId)
    const channels = channelsFor(settings.notificationPrefs, n.kind)
    const decision = decidePush({
      severity: n.severity,
      channels,
      nowHHmm: hhmmBkk(now),
      quietStart: settings.quietStart,
      quietEnd: settings.quietEnd,
      pushedToday: n.severity === 'CRITICAL' ? await countPushedToday(userId, now) : 0,
      maxPushPerDay: settings.maxPushPerDay,
    })

    let pushed = false
    if (decision === 'SEND') {
      const res = await sendPushToUser(userId, {
        title: n.title,
        body: n.body ?? '',
        href: n.href ?? routes.notifications(),
        tag: `n-${n.id}`,
      })
      if (res.sent > 0) {
        pushed = true
        await db.update(notifications).set({ pushedAt: now }).where(eq(notifications.id, n.id))
      }
    }

    // urgent email goes out with the first delivery attempt only (email is silent → no quiet hours)
    let emailed = false
    if (n.severity === 'CRITICAL' && channels.includes('EMAIL') && isEmailConfigured() && !opts.retry) {
      const link = appUrl(n.href ?? routes.notifications())
      emailed = await sendEmailToUser(userId, {
        subject: `Portracker · ${n.title}`,
        text: `${n.title}\n\n${n.body ?? ''}\n\n${link}`,
        html: `<div style="font-family:system-ui,sans-serif;max-width:520px"><h2 style="font-size:18px">${escapeHtml(n.title)}</h2><p style="color:#555;line-height:1.6">${escapeHtml(n.body ?? '')}</p><p><a href="${link}">เปิดใน Portracker</a></p></div>`,
      })
    }
    return { decision, pushed, emailed }
  } catch (err) {
    console.error('[alerts] dispatch failed', err)
    return undefined
  }
}

/**
 * Retries urgent notifications that could not be pushed when they were created (quiet
 * hours, no device yet). Called on every scheduler tick, before the digest check.
 */
export async function flushDeferredPushes(userId: string, now: Date = new Date()): Promise<number> {
  try {
    const pending = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.severity, 'CRITICAL'),
          ne(notifications.kind, DIGEST_KIND),
          isNull(notifications.pushedAt),
          isNull(notifications.digestedAt),
          isNull(notifications.readAt),
          gte(notifications.createdAt, new Date(now.getTime() - 24 * 3_600_000)),
        ),
      )
      .orderBy(notifications.createdAt)
      .limit(20)
    let sent = 0
    for (const p of pending) {
      const res = await dispatchNotification(userId, p.id, { now, retry: true })
      if (res?.pushed) sent++
    }
    return sent
  } catch (err) {
    console.error('[alerts] flush failed', err)
    return 0
  }
}
