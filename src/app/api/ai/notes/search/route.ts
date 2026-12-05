import { withApiToken } from '@/server/ai/http'
import { searchAiNotes } from '@/server/ai/notes-api'

export const dynamic = 'force-dynamic'

/** AI-11: search note pages by title / body (scope notes:read). `?q=&type=&limit=` */
export const GET = withApiToken('notes:read', async (ctx) => {
  const p = new URL(ctx.req.url).searchParams
  return { ok: true, results: await searchAiNotes(ctx.userId, { q: p.get('q') ?? '', type: p.get('type'), limit: p.get('limit') }) }
})
