import { withApiToken } from '@/server/ai/http'
import { buildResearchQueue } from '@/server/ai/research'

export const dynamic = 'force-dynamic'

/**
 * AI-15 (proposed): what the daily research run should look at today (scope ai:read) — every
 * researchable holding / buy-plan instrument with depth NEWS or FULL, the user's frameworks and
 * per-instrument instructions, and the follow-ups that are due.
 */
export const GET = withApiToken('ai:read', async (ctx) => ({ ok: true, ...(await buildResearchQueue(ctx.userId)) }))
