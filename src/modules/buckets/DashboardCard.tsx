import { getBucketSummaries } from '@/server/buckets'
import { DashboardCardView } from './DashboardCardView'

/**
 * Dashboard slot of the buckets module (server component): total set aside, how many buckets
 * need attention and the most urgent ones. Renders nothing when the user has no bucket.
 */
export default async function DashboardCard({ userId }: { userId: string }) {
  const buckets = await getBucketSummaries(userId)
  if (buckets.length === 0) return null
  return <DashboardCardView buckets={buckets} />
}
