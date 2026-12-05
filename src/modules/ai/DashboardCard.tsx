import { getAiOverview } from '@/server/ai/reports'
import { DashboardCardBody } from './DashboardCardBody'

/**
 * Dashboard slot — server component: the latest Claude report (type, period, first summary line)
 * and how many AI recommendations still wait for a decision. Null until the first report arrives.
 */
export default async function DashboardCard({ userId }: { userId: string }) {
  const overview = await getAiOverview(userId)
  if (!overview.latest) return null
  return <DashboardCardBody overview={overview} />
}
