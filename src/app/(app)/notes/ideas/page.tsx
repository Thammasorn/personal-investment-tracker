import { IdeasBoard } from '@/modules/notes/ideas/IdeasBoard'
import { listIdeas } from '@/server/notes/pages'
import { requireUser } from '@/server/session'

export const dynamic = 'force-dynamic'

/** NOTE-06: idea pipeline board / table. */
export default async function IdeasPage() {
  const user = await requireUser()
  const ideas = await listIdeas(user.id)
  return <IdeasBoard initial={ideas} />
}
