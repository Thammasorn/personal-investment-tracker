/**
 * ACC + SET services: profile, thresholds, risk assessments, onboarding flag and account
 * deletion. No Next.js imports here — the server actions in `actions.ts` add cookies /
 * revalidation, and integration tests call these functions directly.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { and, desc, eq, getTableColumns, getTableName, gt, is, lt } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import { db, schema } from '@/db'
import { files, riskAssessments, session as sessionTable, user, userSettings, verification } from '@/db/schema'
import { resolveThresholds, type ThresholdValues } from '@/domain/defaults'
import { yearOf, todayBkk } from '@/domain/dates'
import { COST_METHODS, CURRENCIES, type CostMethod, type Currency, type Locale } from '@/domain/enums'
import { cleanRiskAnswers, missingRiskAnswers, scoreRisk, type RiskLevel } from '@/modules/settings/riskProfile'
import { checkThresholdPatch, toOverrides } from '@/modules/settings/thresholdFields'
import { getSettings, updateSettings } from '@/server/core/settings'
import { rebuildSnapshots } from '@/server/core/snapshots'
import { AppError, invalid } from '@/server/errors'

/* ───────────────────────────── profile (ACC-05, SET-04, D-12, D-13) ───────────────────────────── */

/** D-13: Release 1 values everything in THB; the setting is stored for later releases. */
export const SUPPORTED_BASE_CURRENCIES: readonly Currency[] = ['THB']
export const MIN_BIRTH_YEAR = 1900

export type ProfileInput = {
  name?: string
  locale?: Locale
  baseCurrency?: Currency
  costMethod?: CostMethod
  /** Gregorian (ค.ศ.) year; null clears it */
  birthYear?: number | null
}

export type ProfileView = {
  name: string
  email: string
  locale: Locale
  baseCurrency: Currency
  costMethod: CostMethod
  birthYear: number | null
  riskLevel: number | null
  onboardingDone: boolean
}

export async function getProfile(userId: string): Promise<ProfileView> {
  const [[u], s] = await Promise.all([
    db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId)),
    getSettings(userId),
  ])
  if (!u) throw new AppError('NOT_FOUND', 'ไม่พบบัญชีผู้ใช้')
  return {
    name: u.name,
    email: u.email,
    locale: s.locale,
    baseCurrency: s.baseCurrency,
    costMethod: s.costMethod,
    birthYear: s.birthYear,
    riskLevel: s.riskLevel,
    onboardingDone: s.onboardingDone,
  }
}

/**
 * Updates the given profile fields. Switching the cost-basis method (BR-02) changes every
 * derived cost figure, so the stored snapshots are rebuilt before returning.
 */
export async function updateProfile(
  userId: string,
  input: ProfileInput,
): Promise<{ costMethodChanged: boolean; snapshotRows: number }> {
  const current = await getSettings(userId)
  const patch: Partial<Omit<typeof userSettings.$inferInsert, 'userId'>> = {}

  if (input.name !== undefined) {
    const name = input.name.trim()
    if (name.length < 1 || name.length > 60) throw invalid('ชื่อที่ใช้แสดงต้องยาว 1–60 ตัวอักษร', { name: 'ชื่อต้องยาว 1–60 ตัวอักษร' })
    await db.update(user).set({ name, updatedAt: new Date() }).where(eq(user.id, userId))
  }
  if (input.locale !== undefined) {
    if (input.locale !== 'th' && input.locale !== 'en') throw invalid('ภาษาไม่ถูกต้อง')
    patch.locale = input.locale
  }
  if (input.baseCurrency !== undefined) {
    if (!CURRENCIES.includes(input.baseCurrency) || !SUPPORTED_BASE_CURRENCIES.includes(input.baseCurrency)) {
      throw invalid('เวอร์ชันนี้แสดงผลเป็นเงินบาท (THB) เท่านั้น', { baseCurrency: 'รองรับเฉพาะ THB' })
    }
    patch.baseCurrency = input.baseCurrency
  }
  if (input.birthYear !== undefined) {
    const max = yearOf(todayBkk())
    if (input.birthYear !== null && (!Number.isInteger(input.birthYear) || input.birthYear < MIN_BIRTH_YEAR || input.birthYear > max)) {
      throw invalid(`ปีเกิดต้องอยู่ระหว่าง ค.ศ. ${MIN_BIRTH_YEAR}–${max}`, { birthYear: 'ปีเกิดไม่ถูกต้อง' })
    }
    patch.birthYear = input.birthYear
  }
  let costMethodChanged = false
  if (input.costMethod !== undefined) {
    if (!COST_METHODS.includes(input.costMethod)) throw invalid('วิธีคิดต้นทุนไม่ถูกต้อง')
    costMethodChanged = input.costMethod !== current.costMethod
    patch.costMethod = input.costMethod
  }

  if (Object.keys(patch).length > 0) await updateSettings(userId, patch)
  let snapshotRows = 0
  if (costMethodChanged) snapshotRows = (await rebuildSnapshots(userId)).rows
  return { costMethodChanged, snapshotRows }
}

