import { buildSnapshot } from '@/server/ai/snapshot'
import { withApiToken } from '@/server/ai/http'

export const dynamic = 'force-dynamic'

/** AI-01: anonymised portfolio snapshot (scope ai:read). Shape: `AiSnapshot` in `@/domain/ai-report`. */
export const GET = withApiToken('ai:read', async (ctx) => buildSnapshot(ctx.userId))
