import { reply, withApiToken } from '@/server/ai/http'
import { createAiNote } from '@/server/ai/notes-api'

export const dynamic = 'force-dynamic'

/** AI-11 / NOTE-09: create a note page from Markdown (scope notes:write). */
export const POST = withApiToken('notes:write', async (ctx) => {
  const out = await createAiNote(ctx.userId, ctx.body)
  return reply(201, { ok: true, ...out })
})
