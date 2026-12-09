import { withApiToken } from '@/server/ai/http'
import { buildIdeasContext } from '@/server/ideas/ai-contract'

export const dynamic = 'force-dynamic'

/**
 * IDEA-08: what Claude needs before proposing stock ideas (scope ai:read) — the owner's styles,
 * market regime and every lens check of the names already held or followed. Shape: `IdeasContext`.
 */
export const GET = withApiToken('ai:read', async (ctx) => buildIdeasContext(ctx.userId))
