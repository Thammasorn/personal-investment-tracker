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
import type { CostMethod, Currency } from '@/domain/enums'
import { D, ONE, toDb } from '@/domain/money'
import { atNativeFx, type LedgerTx } from '@/domain/positions'
import { ForwardFill, buildSnapshotSeries, closeDateFor, rewriteFrom, type SnapshotPoint } from '@/domain/snapshots'
import { loadLedger, type InstrumentRow } from './ledger'
import { FALLBACK_USDTHB, getFxSeries, getPriceSeries, type PricePoint } from './prices'
import { getSettings } from './settings'

export type RebuildResult = { portfolios: number; rows: number }

/** `priceOn` for `buildSnapshotSeries`, with the Bangkok-day lag for US closes. */
function priceLookup(priceSeries: Map<string, PricePoint[]>, instruments: Map<string, InstrumentRow>) {
  const fills = new Map<string, ForwardFill>()
  return (instrumentId: string, date: ISODate) => {
    let ff = fills.get(instrumentId)
    if (!ff) fills.set(instrumentId, (ff = new ForwardFill(priceSeries.get(instrumentId) ?? [])))
    return ff.at(closeDateFor(date, instruments.get(instrumentId)?.market ?? ''))
  }
}

/**
 * First date a partial rebuild must write from (undefined = rewrite everything). The whole
 * series is recomputed anyway; the stored rows before `from` are kept only while they still
 * equal the recomputed ones (see `rewriteFrom`). They stop matching whenever history changed
 * underneath them — prices back-filled or replaced (live data replacing the demo seed's
 * placeholder series), a provider correcting old closes, FX re-fetched — and splicing a fresh
 * tail onto stale rows makes value and TWR jump with no cash flow (NFR-01).
 */
async function safeWriteFrom(portfolioId: string, series: SnapshotPoint[], from: ISODate): Promise<ISODate | undefined> {
  const stored = (await getSnapshotSeries([portfolioId])).get(portfolioId) ?? []
  return rewriteFrom(stored, series, from) ?? undefined
}

/**
 * Recomputes snapshots for the user's portfolios through today.
 * `from` limits which rows are rewritten — earlier rows are kept only while they still match
 * the recomputed series (see `safeWriteFrom`), otherwise the whole series is rewritten; omit it
 * to rebuild everything (and drop rows before the first transaction).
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
    const fxFill = new ForwardFill(fxSeries)
    const series = buildSnapshotSeries({
      portfolio: { id: pf.id, currency: pf.currency, trackCash: pf.trackCash },
      txs,
      costMethod: settings.costMethod,
      from: start,
      to: today,
      priceOn: priceLookup(priceSeries, ledger.instruments),
      fxOn: (currency: Currency, date) =>
        currency === 'USD' ? (fxFill.at(date) ?? fxSeries[0]?.value ?? FALLBACK_USDTHB) : ONE,
    })

    const from = opts.from ? await safeWriteFrom(pf.id, series, opts.from) : undefined
    const rows = series
      .filter((p) => !from || p.date >= from)
      .map((p) => ({
        portfolioId: pf.id,
        date: p.date,
        valueThb: toDb(p.valueThb),
        costThb: toDb(p.costThb),
        netFlowThb: toDb(p.netFlowThb),
        twrIndex: toDb(p.twrIndex, 8),
      }))

    await db.transaction(async (tx) => {
      if (!from) {
        await tx.delete(portfolioSnapshots).where(eq(portfolioSnapshots.portfolioId, pf.id))
      } else {
        await tx
          .delete(portfolioSnapshots)
          .where(and(eq(portfolioSnapshots.portfolioId, pf.id), gte(portfolioSnapshots.date, from)))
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
 * Daily series of a foreign-currency portfolio in its own currency (PORT-05): the ledger folded
 * at FX 1, so the `*Thb` fields of each point hold amounts in the portfolio currency. Cheap
 * enough to compute on demand, so it is not stored. Empty when nothing was traded by `to`.
 */
export async function buildNativeSeries(input: {
  portfolio: { id: string; currency: Currency; trackCash: boolean }
  /** CONFIRMED transactions of this portfolio */
  txs: LedgerTx[]
  instruments: Map<string, InstrumentRow>
  costMethod: CostMethod
  to: ISODate
}): Promise<SnapshotPoint[]> {
  const start = input.txs.reduce<ISODate | undefined>((min, t) => (!min || t.tradeDate < min ? t.tradeDate : min), undefined)
  if (!start || start > input.to) return []
  const ids = [...new Set(input.txs.map((t) => t.instrumentId).filter((x): x is string => !!x))]
  const priceSeries = await getPriceSeries(ids, addDays(start, -14), input.to)
  return buildSnapshotSeries({
    portfolio: input.portfolio,
    txs: atNativeFx(input.txs),
    costMethod: input.costMethod,
    from: start,
    to: input.to,
    priceOn: priceLookup(priceSeries, input.instruments),
    fxOn: () => ONE,
  })
}

/** `buildNativeSeries` for one portfolio of a user, loading what it needs. */
export async function getNativeSeries(userId: string, portfolioId: string, to: ISODate): Promise<SnapshotPoint[]> {
  const [settings, ledger] = await Promise.all([getSettings(userId), loadLedger(userId, { portfolioIds: [portfolioId] })])
  const pf = ledger.portfolios[0]
  if (!pf) return []
  return buildNativeSeries({
    portfolio: { id: pf.id, currency: pf.currency, trackCash: pf.trackCash },
    txs: ledger.txs,
    instruments: ledger.instruments,
    costMethod: settings.costMethod,
    to,
  })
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
