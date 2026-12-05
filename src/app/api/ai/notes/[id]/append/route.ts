import { withApiToken } from '@/server/ai/http'
import { appendAiNote } from '@/server/ai/notes-api'

export const dynamic = 'force-dynamic'

/** AI-11: append Markdown to the end of a page (scope notes:write). */
export const POST = withApiToken('notes:write', async (ctx, route: { params: Promise<{ id: string }> }) => {
  const { id } = await route.params
  return { ok: true, ...(await appendAiNote(ctx.userId, id, ctx.body)) }
})
