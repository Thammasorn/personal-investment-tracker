import { openDownload } from '@/server/notes/files'
import { withUser } from '@/server/notes/http'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** BR-N2: owner-only download with safe headers (nosniff, sandbox CSP, attachment unless it is a raster image). */
export const GET = withUser(async (userId, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params
  return openDownload(userId, id)
})