/* ───────────────────────────── thresholds (SET-04) ───────────────────────────── */

/**
 * Merges a partial patch over the user's stored overrides. Only values that differ from the
 * product defaults are kept, so untouched thresholds keep following the defaults.
 */
export async function updateThresholds(userId: string, patch: Record<string, unknown>): Promise<ThresholdValues> {
  const { clean, issues } = checkThresholdPatch(patch)
  if (issues.length > 0) {
    const fieldErrors = Object.fromEntries(
      issues.map((i) => [i.key, i.reason === 'integer' ? 'ต้องเป็นจำนวนเต็ม' : `ต้องอยู่ระหว่าง ${i.min}–${i.max}`]),
    )
    throw invalid('ค่าบางช่องไม่ถูกต้อง กรุณาตรวจสอบ', fieldErrors)
  }
  const current = await getSettings(userId)
  const overrides = toOverrides({ ...current.thresholds, ...clean })
  await updateSettings(userId, { thresholds: overrides })
  return resolveThresholds(overrides)
}

/** Back to the product defaults ("ค่าเริ่มต้น"). */
export async function resetThresholds(userId: string): Promise<ThresholdValues> {
  await updateSettings(userId, { thresholds: {} })
  return resolveThresholds({})
}

/* ───────────────────────────── risk profile (ACC-03) ───────────────────────────── */

export type RiskAssessmentView = { id: string; score: number; level: RiskLevel; createdAt: Date; answers: Record<string, number> }

/** Scores the answers, stores the assessment (history is kept) and sets `riskLevel`. */
export async function saveRiskAssessment(userId: string, answers: Record<string, unknown>): Promise<RiskAssessmentView> {
  if (missingRiskAnswers(answers).length > 0) throw invalid('กรุณาตอบแบบประเมินให้ครบทุกข้อ')
  const { score, level } = scoreRisk(answers)
  await getSettings(userId)
  const row = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(riskAssessments)
      .values({ userId, answers: cleanRiskAnswers(answers), score, level })
      .returning()
    await tx.update(userSettings).set({ riskLevel: level }).where(eq(userSettings.userId, userId))
    return inserted!
  })
  return { id: row.id, score: row.score, level: row.level as RiskLevel, createdAt: row.createdAt, answers: row.answers }
}

/** Newest first. */
export async function listRiskAssessments(userId: string, limit = 50): Promise<RiskAssessmentView[]> {
  const rows = await db
    .select()
    .from(riskAssessments)
    .where(eq(riskAssessments.userId, userId))
    .orderBy(desc(riskAssessments.createdAt))
    .limit(limit)
  return rows.map((r) => ({ id: r.id, score: r.score, level: r.level as RiskLevel, createdAt: r.createdAt, answers: r.answers }))
}

/* ───────────────────────────── onboarding ───────────────────────────── */

export async function completeOnboarding(userId: string): Promise<void> {
  await updateSettings(userId, { onboardingDone: true })
}

/* ───────────────────────────── sessions (D-17) ───────────────────────────── */

export type SessionView = {
  id: string
  current: boolean
  userAgent: string | null
  ipAddress: string | null
  createdAt: string
  /** last time the session was refreshed (Better Auth bumps `updatedAt` as it is used) */
  lastActiveAt: string
  expiresAt: string
}

/** Deletes the owner's expired sessions (Better Auth leaves them behind). Returns how many. */
export async function pruneExpiredSessions(userId: string, now: Date = new Date()): Promise<number> {
  const rows = await db
    .delete(sessionTable)
    .where(and(eq(sessionTable.userId, userId), lt(sessionTable.expiresAt, now)))
    .returning({ id: sessionTable.id })
  return rows.length
}

