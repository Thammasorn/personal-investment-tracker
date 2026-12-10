/**
 * Notification entry point for every module. Always stores an in-app notification; delivery
 * to push / email is decided by the ALERT module's dispatcher (`@/server/alerts/dispatch`),
 * which applies channel preferences, quiet hours and the daily digest (ALERT-02/03/04).
 *
 * Repeats: the same alert (same kind + title) is stored and delivered at most once per
 * `REPEAT_WINDOW_MS` — a condition that keeps being true (a price that stays above the level,
 * a watchlist target re-raised by a re-run) must not ping the user again and again. The earlier
 * notification's id is returned instead.
 */
import { and, desc, eq, gte } from 'drizzle-orm'
import { db } from '@/db'
import { notifications } from '@/db/schema'
import type { Severity } from '@/domain/enums'

export type NotifyInput = {
  kind: string
  severity?: Severity
  title: string
  body?: string
  /** in-app deep link (ALERT-06) */
  href?: string
}

/** The same kind + title is not notified twice within this window. */
export const REPEAT_WINDOW_MS = 24 * 3_600_000

export async function notify(userId: string, input: NotifyInput, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date()
  const [recent] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.kind, input.kind),
        eq(notifications.title, input.title),
        gte(notifications.createdAt, new Date(now.getTime() - REPEAT_WINDOW_MS)),
      ),
    )
    .orderBy(desc(notifications.createdAt))
    .limit(1)
  if (recent) return recent.id

  const [row] = await db
    .insert(notifications)
    .values({
      userId,
      kind: input.kind,
      severity: input.severity ?? 'NORMAL',
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
    })
    .returning({ id: notifications.id })
  try {
    const { dispatchNotification } = await import('@/server/alerts/dispatch')
    await dispatchNotification(userId, row!.id)
  } catch (err) {
    console.error('[notify] dispatch failed', err)
  }
  return row!.id
}
