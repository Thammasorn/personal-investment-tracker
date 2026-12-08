import { NextResponse } from 'next/server'
import { withApiToken } from '@/server/ai/http'
import { handleMcpPost } from '@/server/ai/mcp'

export const dynamic = 'force-dynamic'

/**
 * AI-16 (proposed): MCP endpoint for Claude — Streamable HTTP, stateless, JSON answers (see `@/server/ai/mcp`).
 * Any active token may connect; each tool needs its own scope and `tools/list` shows only the allowed ones.
 *
 *   claude mcp add --transport http portracker https://<app>/api/mcp --header "Authorization: Bearer ptk_…"
 */
const post = withApiToken(null, async (ctx) => handleMcpPost(ctx, ctx.body, new URL(ctx.req.url).pathname))

/** DNS-rebinding guard from the MCP spec: a browser page on another origin may not call the endpoint. */
function foreignOrigin(req: Request): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return new URL(origin).host !== (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host)
  } catch {
    return true
  }
}

export async function POST(req: Request): Promise<Response> {
  if (foreignOrigin(req)) return NextResponse.json({ ok: false, code: 'FORBIDDEN', error: 'origin not allowed' }, { status: 403 })
  return post(req)
}

/** No server-initiated stream (stateless server) — the spec answer is 405. */
const notAllowed = () => new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
export const GET = notAllowed
export const DELETE = notAllowed
