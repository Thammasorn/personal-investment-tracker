'use server'
/** Server actions of the buy plans "แผนซื้อ" (WATCH-07…16). */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import {
  buyPlanInput,
  createBuyPlan,
  createIdeaNoteForPlan,
  deleteBuyPlan,
  loadBuyPlanEditor,
  runBuyPlanRules,
  setBuyPlanStatus,
  tickManualCondition,
  updateBuyPlan,
} from './buy-plans'

async function refresh(userId: string, instrumentId?: string, notePageId?: string | null) {
  try {
    await runBuyPlanRules(userId)
  } catch (err) {
    console.error('[watch] buy-plan rule refresh failed', err)
  }
  revalidatePath(routes.watch())
  revalidatePath(routes.inbox())
  revalidatePath(routes.home())
  if (instrumentId) revalidatePath(routes.instrument(instrumentId))
  if (notePageId) revalidatePath(routes.note(notePageId))
}

/** Editor data: portfolios + the plan for this id / instrument / IDEA note (or a prefill). */
export const loadBuyPlanEditorAction = action(
  z.object({ planId: z.uuid().nullish(), instrumentId: z.uuid().nullish(), notePageId: z.uuid().nullish() }),
  async (q, { userId }) => loadBuyPlanEditor(userId, q),
)

export const saveBuyPlanAction = action(buyPlanInput.extend({ id: z.uuid().nullish() }), async ({ id, ...input }, { userId }) => {
  const row = id ? await updateBuyPlan(userId, id, input) : await createBuyPlan(userId, input)
  await refresh(userId, row.instrumentId, row.notePageId)
  return { id: row.id }
})

export const deleteBuyPlanAction = action(z.object({ id: z.uuid() }), async ({ id }, { userId }) => {
  await deleteBuyPlan(userId, id)
  await refresh(userId)
  return { id }
})

export const setBuyPlanStatusAction = action(
  z.object({ id: z.uuid(), status: z.enum(['WATCHING', 'PAUSED', 'DROPPED']) }),
  async ({ id, status }, { userId }) => {
    const row = await setBuyPlanStatus(userId, id, status)
    await refresh(userId, row.instrumentId)
    return { id, status: row.status }
  },
)

/** WATCH-11 */
export const tickManualConditionAction = action(
  z.object({ conditionId: z.uuid(), met: z.boolean(), note: z.string().max(500).nullish() }),
  async ({ conditionId, met, note }, { userId }) => {
    const res = await tickManualCondition(userId, conditionId, met, note)
    await refresh(userId)
    return res
  },
)

/** NOTE-06: "สร้างโน้ตไอเดีย" → URL of the IDEA page. */
export const createIdeaNoteAction = action(z.object({ id: z.uuid() }), async ({ id }, { userId }) => {
  const { pageId, created } = await createIdeaNoteForPlan(userId, id)
  if (created) revalidatePath(routes.watch())
  return { href: routes.note(pageId), created }
})
