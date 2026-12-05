import { withApiToken } from '@/server/ai/http'
import { readAiNote } from '@/server/ai/notes-api'

export const dynamic = 'force-dynamic'

/** AI-11: a note page as Markdown (scope notes:read). */
export const GET = withApiToken('notes:read', async (ctx, route: { params: Promise<{ id: string }> }) => {
  const { id } = await route.params
  return { ok: true, ...(await readAiNote(ctx.userId, id)) }
})
