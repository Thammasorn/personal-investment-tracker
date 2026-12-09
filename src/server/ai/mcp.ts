/**
 * AI-16 (proposed) — Portracker as a remote MCP server, so Claude (Claude Code, Claude Desktop) can answer ad-hoc
 * questions about the portfolio and write the research back into the app (`./mcp-tools`).
 *
 * Streamable HTTP transport, stateless: every POST carries one JSON-RPC message (or a batch, for 2025-03-26
 * clients) and gets a plain `application/json` answer — no session id, no SSE stream (GET → 405). Auth is the same
 * `ptk_…` bearer token as the REST API (`withApiToken(null, …)` in the route); each tool checks its own scope.
 */
import type { ApiScope } from '@/domain/enums'
import { AppError } from '../errors'
import { reply, type ApiReply } from './http'
import { MCP_TOOLS, runTool, toolInputSchema, toolsFor } from './mcp-tools'

export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const
const LATEST = MCP_PROTOCOL_VERSIONS[0]

const INSTRUCTIONS = `Portracker is the owner's personal investment planner & tracker (Thai-first, one owner, base currency THB).
Use these tools to answer ad-hoc questions about the portfolio and to save the research back into the app.

- Start with get_portfolio_snapshot (the whole picture; pass sections to keep it small) or get_instrument (one stock / ETF / fund: position, trades, thesis, latest AI analysis, linked notes).
- Save findings with create_note and list the instruments in \`symbols\`: the note then shows on each instrument's page and in the notebook folder "งานวิจัยจาก Claude". To add to an earlier note, search_notes (symbol=…) then append_to_note.
- When the research ends in something to do (switch, trim, add, rebalance, review a thesis), also send submit_report with type AD_HOC: recommendations become Action Inbox items, asset_analyses refresh the instrument's "AI analysis" card.
- The owner leaves questions for you inside the app ("ถาม AI เรื่องนี้"): get_open_questions lists the ones that wait, each with the facts of the place it was asked from; answer them with answer_questions. Do this when asked to "answer what I left in the app" and before you finish a research session.
- Write for a busy non-expert in Thai: what happened, why it matters, what to do. Keep tickers and terms like ETF / RMF / DCA, date the findings, cite sources as links.
- The owner reads on a phone, so never send a wall of text. In a report, long text fields (rationale, thesis_check, finding, market_context, reason, risks) are plain text with one short point per line, each starting with "- " and a short lead ("- ภาพใหญ่: …"), at most 5 points, conclusion first — the app shows them as a list with the lead in bold. In notes, use Markdown headings and bullets instead of long paragraphs.
- The app never places orders. An accepted recommendation only becomes a draft transaction the owner confirms after trading.`

type JsonRpcId = string | number | null
type JsonRpcMessage = { jsonrpc?: unknown; id?: JsonRpcId; method?: unknown; params?: unknown; result?: unknown; error?: unknown }
type JsonRpcResponse = { jsonrpc: '2.0'; id: JsonRpcId; result?: unknown; error?: { code: number; message: string; data?: unknown } }

const ok = (id: JsonRpcId, result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result })
const fail = (id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id,
  error: data === undefined ? { code, message } : { code, message, data },
})

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export type McpCtx = { userId: string; scopes: ApiScope[] }

/** What the audit log records for one message: `tools/call get_instrument` rather than just the URL. */
function label(m: JsonRpcMessage): string {
  const name = m.method === 'tools/call' && isObject(m.params) && typeof m.params.name === 'string' ? ` ${m.params.name}` : ''
  return `${typeof m.method === 'string' ? m.method : 'response'}${name}`
}

async function handle(ctx: McpCtx, m: JsonRpcMessage): Promise<JsonRpcResponse | null> {
  const hasId = m.id !== undefined
  const id = m.id ?? null
  if (m.jsonrpc !== '2.0' || (typeof m.method !== 'string' && m.result === undefined && m.error === undefined)) {
    return fail(id, -32600, 'Invalid Request')
  }
  // a response to a server request, or a notification (notifications/initialized, cancelled …): nothing to answer
  if (typeof m.method !== 'string' || !hasId) return null
  const params = isObject(m.params) ? m.params : {}

  switch (m.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      return ok(id, {
        protocolVersion: (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : LATEST,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'portracker', title: 'Portracker', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, {
        tools: toolsFor(ctx.scopes).map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: toolInputSchema(t),
          annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: false, idempotentHint: t.readOnly, openWorldHint: false },
        })),
      })
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : ''
      const t = MCP_TOOLS.find((x) => x.name === name)
      if (!t) return fail(id, -32602, `Unknown tool: ${name}`)
      try {
        const out = await runTool(ctx, t, params.arguments)
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(out) }] })
      } catch (e) {
        // expected failures go back to the model so it can fix the call; anything else is a bug
        if (e instanceof AppError) return ok(id, { content: [{ type: 'text', text: `${e.code}: ${e.message}` }], isError: true })
        console.error('[ai/mcp] tool failed', name, e)
        return ok(id, { content: [{ type: 'text', text: 'INTERNAL: เกิดข้อผิดพลาดภายใน กรุณาลองใหม่' }], isError: true })
      }
    }
    // capabilities we do not offer; answered politely so generic clients do not fail on discovery
    case 'resources/list':
      return ok(id, { resources: [] })
    case 'resources/templates/list':
      return ok(id, { resourceTemplates: [] })
    case 'prompts/list':
      return ok(id, { prompts: [] })
    default:
      return fail(id, -32601, `Method not found: ${m.method}`)
  }
}

/** One POST body → the HTTP reply (200 JSON, 202 when there was nothing to answer, 400 for non-JSON-RPC bodies). */
export async function handleMcpPost(ctx: McpCtx, body: unknown, path: string): Promise<ApiReply> {
  if (body === undefined) return reply(400, fail(null, -32700, 'Parse error: empty body'), undefined, `${path} (empty)`)
  const batch = Array.isArray(body)
  const messages = (batch ? body : [body]) as unknown[]
  if (messages.length === 0 || messages.length > 50) return reply(400, fail(null, -32600, 'Invalid Request'), undefined, path)
  const out: JsonRpcResponse[] = []
  for (const m of messages) {
    const r = isObject(m) ? await handle(ctx, m as JsonRpcMessage) : fail(null, -32600, 'Invalid Request')
    if (r) out.push(r)
  }
  const audit = `${path} ${messages.map((m) => (isObject(m) ? label(m as JsonRpcMessage) : '?')).join(', ')}`.slice(0, 300)
  if (out.length === 0) return reply(202, undefined, undefined, audit)
  return reply(200, batch ? out : out[0], undefined, audit)
}
