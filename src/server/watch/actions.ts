'use server'
/** Server actions of the WATCH module (WATCH-01/05, NOTE-07). */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { isValidISODate } from '@/domain/dates'
import { THESIS_ROLES } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import { getLatestPrices } from '@/server/core/prices'
import { refreshPrices } from '@/server/market'
import {
  addWatchlistItem,
  deleteThesis,
  ensureThesisNote,
  followInstrument,
  markThesisReviewed,
  removeWatchlistItem,
  runWatchRules,
  saveThesis,
  unfollowInstrument,
  updateWatchlistItem,
} from './index'

const isoDate = z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง')

async function refresh(userId: string, instrumentId?: string) {
  try {
    await runWatchRules(userId)
  } catch (err) {
    console.error('[watch] rule refresh failed', err)
  }
  revalidatePath(routes.watch())
  if (instrumentId) revalidatePath(routes.instrument(instrumentId))
  revalidatePath(routes.inbox())
  revalidatePath(routes.home())
}

export const saveThesisAction = action(
  z.object({
    instrumentId: z.uuid(),
    role: z.enum(THESIS_ROLES),
    reason: z.string().max(2000).nullable().optional(),
    targetPrice: z.number().positive().nullable().optional(),
    exitCondition: z.string().max(2000).nullable().optional(),
    nextReviewDate: isoDate.nullable().optional(),
  }),
  async (input, { userId }) => {
    const row = await saveThesis(userId, input)
    await refresh(userId, input.instrumentId)
    return { id: row.id }
  },
)

/** "ทบทวนแล้ว" — sets lastReviewedAt and the next review date. */
export const markThesisReviewedAction = action(
  z.object({ instrumentId: z.uuid(), nextReviewDate: isoDate.nullable().optional() }),
  async ({ instrumentId, nextReviewDate }, { userId }) => {
    const row = await markThesisReviewed(userId, instrumentId, { nextReviewDate })
    await refresh(userId, instrumentId)
    return { nextReviewDate: row.nextReviewDate }
  },
)

export const deleteThesisAction = action(z.object({ instrumentId: z.uuid() }), async ({ instrumentId }, { userId }) => {
  await deleteThesis(userId, instrumentId)
  await refresh(userId, instrumentId)
  return { instrumentId }
})

/** NOTE-07: finds / creates the note page of the thesis; the editor is then opened in place on that page. */
export const openThesisNoteAction = action(z.object({ instrumentId: z.uuid() }), async ({ instrumentId }, { userId }) => {
  const { pageId, created } = await ensureThesisNote(userId, instrumentId)
  if (created) {
    revalidatePath(routes.watch())
    revalidatePath(routes.instrument(instrumentId))
    revalidatePath(routes.notes(), 'layout')
  }
  return { pageId, created }
})

const watchFields = {
  targetBuyPrice: z.number().positive('ราคาต้องมากกว่า 0').nullable().optional(),
  note: z.string().max(500).nullable().optional(),
}

export const addWatchlistItemAction = action(z.object({ instrumentId: z.uuid(), ...watchFields }), async (input, { userId }) => {
  const row = await addWatchlistItem(userId, input)
  await refresh(userId)
  return { id: row.id }
})

export const updateWatchlistItemAction = action(z.object({ id: z.uuid(), ...watchFields }), async ({ id, ...patch }, { userId }) => {
  await updateWatchlistItem(userId, id, patch)
  await refresh(userId)
  return { id }
})

export const removeWatchlistItemAction = action(z.object({ id: z.uuid() }), async ({ id }, { userId }) => {
  await removeWatchlistItem(userId, id)
  await refresh(userId)
  return { id }
})

/** "หุ้นที่ติดตาม": follow (or update the note of) an instrument that is not held. */
export const followInstrumentAction = action(
  z.object({ instrumentId: z.uuid(), note: z.string().max(300, 'ยาวไม่เกิน 300 ตัวอักษร').nullable().optional() }),
  async (input, { userId }) => {
    await followInstrument(userId, input)
    // a newly searched instrument has no history yet — fetch it now instead of waiting for the daily job
    if (!(await getLatestPrices([input.instrumentId])).has(input.instrumentId)) {
      try {
        await refreshPrices({ instrumentIds: [input.instrumentId] })
      } catch (err) {
        console.error('[watch] first price fetch failed', err)
      }
    }
    revalidatePath(routes.watch())
    revalidatePath(routes.instrument(input.instrumentId))
    return { instrumentId: input.instrumentId }
  },
)

export const unfollowInstrumentAction = action(z.object({ instrumentId: z.uuid() }), async ({ instrumentId }, { userId }) => {
  await unfollowInstrument(userId, instrumentId)
  revalidatePath(routes.watch())
  revalidatePath(routes.instrument(instrumentId))
  return { instrumentId }
})
