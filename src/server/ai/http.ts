/**
 * Bearer-token plumbing for every /api/ai/* route handler (SET-01, NFR-03, NFR-04).
 *
 *   export const GET = withApiToken('ai:read', async (ctx) => buildSnapshot(ctx.userId))
 *
 * Order of checks: token present & known (401) → not revoked / expired (401) → scope (403) →
 * rate limit (429) → body size / JSON (413 / 400) → handler. `lastUsedAt` is updated for every
 * authenticated call and an `ai_audit_logs` row is written for every call whose token was
 * recognised (method, path, status, payload bytes).
 */
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { aiAuditLogs } from '@/db/schema'
import type { ApiScope } from '@/domain/enums'
import { AppError } from '../errors'
import { findToken, tokenStatus, touchToken } from './tokens'

export type ApiCtx = {
  userId: string
  tokenId: string
  scopes: ApiScope[]
  req: Request
  /** parsed JSON body (undefined for GET / empty body) */
  body: unknown
}

/**
 * A handler may return a plain value (→ 200 JSON) or an explicit reply. `body: undefined` sends no body (e.g. 202);
 * `auditPath` replaces the URL path in the audit log (the MCP endpoint logs the tool that was called).
 */
export class ApiReply {
  constructor(
    readonly status: number,
    readonly body: unknown,
    readonly headers?: Record<string, string>,
    readonly auditPath?: string,
  ) {}
}
export const reply = (status: number, body: unknown, headers?: Record<string, string>, auditPath?: string): ApiReply =>
  new ApiReply(status, body, headers, auditPath)
const isReply = (v: unknown): v is ApiReply => v instanceof ApiReply

export const MAX_BODY_BYTES = 3 * 1024 * 1024
export const RATE_LIMIT = { windowMs: 60_000, max: 120 }

const hits = new Map<string, number[]>()

/** Simple in-memory sliding window per token. Returns seconds to wait, or 0 when allowed. */
export function rateLimit(key: string, now = Date.now(), limit = RATE_LIMIT): number {
  const from = now - limit.windowMs
  const list = (hits.get(key) ?? []).filter((t) => t > from)
  if (list.length >= limit.max) {
    hits.set(key, list)
    return Math.max(1, Math.ceil((list[0]! + limit.windowMs - now) / 1000))
  }
  list.push(now)
  hits.set(key, list)
  return 0
}

/** test helper */
export function resetRateLimits(): void {
  hits.clear()
}

const STATUS: Record<AppError['code'], number> = {
  VALIDATION: 422,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  VERSION_CONFLICT: 409,
  UNAUTHENTICATED: 401,
  UNAVAILABLE: 503,
  TAX_RULE_VIOLATION: 422,
}

const err = (status: number, code: string, error: string, extra: Record<string, unknown> = {}): ApiReply =>
  reply(status, { ok: false, code, error, ...extra })

async function audit(row: {
  userId: string | null
  tokenId: string | null
  method: string
  path: string
  status: number
  payloadBytes: number
  message?: string | null
}): Promise<void> {
  try {
    await db.insert(aiAuditLogs).values({ ...row, message: row.message ? row.message.slice(0, 500) : null })
  } catch (e) {
    console.error('[ai/http] audit failed', e)
  }
}

/** `scope: null` admits any active token — the handler checks scopes itself (MCP: per tool). */
export function withApiToken<A extends unknown[]>(scope: ApiScope | null, handler: (ctx: ApiCtx, ...args: A) => Promise<unknown>) {
  return async (req: Request, ...args: A): Promise<Response> => {
    const url = new URL(req.url)
    const path = url.pathname + (url.search.length > 1 ? url.search : '')
    const method = req.method.toUpperCase()
    let inBytes = 0
    let auditUser: string | null = null
    let auditToken: string | null = null
    let message: string | null = null

    const result = await (async (): Promise<ApiReply> => {
      const header = req.headers.get('authorization') ?? ''
      const m = /^Bearer\s+(\S+)$/i.exec(header.trim())
      if (!m) return err(401, 'UNAUTHENTICATED', 'ต้องส่ง header Authorization: Bearer <token>')
      const row = await findToken(m[1]!)
      if (!row) return err(401, 'UNAUTHENTICATED', 'token ไม่ถูกต้อง')
      auditUser = row.userId
      auditToken = row.id
      const status = tokenStatus(row)
      if (status === 'REVOKED') return err(401, 'TOKEN_REVOKED', 'token นี้ถูกยกเลิกแล้ว')
      if (status === 'EXPIRED') return err(401, 'TOKEN_EXPIRED', 'token นี้หมดอายุแล้ว')
      if (scope && !row.scopes.includes(scope)) return err(403, 'FORBIDDEN', `token นี้ไม่มีสิทธิ์ ${scope}`, { required: scope })
      const wait = rateLimit(row.id)
      if (wait > 0) return reply(429, { ok: false, code: 'RATE_LIMITED', error: 'เรียกถี่เกินไป ลองใหม่อีกครั้งภายหลัง' }, { 'Retry-After': String(wait) })
      await touchToken(row.id)

      let body: unknown
      if (method !== 'GET' && method !== 'HEAD') {
        const declared = Number(req.headers.get('content-length') ?? 0)
        if (declared > MAX_BODY_BYTES) {
          inBytes = declared
          return err(413, 'PAYLOAD_TOO_LARGE', 'ข้อมูลใหญ่เกินไป (สูงสุด 3 MB)')
        }
        const text = await req.text()
        inBytes = Buffer.byteLength(text, 'utf8')
        if (inBytes > MAX_BODY_BYTES) return err(413, 'PAYLOAD_TOO_LARGE', 'ข้อมูลใหญ่เกินไป (สูงสุด 3 MB)')
        if (text.trim() !== '') {
          try {
            body = JSON.parse(text)
          } catch {
            return err(400, 'INVALID_JSON', 'body ต้องเป็น JSON ที่ถูกต้อง')
          }
        }
      }

      try {
        const out = await handler({ userId: row.userId, tokenId: row.id, scopes: row.scopes, req, body }, ...args)
        return isReply(out) ? out : reply(200, out)
      } catch (e) {
        if (e instanceof AppError) {
          const details = e.details as { status?: number } | undefined
          return err(details?.status ?? STATUS[e.code], e.code, e.message, e.fieldErrors ? { fieldErrors: e.fieldErrors } : {})
        }
        console.error('[ai/http] unexpected error', e)
        message = e instanceof Error ? e.message : String(e)
        return err(500, 'INTERNAL', 'เกิดข้อผิดพลาดภายใน กรุณาลองใหม่')
      }
    })()

    const json = result.body === undefined ? null : JSON.stringify(result.body)
    const outBytes = json === null ? 0 : Buffer.byteLength(json, 'utf8')
    if (auditToken) {
      const b = result.body as { error?: string } | null
      await audit({
        userId: auditUser,
        tokenId: auditToken,
        method,
        path: result.auditPath ?? path,
        status: result.status,
        // NFR-04: request size for writes, response size for reads
        payloadBytes: inBytes > 0 ? inBytes : outBytes,
        message: message ?? (result.status >= 400 ? (b?.error ?? null) : null),
      })
    }
    return new NextResponse(json, {
      status: result.status,
      headers: { ...(json === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), 'Cache-Control': 'no-store', ...result.headers },
    })
  }
}
