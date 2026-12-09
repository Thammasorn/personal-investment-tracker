import { countQuestions } from '@/server/ai/questions'
import { getAiOverview } from '@/server/ai/reports'
import { DashboardCardBody } from './DashboardCardBody'

/**
 * Dashboard slot — server component: the latest Claude report (type, period, first summary line)
 * how many AI recommendations still wait for a decision, and (AI-18) answers to the owner's questions
 * that are still unread. Null until the first report arrives.
 */
export default async function DashboardCard({ userId }: { userId: string }) {
  const [overview, questions] = await Promise.all([getAiOverview(userId), countQuestions(userId)])
  if (!overview.latest) return null
  return <DashboardCardBody overview={overview} unseenAnswers={questions.unseen} />
}
