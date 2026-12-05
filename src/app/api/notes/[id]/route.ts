import { withUser } from '@/server/notes/http'
import { getPageRow, getPageView, toMeta } from '@/server/notes/pages'

export const dynamic = 'force-dynamic'

/** The page for the editor. `?meta=1` → metadata only (cheap freshness check: version, title, icon…). */
export const GET = withUser(async (userId, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params
  if (new URL(req.url).searchParams.get('meta')) return { page: toMeta(await getPageRow(userId, id, { includeDeleted: true })) }
  return getPageView(userId, id)
})
