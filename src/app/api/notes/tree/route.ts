import { withUser } from '@/server/notes/http'
import { listTree } from '@/server/notes/pages'

export const dynamic = 'force-dynamic'

/** NOTE-01: the whole page tree (DFS order) for the notes sidebar. */
export const GET = withUser(async (userId) => ({ nodes: await listTree(userId) }))
