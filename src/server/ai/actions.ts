'use server'
/**
 * Server actions of the AI module: API tokens (SET-01), the expected report schedule (AI-07/10),
 * and AI-15 daily research settings, per-instrument instructions and follow-ups.
 */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { FRAMEWORK_MAX_CHARS, INSTRUCTION_MAX_CHARS } from '@/domain/ai-research'
import { isValidISODate, todayBkk } from '@/domain/dates'
import { AI_REPORT_TYPES, API_SCOPES, RESEARCH_DEPTHS, RESEARCH_FRAMEWORK_KEYS } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import { invalid } from '../errors'
import { addUserFollowUp, cancelFollowUp, requestGoalReview, requestResearchNow } from './followups'
import { saveInstrumentInstruction, saveResearchSettings } from './research'
import { saveAiSchedule } from './schedule'
import { createApiToken, revokeApiToken } from './tokens'

const createInput = z.object({
  name: z.string().trim().min(1, 'กรุณาตั้งชื่อ token').max(60, 'ชื่อยาวเกินไป'),
  scopes: z.array(z.enum(API_SCOPES)).min(1, 'เลือกสิทธิ์อย่างน้อย 1 อย่าง'),
  /** null = never expires */
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
})

export const createTokenAction = action(createInput, async (input, { userId }) => {
  const expiresAt = input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null
  const out = await createApiToken(userId, { name: input.name, scopes: input.scopes, expiresAt })
  revalidatePath(routes.settingsTokens())
  return out
})

export const revokeTokenAction = action(z.object({ id: z.string().uuid() }), async ({ id }, { userId }) => {
  await revokeApiToken(userId, id)
  revalidatePath(routes.settingsTokens())
  return { id }
})

const entry = z.object({ enabled: z.boolean(), everyDays: z.number().int().min(1, 'อย่างน้อย 1 วัน').max(366) })

export const saveAiScheduleAction = action(
  z.object({ type: z.enum(AI_REPORT_TYPES), entry }),
  async ({ type, entry: e }, { userId }) => {
    if (type === 'AD_HOC') throw invalid('รายงานเฉพาะเรื่องไม่มีรอบที่คาดหวัง')
    const out = await saveAiSchedule(userId, { [type]: e })
    revalidatePath(routes.aiPrompts())
    return out
  },
)

/* ── AI-15 daily asset research ── */

const frameworkPatch = z.partialRecord(z.enum(RESEARCH_FRAMEWORK_KEYS), z.string().max(FRAMEWORK_MAX_CHARS, `ยาวได้ไม่เกิน ${FRAMEWORK_MAX_CHARS} ตัวอักษร`))

export const saveResearchSettingsAction = action(
  z.object({
    enabled: z.boolean().optional(),
    frameworks: frameworkPatch.optional(),
    fullRefreshDays: z.number().int().min(1, 'อย่างน้อย 1 วัน').max(60, 'ไม่เกิน 60 วัน').optional(),
    maxFullPerRun: z.number().int().min(0).max(50, 'ไม่เกิน 50 ตัวต่อวัน').optional(),
    includeWatchlist: z.boolean().optional(),
  }),
  async (input, { userId }) => {
    const out = await saveResearchSettings(userId, input)
    revalidatePath(routes.aiPrompts())
    revalidatePath(routes.aiAssets())
    return out
  },
)

export const saveInstrumentInstructionAction = action(
  z.object({ instrumentId: z.string().uuid(), text: z.string().max(INSTRUCTION_MAX_CHARS, `ยาวได้ไม่เกิน ${INSTRUCTION_MAX_CHARS} ตัวอักษร`).nullable() }),
  async ({ instrumentId, text }, { userId }) => {
    await saveInstrumentInstruction(userId, instrumentId, text)
    revalidatePath(routes.instrument(instrumentId))
    return { instrumentId }
  },
)

export const addFollowUpAction = action(
  z.object({
    instrumentId: z.string().uuid().nullable(),
    dueDate: z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง'),
    task: z.string().trim().min(3, 'บอกสิ่งที่อยากให้ AI เช็คสั้น ๆ').max(500, 'ยาวเกินไป'),
    checkDepth: z.enum(RESEARCH_DEPTHS),
  }),
  async (input, { userId }) => {
    if (input.dueDate < todayBkk()) throw invalid('เลือกวันที่ตั้งแต่วันนี้เป็นต้นไป')
    const out = await addUserFollowUp(userId, input)
    revalidatePath(routes.aiAssets())
    if (input.instrumentId) revalidatePath(routes.instrument(input.instrumentId))
    return out
  },
)

export const cancelFollowUpAction = action(z.object({ id: z.string().uuid(), instrumentId: z.string().uuid().nullable() }), async ({ id, instrumentId }, { userId }) => {
  await cancelFollowUp(userId, id)
  revalidatePath(routes.aiAssets())
  if (instrumentId) revalidatePath(routes.instrument(instrumentId))
  return { id }
})

/* ── AI-17 (proposed): "ขอให้ AI วิเคราะห์" — queue a request for the next on-demand run ── */

export const requestResearchAction = action(
  z.object({ instrumentId: z.string().uuid().nullable(), question: z.string().trim().max(500, 'ยาวเกินไป').nullish() }),
  async (input, { userId }) => {
    const out = await requestResearchNow(userId, input)
    revalidatePath(routes.ai(), 'layout')
    if (input.instrumentId) revalidatePath(routes.instrument(input.instrumentId))
    return out
  },
)

/* ── GOAL-10 (proposed): "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า" — queue a goal review for the next on-demand run ── */

export const requestGoalReviewAction = action(
  z.object({ goalId: z.string().uuid(), question: z.string().trim().max(500, 'ยาวเกินไป').nullish() }),
  async (input, { userId }) => {
    const out = await requestGoalReview(userId, input.goalId, input.question)
    revalidatePath(routes.goal(input.goalId))
    revalidatePath(routes.ai(), 'layout')
    return out
  },
)
