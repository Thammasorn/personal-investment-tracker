import { MARKETS, type Market } from '@/domain/enums'
import { reply, withApiToken } from '@/server/ai/http'
import { instrumentDetail } from '@/server/ai/mcp-tools'

export const dynamic = 'force-dynamic'

/**
 * AI-18 (proposed): everything the app knows about one instrument (scope ai:read) — the same answer as the
 * MCP tool `get_instrument`, for runs that only have curl. `?symbol=NVDA&market=US` (market only when the
 * symbol exists in several). Linked notes are included when the token also has notes:read.
 */
export const GET = withApiToken('ai:read', async (ctx) => {
  const p = new URL(ctx.req.url).searchParams
  const symbol = p.get('symbol')?.trim()
  if (!symbol) return reply(422, { ok: false, code: 'VALIDATION', error: 'ต้องระบุ symbol เช่น ?symbol=NVDA' })
  const market = p.get('market')?.trim().toUpperCase()
  if (market && !MARKETS.includes(market as Market)) return reply(422, { ok: false, code: 'VALIDATION', error: `market ต้องเป็นหนึ่งใน ${MARKETS.join(', ')}` })
  return { ok: true, ...(await instrumentDetail({ userId: ctx.userId, scopes: ctx.scopes }, symbol, market)) }
})
