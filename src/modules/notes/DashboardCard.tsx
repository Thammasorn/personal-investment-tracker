import { listIdeas, listRecent } from '@/server/notes/pages'
import { DashboardCardBody, type DashboardNote } from './DashboardCardBody'

/**
 * Dashboard slot — server component: the notebook in one card (headline = ideas still open, then the latest
 * research from Claude and the most recently edited pages). Null while the notebook is empty.
 */
export default async function DashboardCard({ userId }: { userId: string }) {
  const [recent, ai, ideas] = await Promise.all([listRecent(userId, 3), listRecent(userId, 1, { type: 'AI_RESEARCH' }), listIdeas(userId)])
  if (recent.length === 0) return null
  const pick = (r: (typeof recent)[number]): DashboardNote => ({ id: r.id, title: r.title, icon: r.icon, type: r.type })
  return (
    <DashboardCardBody
      open={ideas.filter((i) => i.status === 'NEW' || i.status === 'RESEARCHING' || i.status === 'READY').length}
      ready={ideas.filter((i) => i.status === 'READY').length}
      latestAi={ai[0] ? pick(ai[0]) : null}
      recent={recent.map(pick)}
    />
  )
}
