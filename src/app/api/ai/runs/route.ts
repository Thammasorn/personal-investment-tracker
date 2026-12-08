import { z } from 'zod'
import { AI_REPORT_TYPES } from '@/domain/enums'
import { reply, withApiToken } from '@/server/ai/http'
import { finishAiRun, startAiRun } from '@/server/ai/status'

export const dynamic = 'force-dynamic'

const body = z.discriminatedUnion('status', [
  z.object({ status: z.literal('STARTED'), type: z.enum([...AI_REPORT_TYPES, 'ON_DEMAND']) }),
  z.object({ status: z.enum(['OK', 'FAILED']), run_id: z.uuid(), message: z.string().max(2000).nullish() }),
])

/**
 * AI-10 / AI-17 (proposed): the runner reports its own runs (scope ai:write) so the app can show
 * "running / done / failed" instead of the user reading a log file on the server.
 *   {"status":"STARTED","type":"DAILY_ASSET_RESEARCH"}          → 201 {run_id}
 *   {"status":"OK" | "FAILED","run_id":"…","message":"…"}       → 200
 */
export const POST = withApiToken('ai:write', async (ctx) => {
  const parsed = body.safeParse(ctx.body)
  if (!parsed.success) return reply(422, { ok: false, code: 'INVALID_RUN', error: 'ต้องส่ง status เป็น STARTED (พร้อม type) หรือ OK / FAILED (พร้อม run_id)' })
  if (parsed.data.status === 'STARTED') return reply(201, { ok: true, run_id: await startAiRun(ctx.userId, parsed.data.type) })
  await finishAiRun(ctx.userId, parsed.data.run_id, { ok: parsed.data.status === 'OK', message: parsed.data.message })
  return { ok: true }
})
