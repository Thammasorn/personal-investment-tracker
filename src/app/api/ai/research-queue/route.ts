import { withApiToken } from '@/server/ai/http'
import { listPendingRequests } from '@/server/ai/followups'
import { buildResearchQueue } from '@/server/ai/research'

export const dynamic = 'force-dynamic'

/**
 * AI-15 (proposed): what the daily research run should look at today (scope ai:read) — every
 * researchable holding / buy-plan instrument with depth NEWS or FULL, the user's frameworks and
 * per-instrument instructions, and the follow-ups that are due.
 *
 * AI-17 (proposed), for the on-demand runner:
 *   ?pending=1        only how many "ขอให้ AI วิเคราะห์" requests wait (cheap — polled every few minutes)
 *   ?only=requested   the queue cut down to those requests
 */
export const GET = withApiToken('ai:read', async (ctx) => {
  const p = new URL(ctx.req.url).searchParams
  if (p.get('pending')) {
    const pending = await listPendingRequests(ctx.userId)
    return { ok: true, pending: pending.length, symbols: pending.map((f) => f.symbol).filter(Boolean) }
  }
  return { ok: true, ...(await buildResearchQueue(ctx.userId, { only: p.get('only') === 'requested' ? 'requested' : undefined })) }
})
