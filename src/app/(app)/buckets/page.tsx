import { BucketsOverview } from '@/modules/buckets/BucketsOverview'
import { getBucketsOverview } from '@/server/buckets'
import { requireUser } from '@/server/session'

/** SINK-01: every bucket at a glance. */
export default async function BucketsPage() {
  const user = await requireUser()
  const data = await getBucketsOverview(user.id)
  return <BucketsOverview {...data} />
}
