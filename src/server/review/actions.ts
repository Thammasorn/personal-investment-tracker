'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { action } from '@/server/action'
import { routes } from '@/lib/routes'
import { finishReview } from './finish'
import { createJournalEntry, expandJournalToNote, JOURNAL_KINDS, MOODS, removeJournalEntry } from './journal'
import { saveProgress } from './sessions'
import { reviewState } from './state'

const kindSchema = z.enum(['WEEKLY', 'MONTHLY'])
const periodKey = z.string().regex(/^\d{4}-(W\d{2}|\d{2})$/, 'รอบการทบทวนไม่ถูกต้อง')

const progressInput = z.object({
  kind: kindSchema,
  periodKey,
  state: reviewState.partial(),
})

/** Saves wizard progress (resume later). */
export const saveReviewProgress = action(progressInput, async (input, { userId }) => {
  const s = await saveProgress(userId, input.kind, input.periodKey, input.state)
  revalidatePath(routes.review())
  return { id: s.id, step: s.state.step }
})

/** Finishes the review → REVIEW note page (NOTE-14). */
export const finishReviewAction = action(progressInput, async (input, { userId }) => {
  const res = await finishReview(userId, input.kind, input.periodKey, input.state)
  revalidatePath('/', 'layout')
  return { notePageId: res.notePageId, alreadyDone: res.alreadyDone }
})

const journalInput = z.object({
  kind: z.enum(JOURNAL_KINDS),
  note: z.string().trim().min(1, 'เขียนเหตุผลสั้น ๆ ก่อนบันทึก').max(2000),
  mood: z.enum(MOODS).nullable().optional(),
  instrumentId: z.uuid().nullable().optional(),
  portfolioId: z.uuid().nullable().optional(),
})

export const addJournalAction = action(journalInput, async (input, { userId }) => {
  const row = await createJournalEntry(userId, input)
  revalidatePath(routes.journal())
  return { id: row.id }
})

export const deleteJournalAction = action(z.object({ id: z.uuid() }), async ({ id }, { userId }) => {
  await removeJournalEntry(userId, id)
  revalidatePath(routes.journal())
  return { id }
})

export const expandJournalAction = action(z.object({ id: z.uuid() }), async ({ id }, { userId }) => {
  const res = await expandJournalToNote(userId, id)
  revalidatePath(routes.journal())
  return res
})
