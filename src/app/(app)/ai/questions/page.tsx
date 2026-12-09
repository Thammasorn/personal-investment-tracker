import { QuestionsView } from '@/modules/ai/QuestionsView'
import { listAllThreads } from '@/server/ai/questions'
import { requireUser } from '@/server/session'

export const metadata = { title: 'คำถามของฉัน' }
export const dynamic = 'force-dynamic'

/** AI-18 (proposed): every question left for the AI — waiting and answered — and a place to ask something general. */
export default async function AiQuestionsPage() {
  const user = await requireUser()
  const { threads, connection, runningSince } = await listAllThreads(user.id)
  return <QuestionsView threads={threads} connection={connection} runningSince={runningSince} />
}
