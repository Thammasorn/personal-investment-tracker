'use server'
/** Server actions of the AI module: API tokens (SET-01) and the expected report schedule (AI-07/10). */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { AI_REPORT_TYPES, API_SCOPES } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import { invalid } from '../errors'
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
