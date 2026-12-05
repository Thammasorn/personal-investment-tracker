/** Option lists for the decision-journal filters and the "add entry" form (REV-04). */
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, journalEntries, portfolios } from '@/db/schema'

/** Instruments that appear in the journal (for the filter). */
export async function journalInstruments(userId: string): Promise<{ id: string; symbol: string }[]> {
  const rows = await db
    .selectDistinct({ id: instruments.id, symbol: instruments.symbol })
    .from(journalEntries)
    .innerJoin(instruments, sql`${instruments.id}::text = ${journalEntries.ref}->>'instrumentId'`)
    .where(eq(journalEntries.userId, userId))
  return rows.sort((a, b) => a.symbol.localeCompare(b.symbol))
}

/** Active portfolios for the "add entry" form. */
export async function journalPortfolios(userId: string): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: portfolios.id, name: portfolios.name })
    .from(portfolios)
    .where(and(eq(portfolios.userId, userId), isNull(portfolios.archivedAt)))
    .orderBy(asc(portfolios.position))
}
