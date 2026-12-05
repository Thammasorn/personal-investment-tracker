import { IDEA_STATUSES, type IdeaStatus } from '@/domain/enums'
import { excerptOf } from '@/modules/notes/lib/content-text'
import { NotesHome } from '@/modules/notes/workspace/NotesHome'
import { listIdeas, listRecent } from '@/server/notes/pages'
import { requireUser } from '@/server/session'

export const dynamic = 'force-dynamic'

/** NOTE-11 / NOTE-06: notebook home — templates, recent pages, idea pipeline. */
export default async function NotesHomePage() {
  const user = await requireUser()
  const [recent, ideas] = await Promise.all([listRecent(user.id, 8), listIdeas(user.id)])
  const ideaCounts = Object.fromEntries(IDEA_STATUSES.map((s) => [s, 0])) as Record<IdeaStatus, number>
  for (const i of ideas) ideaCounts[i.status] += 1
  return (
    <NotesHome
      recent={recent.map((r) => ({ id: r.id, title: r.title, icon: r.icon, type: r.type, excerpt: excerptOf(r.contentText, 120), updatedAt: r.updatedAt.toISOString() }))}
      ideaCounts={ideaCounts}
    />
  )
}
