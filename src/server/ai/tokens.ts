/**
 * API tokens for the AI integration (SET-01, NFR-03). The full token (`ptk_…`) is shown once at
 * creation; only its SHA-256 is stored. Revoked or expired tokens never authenticate.
 */
import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { aiAuditLogs, apiTokens } from '@/db/schema'
import type { ApiScope } from '@/domain/enums'
import { notFound } from '../errors'

export const TOKEN_PREFIX = 'ptk_'

export type ApiTokenRow = typeof apiTokens.$inferSelect

export type TokenView = {
  id: string
  name: string
  prefix: string
  scopes: ApiScope[]
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  revokedAt: string | null
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED'
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function generateToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
}

export function tokenStatus(row: Pick<ApiTokenRow, 'revokedAt' | 'expiresAt'>, now = new Date()): TokenView['status'] {
  if (row.revokedAt) return 'REVOKED'
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return 'EXPIRED'
  return 'ACTIVE'
}

const toView = (r: ApiTokenRow): TokenView => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  scopes: r.scopes,
  createdAt: r.createdAt.toISOString(),
  expiresAt: r.expiresAt?.toISOString() ?? null,
  lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
  revokedAt: r.revokedAt?.toISOString() ?? null,
  status: tokenStatus(r),
})

/** Creates a token and returns the plain value — the only time it is ever available. */
export async function createApiToken(
  userId: string,
  input: { name: string; scopes: ApiScope[]; expiresAt: Date | null },
): Promise<{ token: string; view: TokenView }> {
  const token = generateToken()
  const [row] = await db
    .insert(apiTokens)
    .values({
      userId,
      name: input.name.trim(),
      prefix: token.slice(0, 10),
      tokenHash: hashToken(token),
      scopes: [...new Set(input.scopes)],
      expiresAt: input.expiresAt,
    })
    .returning()
  return { token, view: toView(row!) }
}

export async function listApiTokens(userId: string): Promise<TokenView[]> {
  const rows = await db.select().from(apiTokens).where(eq(apiTokens.userId, userId)).orderBy(desc(apiTokens.createdAt))
  // active first, then newest
  const rank = { ACTIVE: 0, EXPIRED: 1, REVOKED: 2 }
  return rows.map(toView).sort((a, b) => rank[a.status] - rank[b.status])
}

export async function revokeApiToken(userId: string, id: string): Promise<void> {
  const rows = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, id), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id })
  if (rows.length === 0) {
    const [exists] = await db.select({ id: apiTokens.id }).from(apiTokens).where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, id)))
    if (!exists) throw notFound('ไม่พบ token นี้')
  }
}

/** Looks a presented token up by hash (any state — the caller decides what is allowed). */
export async function findToken(token: string): Promise<ApiTokenRow | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length < 20 || token.length > 200) return null
  const [row] = await db.select().from(apiTokens).where(eq(apiTokens.tokenHash, hashToken(token)))
  return row ?? null
}

export async function touchToken(id: string): Promise<void> {
  await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, id))
}

export type AuditView = { id: string; tokenName: string | null; method: string; path: string; status: number; payloadBytes: number; message: string | null; createdAt: string }

/** NFR-04: the latest AI API calls of the user (incl. rejected ones whose token was recognised). */
export async function listAuditLog(userId: string, limit = 30): Promise<AuditView[]> {
  const rows = await db
    .select({ log: aiAuditLogs, tokenName: apiTokens.name })
    .from(aiAuditLogs)
    .leftJoin(apiTokens, eq(apiTokens.id, aiAuditLogs.tokenId))
    .where(eq(aiAuditLogs.userId, userId))
    .orderBy(desc(aiAuditLogs.createdAt))
    .limit(limit)
  return rows.map((r) => ({
    id: r.log.id,
    tokenName: r.tokenName,
    method: r.log.method,
    path: r.log.path,
    status: r.log.status,
    payloadBytes: r.log.payloadBytes,
    message: r.log.message,
    createdAt: r.log.createdAt.toISOString(),
  }))
}
