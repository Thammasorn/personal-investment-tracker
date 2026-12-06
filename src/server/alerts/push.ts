/**
 * Web Push delivery (D-08). VAPID keys come from the environment
 * (`node scripts/gen-vapid.mjs` prints the three lines). Without them the app silently
 * degrades to in-app notifications only.
 *
 * Payload contract with the service worker (`public/sw.js`):
 *   { title, body, href, tag }  — the worker shows the notification and opens `href` on click
 *   (ALERT-06 deep link). `tag` collapses repeated notifications about the same thing.
 */
import { eq } from 'drizzle-orm'
import { sendNotification } from 'web-push'
import { db } from '@/db'
import { pushSubscriptions } from '@/db/schema'

export type PushPayload = { title: string; body: string; href: string; tag: string }

export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } }

/** Sends one message to one device. Must reject with `{ statusCode }` when the push service refuses it. */
export type PushTransport = (target: PushTarget, payload: PushPayload) => Promise<void>

let testTransport: PushTransport | null = null

/** Tests replace the network call (and thereby "configure" push). Pass null to restore. */
export function setPushTransportForTests(t: PushTransport | null) {
  testTransport = t
}

export function vapidPublicKey(): string | null {
  return process.env['NEXT_PUBLIC_VAPID_PUBLIC_KEY']?.trim() || null
}

export function isPushConfigured(): boolean {
  if (testTransport) return true
  return !!vapidPublicKey() && !!process.env.VAPID_PRIVATE_KEY?.trim()
}

const realTransport: PushTransport = async (target, payload) => {
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:owner@portracker.local'
  await sendNotification(target, JSON.stringify(payload), {
    TTL: 60 * 60 * 12,
    urgency: 'normal',
    vapidDetails: {
      subject,
      publicKey: vapidPublicKey()!,
      privateKey: process.env.VAPID_PRIVATE_KEY!.trim(),
    },
  })
}

export type PushResult = {
  configured: boolean
  /** devices registered for the user */
  devices: number
  /** devices the push service accepted the message for */
  sent: number
}

/**
 * Sends the payload to every device of the user. Never throws: failures are logged and
 * subscriptions the push service reports as gone (404 / 410) are removed.
 */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<PushResult> {
  if (!isPushConfigured()) return { configured: false, devices: 0, sent: 0 }
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))
  const transport = testTransport ?? realTransport
  let sent = 0
  for (const s of subs) {
    try {
      await transport({ endpoint: s.endpoint, keys: s.keys }, payload)
      sent++
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id))
      } else {
        console.error('[push] delivery failed', status ?? '', err instanceof Error ? err.message : err)
      }
    }
  }
  return { configured: true, devices: subs.length, sent }
}

export async function countDevices(userId: string): Promise<number> {
  const rows = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))
  return rows.length
}

/** Registers (or re-assigns) a browser's push subscription to the user. */
export async function saveSubscription(userId: string, target: PushTarget, userAgent?: string | null): Promise<void> {
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: target.endpoint, keys: target.keys, userAgent: userAgent?.slice(0, 300) ?? null })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, keys: target.keys, userAgent: userAgent?.slice(0, 300) ?? null },
    })
}

export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  const [row] = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint))
  if (row && row.userId === userId) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, row.id))
}
