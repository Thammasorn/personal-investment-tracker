import { invalid } from '@/server/errors'
import { withUser } from '@/server/notes/http'
import { saveContent } from '@/server/notes/pages'

export const dynamic = 'force-dynamic'

/**
 * NOTE-03: the "leaving the page" save. The editor normally saves through a server action; when the tab is being
 * closed it sends this keepalive PUT instead (`{ baseVersion, content }`), which survives the unload.
 */
export const PUT = withUser(async (userId, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params
  const body = (await req.json().catch(() => null)) as { baseVersion?: unknown; content?: unknown } | null
  if (!body || typeof body.baseVersion !== 'number' || !Array.isArray(body.content)) throw invalid('ข้อมูลไม่ถูกต้อง')
  return { ok: true, ...(await saveContent(userId, id, body.baseVersion, body.content, 'USER')) }
})
