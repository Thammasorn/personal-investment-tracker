import { getDatabase } from '@/server/notes/databases/service'
import { withUser } from '@/server/notes/http'

export const dynamic = 'force-dynamic'

/** NOTE-17: one database of the page (columns, views, rows, instrument refs, live values). */
export const GET = withUser(async (userId, _req: Request, ctx: { params: Promise<{ id: string; databaseId: string }> }) => {
  const { id, databaseId } = await ctx.params
  return getDatabase(userId, { pageId: id, databaseId })
})
