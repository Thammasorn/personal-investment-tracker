/**
 * Finishing a review (REV-01 / REV-02 → NOTE-14): saves the last progress, writes the monthly
 * hygiene decisions to the decision journal (REV-04, Flow D), creates the REVIEW note page under
 * the "ทบทวน" system folder, stamps the session and closes the REVIEW_DUE reminder.
 * Idempotent: finishing a completed session returns the existing page.
 */
import { addJournalEntry } from '@/server/core/journal'
import { decideAction, listActions } from '@/server/core/inbox'
import { getMonthlyReviewData, getWeeklyReviewData } from './data'
import { reviewDedupeKey, type WizardKind } from './periods'
import { getSession, markCompleted, saveProgress, type SessionView } from './sessions'
import type { ReviewState } from './state'
import { HYGIENE_DECISION_TH, monthlyMarkdown, reviewTitle, weeklyMarkdown } from './summary'

export const REVIEW_FOLDER = { systemKey: 'REVIEW_ROOT', title: 'ทบทวน', icon: '🧭' } as const

export type FinishResult = { session: SessionView; notePageId: string | null; alreadyDone: boolean }

export async function finishReview(
  userId: string,
  kind: WizardKind,
  periodKey: string,
  patch: Partial<ReviewState> = {},
): Promise<FinishResult> {
  const existing = await getSession(userId, kind, periodKey)
  if (existing?.completedAt) return { session: existing, notePageId: existing.notePageId, alreadyDone: true }

  const session = await saveProgress(userId, kind, periodKey, patch)
  const state = session.state

  let title: string
  let markdown: string
  if (kind === 'WEEKLY') {
    const data = await getWeeklyReviewData(userId, periodKey)
    title = reviewTitle(data.period)
    markdown = weeklyMarkdown(data, state)
  } else {
    const data = await getMonthlyReviewData(userId, periodKey)
    title = reviewTitle(data.period)
    markdown = monthlyMarkdown(data, state)
    const thesisFor = new Set((data.hygiene ?? []).filter((h) => h.hasThesis).map((h) => h.instrumentId))
    for (const h of state.hygiene ?? []) {
      await addJournalEntry(userId, {
        kind: 'REVIEW',
        note: `ทบทวนรายเดือน · ${HYGIENE_DECISION_TH[h.decision]} ${h.symbol}${h.note ? ` — ${h.note}` : ''}`,
        ref: { instrumentId: h.instrumentId, portfolioId: h.portfolioId },
      })
      // Flow D step 3: a holding the user decided to keep / add to has had its thesis reviewed
      if (h.decision !== 'TRIM' && thesisFor.has(h.instrumentId)) {
        try {
          const { markThesisReviewed } = await import('@/server/watch')
          await markThesisReviewed(userId, h.instrumentId)
        } catch (err) {
          console.warn('[review] could not stamp thesis review', err)
        }
      }
    }
  }

  let notePageId: string | null = null
  try {
    const notes = await import('@/server/notes')
    const parentId = await notes.ensureSystemFolder(userId, REVIEW_FOLDER.systemKey, {
      title: REVIEW_FOLDER.title,
      icon: REVIEW_FOLDER.icon,
    })
    const page = await notes.createNotePage(userId, {
      parentId,
      type: 'REVIEW',
      title,
      icon: kind === 'WEEKLY' ? '🗓️' : '📅',
      markdown,
      lastEditedBy: 'SYSTEM',
    })
    notePageId = page.id
  } catch (err) {
    console.warn('[review] could not create the review note page', err)
  }

  const done = await markCompleted(userId, session.id, notePageId)

  const key = reviewDedupeKey(kind, periodKey)
  const reminders = await listActions(userId, { status: ['OPEN', 'SNOOZED'], kinds: ['REVIEW_DUE'] })
  for (const a of reminders) if (a.dedupeKey === key) await decideAction(userId, a.id, 'DONE')

  return { session: done, notePageId, alreadyDone: false }
}
