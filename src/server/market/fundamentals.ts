/**
 * Company fundamentals (IDEA-02 proposed) — fetch and read. Part of the MKT contract next to
 * `./index` and `./stats`.
 *
 * The source is unofficial (D-05), so `refreshFundamentals` never throws for a provider failure:
 * the failure is recorded on the row, the last good statements stay in place and the symbol is
 * tried again a day later. Screens show the period the figures belong to (MKT-07).
 */
import { asc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { instrumentFundamentals, instruments } from '@/db/schema'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import { EMPTY_FUNDAMENTALS, annualAsOf, hasCurrentShape, normaliseFundamentals, quarterAsOf, type Fundamentals } from '@/domain/fundamentals'
import { trackedInstrumentIds, type RefreshStats } from './index'
import { MAX_PARALLEL, errorMessage, fundamentalsProviderFor, mapLimit } from './providers'

/** Statements change four times a year — a weekly look is plenty. */
export const FUNDAMENTALS_MAX_AGE_DAYS = 7
/** A symbol that failed is tried again after this long, not on every run. */
export const FUNDAMENTALS_RETRY_DAYS = 1

export type StoredFundamentals = {
  data: Fundamentals
  source: string
  /** last successful fetch; null when every attempt failed so far */
  fetchedAt: Date | null
  checkedAt: Date
  error: string | null
  periodEnd: ISODate | null
  quarterEnd: ISODate | null
  currency: string | null
}

const dateOf = (d: Date): ISODate => todayBkk(d)

/**
 * Fetches statements for listed stocks that are due: never fetched, older than a week, failed
 * more than a day ago, or stored before a series was added. Without `instrumentIds` it covers every tracked instrument; `maxPerRun`
 * keeps one job run polite, oldest first.
 */
export async function refreshFundamentals(
  opts: { instrumentIds?: string[]; force?: boolean; maxPerRun?: number } = {},
): Promise<{ updated: number; failed: RefreshStats['failed'] }> {
  const ids = opts.instrumentIds ?? (await trackedInstrumentIds())
  if (ids.length === 0) return { updated: 0, failed: [] }
  const today = todayBkk()
  const rows = await db
    .select({ inst: instruments, fetchedAt: instrumentFundamentals.fetchedAt, checkedAt: instrumentFundamentals.checkedAt, error: instrumentFundamentals.error, data: instrumentFundamentals.data })
    .from(instruments)
    .leftJoin(instrumentFundamentals, eq(instrumentFundamentals.instrumentId, instruments.id))
    .where(inArray(instruments.id, ids))
    .orderBy(sql`${instrumentFundamentals.checkedAt} asc nulls first`, asc(instruments.symbol))

  const due = rows
    .filter((r) => fundamentalsProviderFor(r.inst))
    .filter((r) => {
      if (opts.force || !r.checkedAt) return true
      // stored before a series was added: fetch again now, so new checks do not wait a week
      if (!r.error && !hasCurrentShape(r.data)) return true
      const wait = r.error || !r.fetchedAt ? FUNDAMENTALS_RETRY_DAYS : FUNDAMENTALS_MAX_AGE_DAYS
      return dateOf(r.checkedAt) <= addDays(today, -wait)
    })
    .slice(0, opts.maxPerRun ?? Number.POSITIVE_INFINITY)

  let updated = 0
  const failed: RefreshStats['failed'] = []
  await mapLimit(due, MAX_PARALLEL, async ({ inst }) => {
    const provider = fundamentalsProviderFor(inst)!
    const now = new Date()
    try {
      const data = await provider.fundamentals(inst)
      const facts = { source: provider.id, checkedAt: now, fetchedAt: now, error: null, periodEnd: annualAsOf(data), quarterEnd: quarterAsOf(data), currency: data.currency, data }
      await db
        .insert(instrumentFundamentals)
        .values({ instrumentId: inst.id, ...facts })
        .onConflictDoUpdate({ target: instrumentFundamentals.instrumentId, set: facts })
      updated += 1
    } catch (err) {
      const error = errorMessage(err).slice(0, 500)
      failed.push({ instrumentId: inst.id, symbol: inst.symbol, error })
      // keep the last good statements; only note the attempt
      await db
        .insert(instrumentFundamentals)
        .values({ instrumentId: inst.id, source: provider.id, checkedAt: now, error, data: EMPTY_FUNDAMENTALS })
        .onConflictDoUpdate({ target: instrumentFundamentals.instrumentId, set: { checkedAt: now, error } })
    }
  })
  return { updated, failed }
}

/** Stored statements per instrument (missing key = never fetched). */
export async function getFundamentals(instrumentIds: string[]): Promise<Map<string, StoredFundamentals>> {
  const out = new Map<string, StoredFundamentals>()
  if (instrumentIds.length === 0) return out
  const rows = await db.select().from(instrumentFundamentals).where(inArray(instrumentFundamentals.instrumentId, instrumentIds))
  for (const r of rows) {
    out.set(r.instrumentId, {
      data: normaliseFundamentals(r.data),
      source: r.source,
      fetchedAt: r.fetchedAt,
      checkedAt: r.checkedAt,
      error: r.error,
      periodEnd: r.periodEnd,
      quarterEnd: r.quarterEnd,
      currency: r.currency,
    })
  }
  return out
}
