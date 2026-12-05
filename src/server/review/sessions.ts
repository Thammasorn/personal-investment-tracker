/** Review sessions (REV-01 / REV-02): wizard progress in `review_sessions.state`, status and history. */
import { and, desc, eq, isNotNull } from 'drizzle-orm'
import { db } from '@/db'
import { reviewSessions } from '@/db/schema'
import { todayBkk, type ISODate } from '@/domain/dates'
import { routes } from '@/lib/routes'
import { periodFor, timingOf, type ReviewTiming, type WizardKind } from './periods'
import { parseState, reviewState, type ReviewState } from './state'

type Row = typeof reviewSessions.$inferSelect

export type SessionView = {
  id: string
  kind: WizardKind
  periodKey: string
  state: ReviewState
  startedAt: string
  completedAt: string | null
  notePageId: string | null
}

const toView = (r: Row): SessionView => ({
  id: r.id,
  kind: r.kind as WizardKind,
  periodKey: r.periodKey,
  state: parseState(r.state),
  startedAt: r.startedAt.toISOString(),
  completedAt: r.completedAt?.toISOString() ?? null,
  notePageId: r.notePageId,
})

export async function getSession(userId: string, kind: WizardKind, periodKey: string): Promise<SessionView | null> {
  const [row] = await db
    .select()
    .from(reviewSessions)
    .where(and(eq(reviewSessions.userId, userId), eq(reviewSessions.kind, kind), eq(reviewSessions.periodKey, periodKey)))
  return row ? toView(row) : null
}

/** Creates the session on first save; later saves merge the patch into the stored state. */
export async function saveProgress(
  userId: string,
  kind: WizardKind,
  periodKey: string,
  patch: Partial<ReviewState>,
): Promise<SessionView> {
  const current = await getSession(userId, kind, periodKey)
  const merged = reviewState.parse({ ...(current?.state ?? {}), ...patch })
  const [row] = await db
    .insert(reviewSessions)
    .values({ userId, kind, periodKey, state: merged })
    .onConflictDoUpdate({
      target: [reviewSessions.userId, reviewSessions.kind, reviewSessions.periodKey],
      set: { state: merged },
    })
    .returning()
  return toView(row!)
}

export async function markCompleted(userId: string, id: string, notePageId: string | null): Promise<SessionView> {
  const [row] = await db
    .update(reviewSessions)
    .set({ completedAt: new Date(), notePageId })
    .where(and(eq(reviewSessions.userId, userId), eq(reviewSessions.id, id)))
    .returning()
  return toView(row!)
}

export type ReviewStatusItem = {
  kind: WizardKind
  periodKey: string
  start: ISODate
  end: ISODate
  dueDate: ISODate
  timing: ReviewTiming
  /** a session with saved progress exists (resume) */
  started: boolean
  completedAt: string | null
  notePageId: string | null
  href: string
}

export type ReviewStatus = { today: ISODate; weekly: ReviewStatusItem; monthly: ReviewStatusItem }

/** This week's and this month's review: done / due / overdue / upcoming (dashboard + /review hub). */
export async function getReviewStatus(userId: string, today: ISODate = todayBkk()): Promise<ReviewStatus> {
  const item = async (kind: WizardKind): Promise<ReviewStatusItem> => {
    const period = periodFor(kind, today)
    const s = await getSession(userId, kind, period.periodKey)
    return {
      kind,
      periodKey: period.periodKey,
      start: period.start,
      end: period.end,
      dueDate: period.dueDate,
      timing: timingOf(period, !!s?.completedAt, today),
      started: !!s && !s.completedAt,
      completedAt: s?.completedAt ?? null,
      notePageId: s?.notePageId ?? null,
      href: routes.reviewSession(kind === 'WEEKLY' ? 'weekly' : 'monthly'),
    }
  }
  const [weekly, monthly] = await Promise.all([item('WEEKLY'), item('MONTHLY')])
  return { today, weekly, monthly }
}

export type ReviewHistoryItem = {
  id: string
  kind: WizardKind
  periodKey: string
  completedAt: string
  notePageId: string | null
  decisions: number
}

/** Completed reviews, newest first (no streaks — D-16 keeps REV-05 out of R1). */
export async function listReviewHistory(userId: string, limit = 30): Promise<ReviewHistoryItem[]> {
  const rows = await db
    .select()
    .from(reviewSessions)
    .where(and(eq(reviewSessions.userId, userId), isNotNull(reviewSessions.completedAt)))
    .orderBy(desc(reviewSessions.completedAt))
    .limit(limit)
  return rows
    .filter((r) => r.kind === 'WEEKLY' || r.kind === 'MONTHLY')
    .map((r) => {
      const st = parseState(r.state)
      return {
        id: r.id,
        kind: r.kind as WizardKind,
        periodKey: r.periodKey,
        completedAt: r.completedAt!.toISOString(),
        notePageId: r.notePageId,
        decisions: (st.decided?.length ?? 0) + (st.hygiene?.length ?? 0),
      }
    })
}
