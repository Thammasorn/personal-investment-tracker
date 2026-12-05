/**
 * Daily portfolio snapshots (NFR-01). The whole series is cheap to recompute, so we always
 * re-fold the ledger from the first transaction and upsert the rows on/after `from`.
 *
 * Bangkok-day convention: a US close dated D is known in Thailand on the morning of D+1, so
 * the snapshot for Thai date T values US instruments with their close dated ≤ T−1. Thai
 * instruments use close dated ≤ T.
 */
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { portfolioSnapshots, portfolios } from '@/db/schema'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import type { Currency } from '@/domain/enums'
import { D, ONE, toDb } from '@/domain/money'
import { ForwardFill, buildSnapshotSeries, type SnapshotPoint } from '@/domain/snapshots'
import { loadLedger } from './ledger'
import { FALLBACK_USDTHB, getFxSeries, getPriceSeries } from './prices'
import { getSettings } from './settings'

export type RebuildResult = { portfolios: number; rows: number }

/**
 * Recomputes snapshots for the user's portfolios through today.
 * `from` limits which rows are rewritten (earlier rows are left as they are); omit it to
 * rebuild everything (and drop rows before the first transaction).
 */
export async function rebuildSnapshots(
  userId: string,
  opts: { portfolioIds?: string[]; from?: ISODate; today?: ISODate } = {},
): Promise<RebuildResult> {
  const today = opts.today ?? todayBkk()
  const [settings, ledger] = await Promise.all([
    getSettings(userId),
    loadLedger(userId, { portfolioIds: opts.portfolioIds, includeArchived: true }),
  ])
  if (ledger.portfolios.length === 0) return { portfolios: 0, rows: 0 }

  const firstDate = ledger.txs[0]?.tradeDate
  const instrumentIds = [...ledger.instruments.keys()]
  const [priceSeries, fxSeries] = await Promise.all([
    getPriceSeries(instrumentIds, firstDate ? addDays(firstDate, -14) : undefined, today),
    getFxSeries(),
  ])

  let written = 0
  for (const pf of ledger.portfolios) {
    const txs = ledger.txs.filter((t) => t.portfolioId === pf.id)
    const start = txs[0]?.tradeDate
    if (!start || start > today) {
      await db.delete(portfolioSnapshots).where(eq(portfolioSnapshots.portfolioId, pf.id))
      continue
    }
    const fills = new Map<string, ForwardFill>()
    const fxFill = new ForwardFill(fxSeries)
    const series = buildSnapshotSeries({
      portfolio: { id: pf.id, currency: pf.currency, trackCash: pf.trackCash },
      txs,
      costMethod: settings.costMethod,
      from: start,
      to: today,
      priceOn: (instrumentId, date) => {
        let ff = fills.get(instrumentId)
        if (!ff) fills.set(instrumentId, (ff = new ForwardFill(priceSeries.get(instrumentId) ?? [])))
        const lag = ledger.instruments.get(instrumentId)?.market === 'US' ? -1 : 0
        return ff.at(addDays(date, lag))
      },
      fxOn: (currency: Currency, date) =>
        currency === 'USD' ? (fxFill.at(date) ?? fxSeries[0]?.value ?? FALLBACK_USDTHB) : ONE,
    })

    const rows = series
      .filter((p) => !opts.from || p.date >= opts.from)
      .map((p) => ({
        portfolioId: pf.id,
        date: p.date,
        valueThb: toDb(p.valueThb),
        costThb: toDb(p.costThb),
        netFlowThb: toDb(p.netFlowThb),
        twrIndex: toDb(p.twrIndex, 8),
      }))

    await db.transaction(async (tx) => {
      if (!opts.from) {
        await tx.delete(portfolioSnapshots).where(eq(portfolioSnapshots.portfolioId, pf.id))
      } else {
        await tx
          .delete(portfolioSnapshots)
          .where(and(eq(portfolioSnapshots.portfolioId, pf.id), gte(portfolioSnapshots.date, opts.from)))
      }
      for (let i = 0; i < rows.length; i += 1000) {
        await tx.insert(portfolioSnapshots).values(rows.slice(i, i + 1000))
      }
    })
    written += rows.length
  }
  return { portfolios: ledger.portfolios.length, rows: written }
}

/**
 * Call after any ledger mutation (create / edit / delete / confirm transaction, CSV import).
 * `fromDate` = earliest trade date touched.
 */
export async function afterLedgerChange(userId: string, portfolioIds: string[], fromDate?: ISODate): Promise<void> {
  if (portfolioIds.length === 0) return
  await rebuildSnapshots(userId, { portfolioIds: [...new Set(portfolioIds)], from: fromDate })
}

/** Extends snapshots through today when the daily job has not run yet (cheap no-op otherwise). */
export async function ensureSnapshotsFresh(userId: string, today: ISODate = todayBkk()): Promise<void> {
  const rows = await db
    .select({
      portfolioId: portfolios.id,
      last: sql<string | null>`max(${portfolioSnapshots.date})`,
    })
    .from(portfolios)
    .leftJoin(portfolioSnapshots, eq(portfolioSnapshots.portfolioId, portfolios.id))
    .where(eq(portfolios.userId, userId))
    .groupBy(portfolios.id)
  const stale = rows.filter((r) => !r.last || r.last < today)
  if (stale.length === 0) return
  const oldest = stale.reduce<string | undefined>((min, r) => {
    if (!r.last) return min
    return !min || r.last < min ? r.last : min
  }, undefined)
  // rewrite the last week too so late-arriving closes are picked up
  await rebuildSnapshots(userId, {
    portfolioIds: stale.map((r) => r.portfolioId),
    from: oldest ? addDays(oldest, -7) : undefined,
    today,
  })
}

/** Stored series per portfolio, ascending, on/after `from`. */
export async function getSnapshotSeries(
  portfolioIds: string[],
  from?: ISODate,
): Promise<Map<string, SnapshotPoint[]>> {
  const out = new Map<string, SnapshotPoint[]>()
  if (portfolioIds.length === 0) return out
  const rows = await db
    .select()
    .from(portfolioSnapshots)
    .where(
      and(inArray(portfolioSnapshots.portfolioId, portfolioIds), from ? gte(portfolioSnapshots.date, from) : undefined),
    )
    .orderBy(portfolioSnapshots.portfolioId, asc(portfolioSnapshots.date))
  for (const r of rows) {
    let list = out.get(r.portfolioId)
    if (!list) out.set(r.portfolioId, (list = []))
    list.push({
      date: r.date,
      valueThb: D(r.valueThb),
      costThb: D(r.costThb),
      netFlowThb: D(r.netFlowThb),
      twrIndex: D(r.twrIndex),
    })
  }
  return out
}

/** All-time TWR-index peak per portfolio (for drawdown, D-10). */
export async function getTwrPeaks(portfolioIds: string[]): Promise<Map<string, { peak: string; date: ISODate }>> {
  const out = new Map<string, { peak: string; date: ISODate }>()
  if (portfolioIds.length === 0) return out
  const rows = await db
    .selectDistinctOn([portfolioSnapshots.portfolioId], {
      portfolioId: portfolioSnapshots.portfolioId,
      peak: portfolioSnapshots.twrIndex,
      date: portfolioSnapshots.date,
    })
    .from(portfolioSnapshots)
    .where(inArray(portfolioSnapshots.portfolioId, portfolioIds))
    .orderBy(portfolioSnapshots.portfolioId, sql`${portfolioSnapshots.twrIndex} desc`, asc(portfolioSnapshots.date))
  for (const r of rows) out.set(r.portfolioId, { peak: r.peak, date: r.date })
  return out
}
