'use server'
import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { cookies, headers } from 'next/headers'
import { z } from 'zod'
import { db } from '@/db'
import { session as sessionTable, user } from '@/db/schema'
import { COST_METHODS, CURRENCIES, LOCALES } from '@/domain/enums'
import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { RISK_QUESTION_IDS } from '@/modules/settings/riskProfile'
import { THRESHOLD_KEYS } from '@/modules/settings/thresholdFields'
import { routes } from '@/lib/routes'
import { action, actionNoInput } from '@/server/action'
import { auth } from '@/server/auth'
import { AppError, invalid } from '@/server/errors'
import { setLocaleAction } from '@/shell/actions'
import {
  completeOnboarding,
  deleteAccount,
  resetThresholds,
  saveRiskAssessment,
  sessionTokenOf,
  updateProfile,
  updateThresholds,
} from './service'

/** Every page shows something derived from settings (name, locale, cost basis) → refresh all. */
function revalidateApp() {
  revalidatePath('/', 'layout')
}

/* ───────────────────────────── profile ───────────────────────────── */

const profileInput = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  locale: z.enum(LOCALES).optional(),
  baseCurrency: z.enum(CURRENCIES).optional(),
  costMethod: z.enum(COST_METHODS).optional(),
  birthYear: z.number().int().nullable().optional(),
})

export const updateProfileAction = action(profileInput, async (input, { userId }) => {
  const result = await updateProfile(userId, input)
  if (input.locale) await setLocaleAction(input.locale) // also sets the locale cookie (D-12)
  revalidateApp()
  return result
})

/* ───────────────────────────── thresholds ───────────────────────────── */

const thresholdsInput = z.object(
  Object.fromEntries(THRESHOLD_KEYS.map((k) => [k, z.number().optional()])) as Record<
    (typeof THRESHOLD_KEYS)[number],
    z.ZodOptional<z.ZodNumber>
  >,
)

export const updateThresholdsAction = action(thresholdsInput, async (input, { userId }) => {
  const values = await updateThresholds(userId, input)
  revalidateApp()
  return values
})

export const resetThresholdsAction = actionNoInput(async ({ userId }) => {
  const values = await resetThresholds(userId)
  revalidateApp()
  return values
})

/* ───────────────────────────── risk profile ───────────────────────────── */

const riskInput = z.object({
  answers: z.object(
    Object.fromEntries(RISK_QUESTION_IDS.map((id) => [id, z.number().int().min(1).max(4)])) as Record<
      (typeof RISK_QUESTION_IDS)[number],
      z.ZodNumber
    >,
  ),
})

export const saveRiskAssessmentAction = action(riskInput, async ({ answers }, { userId }) => {
  const saved = await saveRiskAssessment(userId, answers)
  revalidateApp()
  return { id: saved.id, score: saved.score, level: saved.level }
})

/* ───────────────────────────── onboarding ───────────────────────────── */

export const completeOnboardingAction = actionNoInput(async ({ userId }) => {
  await completeOnboarding(userId)
  revalidateApp()
  return { done: true }
})

/* ───────────────────────────── security (D-17) ───────────────────────────── */

/** Removes Better Auth's cookies from the browser (after the session rows are already gone). */
async function clearAuthCookies() {
  const jar = await cookies()
  for (const c of jar.getAll()) {
    if (!c.name.includes('better-auth')) continue
    jar.set({ name: c.name, value: '', maxAge: 0, path: '/', httpOnly: true, sameSite: 'lax', secure: c.name.startsWith('__Secure-') })
  }
}

const passwordInput = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
  revokeOtherSessions: z.boolean().optional(),
})

export const changePasswordAction = action(passwordInput, async (input) => {
  const t = await getT(settingsMessages)
  if (input.currentPassword === input.newPassword) throw invalid(t.security.samePassword, { newPassword: t.security.samePassword })
  try {
    await auth.api.changePassword({
      body: {
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        revokeOtherSessions: input.revokeOtherSessions ?? false,
      },
      headers: await headers(),
    })
  } catch (err) {
    const code = (err as { body?: { code?: string } }).body?.code
    if (code === 'INVALID_PASSWORD') throw invalid(t.security.wrongPassword, { currentPassword: t.security.wrongPassword })
    if (code === 'PASSWORD_TOO_SHORT') throw invalid(t.security.tooShort, { newPassword: t.security.tooShort })
    if (code === 'UNAUTHORIZED') throw new AppError('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบอีกครั้ง')
    throw err
  }
  return { changed: true }
})

/** "ออกจากระบบทุกอุปกรณ์": revokes every session of the owner, including this one. */
export const signOutEverywhereAction = actionNoInput(async ({ userId }) => {
  const revoked = await db.delete(sessionTable).where(eq(sessionTable.userId, userId)).returning({ id: sessionTable.id })
  await clearAuthCookies()
  return { revoked: revoked.length }
})

/** "ออกจากระบบ" on one other device (Better Auth `revokeSession`). */
export const revokeSessionAction = action(z.object({ id: z.string().min(1).max(200) }), async ({ id }, { userId }) => {
  const token = await sessionTokenOf(userId, id)
  if (!token) throw new AppError('NOT_FOUND', 'ไม่พบอุปกรณ์นี้ — อาจออกจากระบบไปแล้ว')
  const hdrs = await headers()
  const current = await auth.api.getSession({ headers: hdrs })
  if (current?.session.id === id) throw invalid('อุปกรณ์นี้คือเครื่องที่ใช้อยู่ — ใช้ "ออกจากระบบ" ที่เมนูบัญชีแทน')
  await auth.api.revokeSession({ body: { token }, headers: hdrs })
  revalidatePath(routes.settingsSecurity())
  return { revoked: true }
})

/** "ออกจากระบบเครื่องอื่นทั้งหมด": keeps this device signed in (Better Auth `revokeOtherSessions`). */
export const revokeOtherSessionsAction = actionNoInput(async () => {
  await auth.api.revokeOtherSessions({ headers: await headers() })
  revalidatePath(routes.settingsSecurity())
  return { ok: true }
})

/* ───────────────────────────── delete account (SET-03) ───────────────────────────── */

const deleteInput = z.object({ confirmEmail: z.string().max(320) })

export const deleteAccountAction = action(deleteInput, async ({ confirmEmail }, { userId }) => {
  const t = await getT(settingsMessages)
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId))
  if (!u) throw new AppError('NOT_FOUND', 'ไม่พบบัญชีผู้ใช้')
  if (confirmEmail.trim().toLowerCase() !== u.email.trim().toLowerCase()) {
    throw invalid(t.data.deleteEmailMismatch, { confirmEmail: t.data.deleteEmailMismatch })
  }
  const result = await deleteAccount(userId)
  await clearAuthCookies()
  revalidateApp()
  return result
})
