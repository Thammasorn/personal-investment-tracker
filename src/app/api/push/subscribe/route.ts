/**
 * Web Push subscription endpoint (D-08).
 *   POST   { endpoint, keys: { p256dh, auth } }   register this browser (PushSubscription.toJSON())
 *   DELETE { endpoint }                           remove it
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isPushConfigured, removeSubscription, saveSubscription } from '@/server/alerts/push'
import { getSessionUser } from '@/server/session'

export const dynamic = 'force-dynamic'

const subscribeBody = z.object({
  endpoint: z.url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(4).max(500) }),
})
const unsubscribeBody = z.object({ endpoint: z.url().max(2000) })

export async function POST(req: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 })
  if (!isPushConfigured()) return NextResponse.json({ error: 'push is not configured on this server' }, { status: 503 })
  const parsed = subscribeBody.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'invalid subscription' }, { status: 400 })
  await saveSubscription(user.id, parsed.data, req.headers.get('user-agent'))
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 })
  const parsed = unsubscribeBody.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'invalid body' }, { status: 400 })
  await removeSubscription(user.id, parsed.data.endpoint)
  return NextResponse.json({ ok: true })
}
