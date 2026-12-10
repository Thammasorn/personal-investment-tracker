/**
 * Decision journal (REV-04).
 *
 * Two kinds of authors write here: the user (a reason typed with a trade, a decision on an inbox item,
 * a free note) and the app itself (a goal split saved, a new IPS version). App-written entries are
 * "ระบบบันทึก": when the same thing is saved again within {@link JOURNAL_MERGE_WINDOW_MS} (fiddling with
 * a split, saving the IPS three times) the last entry is updated instead of adding a new one. A user
 * entry is only merged when it is an exact repeat (same kind, subject and text) — never overwritten.
 */
import { and, desc, eq, gte } from 'drizzle-orm'
import { db } from '@/db'
import { journalEntries } from '@/db/schema'

export type JournalEntry = typeof journalEntries.$inferSelect
type JournalRef = { transactionId?: string; actionItemId?: string; instrumentId?: string; portfolioId?: string }

/** Kinds that only the app writes (the text is generated, not typed by the user). */
export const AUTO_JOURNAL_KINDS = ['GOAL_SPLIT', 'IPS_CHANGE'] as const

/** Repeats about the same subject inside this window update the last entry instead of adding one. */
export const JOURNAL_MERGE_WINDOW_MS = 10 * 60 * 1000

export const isAutoJournalKind = (kind: string): boolean => (AUTO_JOURNAL_KINDS as readonly string[]).includes(kind)

/** What an entry is about: the inbox item / transaction, else the portfolio + instrument pair. */
export function journalSubject(ref: JournalRef | null | undefined): string {
  const r = ref ?? {}
  if (r.actionItemId) return `action:${r.actionItemId}`
  if (r.transactionId) return `tx:${r.transactionId}`
  return `pf:${r.portfolioId ?? ''}|inst:${r.instrumentId ?? ''}`
}

/**
 * Pure: should `next` (written at `nowMs`) update `prev` instead of becoming a new entry?
 * Same kind + same subject + inside the window; for user-written kinds the text must match too.
 */
export function shouldMergeJournal(
  prev: { kind: string; note: string; ref: JournalRef | null; createdAt: Date },
  next: { kind: string; note: string; ref?: JournalRef | null },
  nowMs: number,
): boolean {
  if (prev.kind !== next.kind) return false
  if (nowMs - prev.createdAt.getTime() > JOURNAL_MERGE_WINDOW_MS) return false
  if (journalSubject(prev.ref) !== journalSubject(next.ref)) return false
  return isAutoJournalKind(next.kind) || prev.note.trim() === next.note.trim()
}

export async function addJournalEntry(
  userId: string,
  entry: {
    kind: string
    note: string
    mood?: string | null
    ref?: JournalRef
  },
): Promise<JournalEntry> {
  const now = new Date()
  const recent = await db
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.userId, userId),
        eq(journalEntries.kind, entry.kind),
        gte(journalEntries.createdAt, new Date(now.getTime() - JOURNAL_MERGE_WINDOW_MS)),
      ),
    )
    .orderBy(desc(journalEntries.createdAt))
    .limit(20)
  const prev = recent.find((r) => shouldMergeJournal(r, entry, now.getTime()))
  if (prev) {
    const [row] = await db
      .update(journalEntries)
      .set({
        note: entry.note,
        mood: entry.mood ?? prev.mood,
        ref: { ...(prev.ref ?? {}), ...(entry.ref ?? {}) },
        createdAt: now,
      })
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, prev.id)))
      .returning()
    return row!
  }
  const [row] = await db
    .insert(journalEntries)
    .values({ userId, kind: entry.kind, note: entry.note, mood: entry.mood ?? null, ref: entry.ref ?? {} })
    .returning()
  return row!
}

export async function listJournal(userId: string, limit = 200): Promise<JournalEntry[]> {
  return db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.userId, userId))
    .orderBy(desc(journalEntries.createdAt))
    .limit(limit)
}

export async function deleteJournalEntry(userId: string, id: string): Promise<void> {
  await db.delete(journalEntries).where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)))
}
