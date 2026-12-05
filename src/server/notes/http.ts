/** Route-handler plumbing for /api/notes/* and /api/files/*: session → handler → JSON, AppError → status. */
import { NextResponse } from 'next/server'
import { AppError } from '../errors'
import { getSessionUser } from '../session'

const STATUS: Record<AppError['code'], number> = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  VERSION_CONFLICT: 409,
  UNAUTHENTICATED: 401,
  UNAVAILABLE: 503,
  TAX_RULE_VIOLATION: 422,
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    const details = err.details as { status?: number } | undefined
    return NextResponse.json({ ok: false, code: err.code, error: err.message }, { status: details?.status ?? STATUS[err.code] })
  }
  console.error('[notes/api] unexpected error', err)
  return NextResponse.json({ ok: false, code: 'INTERNAL', error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' }, { status: 500 })
}

/** Wraps a handler: 401 without a session; a returned value becomes JSON, a returned Response passes through. */
export function withUser<A extends unknown[]>(handler: (userId: string, ...args: A) => Promise<unknown>) {
  return async (...args: A): Promise<Response> => {
    try {
      const user = await getSessionUser()
      if (!user) return NextResponse.json({ ok: false, code: 'UNAUTHENTICATED', error: 'กรุณาเข้าสู่ระบบอีกครั้ง' }, { status: 401 })
      const out = await handler(user.id, ...args)
      return out instanceof Response ? out : NextResponse.json(out, { headers: { 'Cache-Control': 'private, no-store' } })
    } catch (err) {
      return errorResponse(err)
    }
  }
}
