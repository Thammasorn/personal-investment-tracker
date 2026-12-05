/** Decision journal (REV-04). */
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { journalEntries } from '@/db/schema'

export type JournalEntry = typeof journalEntries.$inferSelect

export async function addJournalEntry(
  userId: string,
  entry: {
    kind: string
    note: string
    mood?: string | null
    ref?: { transactionId?: string; actionItemId?: string; instrumentId?: string; portfolioId?: string }
  },
): Promise<JournalEntry> {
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
