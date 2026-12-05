/**
 * Server-action wrapper: auth → zod validation → handler → typed result.
 *
 *   'use server'
 *   export const createGoal = action(goalInput, async (input, { userId }) => {
 *     return goalService.create(userId, input)
 *   })
 *
 * Client:  const res = await createGoal(values); if (!res.ok) toast.error(res.error)
 * Handlers throw `AppError` for expected failures. Call `revalidatePath` inside the handler
 * when a page should refresh.
 */
import { isRedirectError } from 'next/dist/client/components/redirect-error'
import { z } from 'zod'
import type { ActionResult } from '@/lib/action-result'
import { AppError } from './errors'
import { getSessionUser } from './session'

export type ActionCtx = { userId: string }

export function action<S extends z.ZodType, R>(
  schema: S,
  handler: (input: z.output<S>, ctx: ActionCtx) => Promise<R>,
): (input: z.input<S>) => Promise<ActionResult<R>> {
  return async (raw) => {
    try {
      const user = await getSessionUser()
      if (!user) return { ok: false, code: 'UNAUTHENTICATED', error: 'กรุณาเข้าสู่ระบบอีกครั้ง' }
      const parsed = schema.safeParse(raw)
      if (!parsed.success) {
        const fieldErrors: Record<string, string> = {}
        for (const issue of parsed.error.issues) {
          const key = issue.path.join('.')
          if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
        }
        return {
          ok: false,
          code: 'VALIDATION',
          error: parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง',
          fieldErrors,
        }
      }
      const data = await handler(parsed.data, { userId: user.id })
      return { ok: true, data }
    } catch (err) {
      if (isRedirectError(err)) throw err
      if (err instanceof AppError) {
        return { ok: false, code: err.code, error: err.message, fieldErrors: err.fieldErrors, details: err.details }
      }
      console.error('[action] unexpected error', err)
      return { ok: false, code: 'INTERNAL', error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' }
    }
  }
}

/** For actions without input. */
export function actionNoInput<R>(handler: (ctx: ActionCtx) => Promise<R>): () => Promise<ActionResult<R>> {
  const wrapped = action(z.undefined().optional(), async (_i, ctx) => handler(ctx))
  return () => wrapped(undefined)
}
