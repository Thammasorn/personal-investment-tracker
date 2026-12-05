/**
 * Notification entry point for every module. Always stores an in-app notification; delivery
 * to push / email is decided by the ALERT module's dispatcher (`@/server/alerts/dispatch`),
 * which applies channel preferences, quiet hours and the daily digest (ALERT-02/03/04).
 */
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

export async function notify(userId: string, input: NotifyInput): Promise<string> {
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