/**
 * Active sign-ins of the owner, current device first, then most recently active. Expired rows
 * are pruned on the way. Never exposes session tokens.
 */
export async function listSessionsForUser(userId: string, currentSessionId: string | null): Promise<SessionView[]> {
  const now = new Date()
  await pruneExpiredSessions(userId, now)
  const rows = await db
    .select({
      id: sessionTable.id,
      userAgent: sessionTable.userAgent,
      ipAddress: sessionTable.ipAddress,
      createdAt: sessionTable.createdAt,
      updatedAt: sessionTable.updatedAt,
      expiresAt: sessionTable.expiresAt,
    })
    .from(sessionTable)
    .where(and(eq(sessionTable.userId, userId), gt(sessionTable.expiresAt, now)))
    .orderBy(desc(sessionTable.updatedAt))
  return rows
    .map((r) => ({
      id: r.id,
      current: r.id === currentSessionId,
      userAgent: r.userAgent,
      ipAddress: r.ipAddress,
      createdAt: r.createdAt.toISOString(),
      lastActiveAt: r.updatedAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
    }))
    .sort((a, b) => Number(b.current) - Number(a.current))
}

/** Token of one of the owner's sessions (server-side only — for Better Auth's revokeSession). */
export async function sessionTokenOf(userId: string, sessionId: string): Promise<string | null> {
  const [row] = await db
    .select({ token: sessionTable.token })
    .from(sessionTable)
    .where(and(eq(sessionTable.userId, userId), eq(sessionTable.id, sessionId)))
  return row?.token ?? null
}

/* ───────────────────────────── delete account (SET-03, PDPA) ───────────────────────────── */

export function uploadDir(): string {
  return path.resolve(process.env.UPLOAD_DIR ?? './uploads')
}

/** Every table that carries the owner's id in a `user_id` column (found by reflection). */
export function userOwnedTables(): PgTable[] {
  const out: PgTable[] = []
  for (const t of Object.values(schema) as unknown[]) {
    if (is(t, PgTable) && 'userId' in getTableColumns(t) && getTableName(t) !== 'user') out.push(t)
  }
  return out
}

export type DeleteAccountResult = { filesRemoved: number; filesMissing: number; tablesSwept: number }

/**
 * Permanently erases the account: the user row (every owned table cascades from it), any
 * table that stores the user id without a foreign key (e.g. the AI audit log), sign-in
 * leftovers, and the uploaded files on disk. Market data (instruments, prices, FX) is not
 * personal data and stays. Irreversible.
 */
export async function deleteAccount(userId: string): Promise<DeleteAccountResult> {
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId))
  if (!u) throw new AppError('NOT_FOUND', 'ไม่พบบัญชีผู้ใช้')
  const stored = await db.select({ storageKey: files.storageKey }).from(files).where(eq(files.userId, userId))
  const tables = userOwnedTables()

  await db.transaction(async (tx) => {
    await tx.delete(user).where(eq(user.id, userId))
    // belt and braces: anything keyed by user id that is not (or no longer) covered by a cascade
    for (const table of tables) {
      const col = getTableColumns(table).userId
      if (col) await tx.delete(table).where(eq(col, userId))
    }
    await tx.delete(verification).where(eq(verification.identifier, u.email))
  })

  // bytes on disk go only after the database commit, so a failed delete never orphans rows
  const root = uploadDir()
  let filesRemoved = 0
  let filesMissing = 0
  const dirs = new Set<string>()
  for (const { storageKey } of stored) {
    const target = path.resolve(root, storageKey)
    if (target === root || !target.startsWith(root + path.sep)) continue // never step outside UPLOAD_DIR
    try {
      await fs.rm(target, { force: false })
      filesRemoved++
    } catch {
      filesMissing++
    }
    for (let dir = path.dirname(target); dir !== root && dir.startsWith(root + path.sep); dir = path.dirname(dir)) dirs.add(dir)
  }
  // remove the now-empty folders (deepest first); rmdir refuses non-empty ones, which is what we want
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) await fs.rmdir(dir).catch(() => {})
  // a per-user folder (UPLOAD_DIR/<userId>/…), if the storage layout uses one, goes entirely
  if (/^[\w-]+$/.test(userId)) await fs.rm(path.join(root, userId), { recursive: true, force: true }).catch(() => {})

  return { filesRemoved, filesMissing, tablesSwept: tables.length }
}
