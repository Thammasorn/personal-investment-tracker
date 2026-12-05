import { InboxView } from '@/modules/dashboard/inbox/InboxView'
import { getInbox, getInboxItem } from '@/server/dashboard/inbox'
import { requireUser } from '@/server/session'

export const dynamic = 'force-dynamic'

/** Action Inbox (DASH-03). `?action=<id>` opens one item directly (ALERT-06 deep link). */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ action?: string | string[] }> }) {
  const user = await requireUser()
  const sp = await searchParams
  const actionId = typeof sp.action === 'string' ? sp.action : undefined
  const [data, linked] = await Promise.all([getInbox(user.id), actionId ? getInboxItem(user.id, actionId) : Promise.resolve(null)])
  return <InboxView data={data} linked={linked} missing={!!actionId && !linked} />
}
