/**
 * MARKET DATA — public contract of the MKT module (MKT-01…07, D-05).
 *
 * Other modules import ONLY from here (and `./stats`): search / create instruments, refresh
 * prices, FX and dividends, ask for a quote. Reading stored prices is `@/server/core/prices`.
 *
 * Where the data comes from is decided in `./providers` (Yahoo chart · Finnomena · SEC Open
 * Data · FMP · mock); company calendars (earnings, pay dates) are `./company-events` and US
 * economic series `./macro`. Yahoo and Finnomena are unofficial and for personal use only (D-05), so every refresh
 * function swallows provider failures, reports them in `failed`, and leaves the last stored
 * price in place; screens then show "ข้อมูล ณ วันที่ …" (MKT-07).
 */
import { and, eq, ilike, inArray, isNotNull, max, min, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  dividendEvents,
  fundPeers,
  fxRates,
  instruments,
  portfolios,
  priceHistory,
  theses,
  transactions,
  watchFollows,
  watchlistItems,
  type ProviderRef,
} from '@/db/schema'
import { SAME_DIVIDEND_DAYS } from '@/domain/company-events'
import { addDays, addYears, diffDays, todayBkk, type ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market } from '@/domain/enums'
import { D } from '@/domain/money'
import { USDTHB, getLatestPrices, upsertPrice } from '@/server/core/prices'
import { AppError } from '@/server/errors'
import {
  MAX_PARALLEL,
  errorMessage,
  fxProvider,
  mapLimit,
  marketDataMode,
  providerFor,
  searchProviders,
  secEnabled,
  withTimeout,
  type ClosePoint,
  type DividendPoint,
  type InstrumentDetails,
  type MarketDataProvider,
} from './providers'
import { getFundCatalogue, candidateFromFund } from './providers/finnomena'

export type InstrumentRow = typeof instruments.$inferSelect

export type InstrumentCandidate = {
  /** set when the instrument already exists in our table */
  id?: string
  symbol: string
  market: Market
  name: string
  currency: Currency
  assetClass: AssetClass
  sector?: string | null
  amc?: string | null
  category?: string | null
  fundType?: string | null
  taxEligible?: boolean
  riskLevel?: number | null
  providerRef?: ProviderRef
  /** where the candidate came from: 'local' | 'yahoo' | 'finnomena' | 'sec' | 'mock' */
  source: string
}

export type RefreshStats = {
  instruments: number
  pricesWritten: number
  failed: { instrumentId: string; symbol: string; error: string }[]
}

/** How much history a new instrument gets (and the furthest a refresh ever reaches back). */
export const BACKFILL_YEARS = 5
/** A routine refresh re-reads this many days before the last stored close (late corrections, gaps). */
export const REFRESH_WINDOW_DAYS = 10
/** Fund facts (fees, risk level…) are re-read at most this often. */
const DETAIL_MAX_AGE_DAYS = 30
/** A fund without official (SEC) facts yet is asked again after this many days. */
const SEC_RETRY_DAYS = 7
/** `price_history.source` of the demo seed's placeholder series. */
const SYNTHETIC = 'synthetic'

/* ───────────────────────────── search ───────────────────────────── */

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)
/** SET and mai share one key: Yahoo cannot tell them apart. */
const candidateKey = (c: { symbol: string; market: Market }) =>
  `${c.market === 'MAI' ? 'SET' : c.market}:${c.symbol.trim().toLowerCase()}`

function candidateFromRow(r: InstrumentRow): InstrumentCandidate {
  return {
    id: r.id,
    symbol: r.symbol,
    market: r.market,
    name: r.name,
    currency: r.currency,
    assetClass: r.assetClass,
    sector: r.sector,
    amc: r.amc,
    category: r.category,
    fundType: r.fundType,
    taxEligible: r.taxEligible,
    riskLevel: r.riskLevel,
    providerRef: r.providerRef,
    source: 'local',
  }
}

/** 0 exact symbol · 1 symbol prefix · 2 symbol contains · 3 name contains · 4 provider's own match. */
function matchScore(c: InstrumentCandidate, q: string): number {
  const s = c.symbol.toLowerCase()
  if (s === q) return 0
  if (s.startsWith(q)) return 1
  if (s.includes(q)) return 2
  if (c.name.toLowerCase().includes(q)) return 3
  return 4
}

async function findRowsFor(cands: { symbol: string; market: Market }[]): Promise<Map<string, InstrumentRow>> {
  const out = new Map<string, InstrumentRow>()
  if (cands.length === 0) return out
  const symbols = [...new Set(cands.map((c) => c.symbol.trim().toLowerCase()))]
  const rows = await db
    .select()
    .from(instruments)
    .where(inArray(sql`lower(${instruments.symbol})`, symbols))
  for (const r of rows) out.set(candidateKey(r), r)
  return out
}

/** Type-ahead search across our instruments table and the live providers. */
export async function searchInstruments(
  query: string,
  opts: { market?: Market; limit?: number } = {},
): Promise<InstrumentCandidate[]> {
  const q = query.trim()
  if (!q) return []
  const limit = opts.limit ?? 20
  const like = `%${escapeLike(q)}%`
  const marketFilter = opts.market
    ? opts.market === 'SET' || opts.market === 'MAI'
      ? inArray(instruments.market, ['SET', 'MAI'])
      : eq(instruments.market, opts.market)
    : undefined

  const [local, ...remote] = await Promise.all([
    db
      .select()
      .from(instruments)
      .where(and(or(ilike(instruments.symbol, like), ilike(instruments.name, like)), marketFilter))
      .limit(60),
    ...searchProviders(opts.market).map((p) =>
      withTimeout(p.search(q, { market: opts.market, limit }), 7_000, `${p.id} search`).catch((err) => {
        console.warn(`[market] ${p.id} search failed: ${errorMessage(err)}`)
        return [] as InstrumentCandidate[]
      }),
    ),
  ])

  const merged = new Map<string, InstrumentCandidate>()
  for (const r of local) merged.set(candidateKey(r), candidateFromRow(r))
  const fresh = remote.flat().filter((c) => !merged.has(candidateKey(c)))
  // a provider hit may already be stored under a name the query did not match
  const stored = await findRowsFor(fresh)
  for (const c of fresh) {
    const key = candidateKey(c)
    if (merged.has(key)) continue
    const row = stored.get(key)
    merged.set(key, row ? candidateFromRow(row) : { ...c, id: undefined })
  }

  const ql = q.toLowerCase()
  return [...merged.values()]
    .map((c, i) => ({ c, i, score: matchScore(c, ql) + (c.id ? 0 : 0.5) }))
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.c)
}

/* ───────────────────────────── writing prices / dividends ───────────────────────────── */

async function writeCloses(instrumentId: string, closes: readonly ClosePoint[], source: string): Promise<number> {
  const rows = closes.map((c) => ({ instrumentId, date: c.date, close: D(c.close).toFixed(6), volume: c.volume ?? null, source }))
  for (let i = 0; i < rows.length; i += 1000) {
    await db
      .insert(priceHistory)
      .values(rows.slice(i, i + 1000))
      .onConflictDoUpdate({
        target: [priceHistory.instrumentId, priceHistory.date],
        set: {
          close: sql`excluded.close`,
          // today's provisional bar has no volume — it must not erase one stored earlier
          volume: sql`coalesce(excluded.volume, ${priceHistory.volume})`,
          source: sql`excluded.source`,
        },
      })
  }
  return rows.length
}

async function writeFx(points: readonly ClosePoint[], source: string): Promise<number> {
  const rows = points.map((c) => ({ pair: USDTHB, date: c.date, rate: D(c.close).toFixed(6), source }))
  for (let i = 0; i < rows.length; i += 1000) {
    await db
      .insert(fxRates)
      .values(rows.slice(i, i + 1000))
      .onConflictDoUpdate({
        target: [fxRates.pair, fxRates.date],
        set: { rate: sql`excluded.rate`, source: sql`excluded.source` },
      })
  }
  return rows.length
}

/**
 * Upserts dividend events of one instrument (key: instrument + XD date). Also the entry point
 * for hand-entered events (`source = 'manual'`).
 */
export async function storeDividends(
  inst: Pick<InstrumentRow, 'id' | 'currency'>,
  events: readonly DividendPoint[],
  source: string,
): Promise<number> {
  if (events.length === 0) return 0
  const rows = events.map((e) => ({
    instrumentId: inst.id,
    xdDate: e.xdDate,
    payDate: e.payDate,
    amountPerUnit: D(e.amount).toFixed(6),
    currency: inst.currency,
    source,
  }))
  await db
    .insert(dividendEvents)
    .values(rows)
    .onConflictDoUpdate({
      target: [dividendEvents.instrumentId, dividendEvents.xdDate],
      set: {
        amountPerUnit: sql`excluded.amount_per_unit`,
        // a source without pay dates (Yahoo) must not erase one the user or another source supplied
        payDate: sql`coalesce(excluded.pay_date, ${dividendEvents.payDate})`,
        source: sql`excluded.source`,
      },
    })
  return rows.length
}

type Stored = { last: ISODate | null; lastClose: string | null; firstSynthetic: ISODate | null }
const NOTHING_STORED: Stored = { last: null, lastClose: null, firstSynthetic: null }

async function storedState(instrumentIds: string[]): Promise<Map<string, Stored>> {
  const out = new Map<string, Stored>()
  if (instrumentIds.length === 0) return out
  const [ranges, latest] = await Promise.all([
    db
      .select({
        id: priceHistory.instrumentId,
        last: max(priceHistory.date),
        firstSynthetic: sql<ISODate | null>`min(${priceHistory.date}) filter (where ${priceHistory.source} = ${SYNTHETIC})`,
      })
      .from(priceHistory)
      .where(inArray(priceHistory.instrumentId, instrumentIds))
      .groupBy(priceHistory.instrumentId),
    getLatestPrices(instrumentIds),
  ])
  for (const r of ranges) {
    out.set(r.id, { last: r.last, firstSynthetic: r.firstSynthetic, lastClose: latest.get(r.id)?.close.toFixed(6) ?? null })
  }
  return out
}

/**
 * First date to ask the provider for.
 *  - explicit `backfillDays` wins;
 *  - nothing stored yet → the full back-fill;
 *  - otherwise a short window before the last stored close, so an outage of any length heals
 *    itself on the next successful run;
 *  - live data replaces the demo seed's synthetic placeholder series from its first day.
 */
function windowStart(today: ISODate, stored: Stored, backfillDays: number | undefined, live: boolean): ISODate {
  const floor = addYears(today, -BACKFILL_YEARS)
  let from: ISODate
  if (backfillDays && backfillDays > 0) from = addDays(today, -Math.ceil(backfillDays))
  else if (!stored.last) from = floor
  else from = addDays(stored.last < today ? stored.last : today, -REFRESH_WINDOW_DAYS)
  if (live && stored.firstSynthetic && stored.firstSynthetic < from) from = stored.firstSynthetic
  return from
}

/**
 * Mock mode on top of seeded demo data: keep the seeded series and only append new days,
 * rescaled so the mock walk continues from the last seeded close instead of jumping to an
 * unrelated price level. (Synthetic numbers, not money maths.)
 */
function continueSeeded(closes: ClosePoint[], stored: Stored): ClosePoint[] {
  if (!stored.last || !stored.lastClose) return closes
  const anchor = [...closes].reverse().find((c) => c.date <= stored.last!)
  if (!anchor) return closes.filter((c) => c.date > stored.last!)
  const factor = D(stored.lastClose).div(anchor.close)
  return closes
    .filter((c) => c.date > stored.last!)
    .map((c) => ({ ...c, close: factor.times(c.close).toDecimalPlaces(4).toNumber() }))
}

/** Fetches and stores one instrument's closes. Throws on provider failure / no data. */
async function refreshOne(
  inst: InstrumentRow,
  provider: MarketDataProvider,
  today: ISODate,
  stored: Stored,
  backfillDays?: number,
): Promise<{ written: number; dividends: DividendPoint[]; name?: string }> {
  const live = provider.id !== 'mock'
  const from = windowStart(today, stored, backfillDays, live)
  const result = await provider.history(inst, from, today)
  let closes = result.closes
  if (closes.length === 0) throw new Error('no prices returned')
  if (!live && stored.firstSynthetic) closes = continueSeeded(closes, stored)
  const written = await writeCloses(inst.id, closes, result.source ?? provider.id)
  if (live && stored.firstSynthetic) {
    // seeded days the real market was closed on would otherwise linger between real closes
    await db.delete(priceHistory).where(and(eq(priceHistory.instrumentId, inst.id), eq(priceHistory.source, SYNTHETIC)))
  }
  return { written, dividends: result.dividends, name: result.info?.name }
}

/* ───────────────────────────── instruments ───────────────────────────── */

const normalizeSymbol = (symbol: string, market: Market) =>
  market === 'TH_FUND' || market === 'CASH' ? symbol.trim() : symbol.trim().toUpperCase()

async function findBySymbolMarket(symbol: string, market: Market): Promise<InstrumentRow | undefined> {
  const rows = await db
    .select()
    .from(instruments)
    .where(and(eq(sql`lower(${instruments.symbol})`, symbol.trim().toLowerCase()), eq(instruments.market, market)))
  return rows.find((r) => r.symbol === symbol) ?? rows[0]
}

async function instrumentById(id: string): Promise<InstrumentRow | undefined> {
  const [row] = await db.select().from(instruments).where(eq(instruments.id, id))
  return row
}

/** Stores provider facts on the row. `initial` also lets the provider correct the asset class. */
async function applyDetails(row: InstrumentRow, details: InstrumentDetails, source: string, initial = false) {
  await db
    .update(instruments)
    .set({
      amc: details.amc ?? row.amc,
      category: details.category ?? row.category,
      riskLevel: details.riskLevel ?? row.riskLevel,
      sector: details.sector ?? row.sector,
      fundType: details.fundType === undefined ? row.fundType : details.fundType,
      taxEligible: details.taxEligible ?? row.taxEligible,
      assetClass: initial && details.assetClass ? details.assetClass : row.assetClass,
      providerRef: { ...row.providerRef, ...dropUndefined(details.providerRef ?? {}) },
      meta: {
        ...row.meta,
        ...details.meta,
        detailFetchedAt: todayBkk(),
        detailSource: source,
        ...(row.market === 'TH_FUND' && secEnabled() ? { secCheckedAt: todayBkk() } : {}),
      },
    })
    .where(eq(instruments.id, row.id))
}

const dropUndefined = <T extends Record<string, unknown>>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>

/** Facts + ~5 years of prices + dividends for a brand-new instrument. Best effort, never throws. */
async function initialiseInstrument(row: InstrumentRow): Promise<void> {
  const provider = providerFor(row)
  if (!provider) return
  const today = todayBkk()
  const warn = (what: string) => (err: unknown) => console.warn(`[market] ${row.symbol}: ${what} failed — ${errorMessage(err)}`)

  await provider
    .details(row)
    .then((d) => (d ? applyDetails(row, d, provider.id, true) : undefined))
    .catch(warn('details'))

  const fetched = await refreshOne(row, provider, today, NOTHING_STORED).catch(warn('price back-fill'))
  if (fetched?.name && row.name === row.symbol) {
    await db.update(instruments).set({ name: fetched.name }).where(eq(instruments.id, row.id)).catch(warn('rename'))
  }
  const dividends =
    fetched && fetched.dividends.length > 0
      ? fetched.dividends
      : await provider.dividends(row, addYears(today, -BACKFILL_YEARS), today).catch((err) => {
          warn('dividends')(err)
          return [] as DividendPoint[]
        })
  await storeDividends(row, dividends, provider.id).catch(warn('dividend write'))
}

/**
 * Returns the instrument row for a candidate, creating it (and back-filling ~5 years of
 * prices + dividends, best effort) when it does not exist yet. Idempotent: an existing row
 * (same symbol + market) is returned untouched.
 */
export async function ensureInstrument(candidate: InstrumentCandidate): Promise<InstrumentRow> {
  if (candidate.id) {
    const row = await instrumentById(candidate.id)
    if (row) return row
  }
  const symbol = normalizeSymbol(candidate.symbol, candidate.market)
  if (!symbol) throw new AppError('VALIDATION', 'ต้องระบุชื่อย่อหลักทรัพย์')
  const existing = await findBySymbolMarket(symbol, candidate.market)
  if (existing) return existing

  const fundType = candidate.fundType ?? null
  const [created] = await db
    .insert(instruments)
    .values({
      symbol,
      market: candidate.market,
      name: candidate.name.trim() || symbol,
      currency: candidate.currency,
      assetClass: candidate.assetClass,
      sector: candidate.sector ?? null,
      amc: candidate.amc ?? null,
      category: candidate.category ?? null,
      fundType,
      taxEligible: candidate.taxEligible ?? false,
      riskLevel: candidate.riskLevel ?? null,
      providerRef: dropUndefined(candidate.providerRef ?? {}),
      manualPrice: candidate.market === 'CASH',
    })
    .onConflictDoNothing()
    .returning()
  // lost a race with a parallel request: the winner is doing the back-fill
  if (!created) {
    const winner = await findBySymbolMarket(symbol, candidate.market)
    if (!winner) throw new Error(`cannot create instrument ${symbol}`)
    return winner
  }
  await withTimeout(initialiseInstrument(created), 45_000, `${symbol} back-fill`).catch((err) =>
    console.warn(`[market] ${symbol}: ${errorMessage(err)}`),
  )
  return (await instrumentById(created.id)) ?? created
}

/** Creates a manual instrument (user-entered prices) such as a deposit or an unlisted fund. */
export async function createManualInstrument(input: {
  symbol: string
  name: string
  market: Market
  currency: Currency
  assetClass: AssetClass
  initialPrice?: number
}): Promise<InstrumentRow> {
  const symbol = normalizeSymbol(input.symbol, input.market)
  if (!symbol) throw new AppError('VALIDATION', 'ต้องระบุชื่อย่อ', { symbol: 'ต้องระบุชื่อย่อ' })
  if (input.initialPrice !== undefined && !(input.initialPrice > 0)) {
    throw new AppError('VALIDATION', 'ราคาต้องมากกว่า 0', { initialPrice: 'ราคาต้องมากกว่า 0' })
  }
  if (await findBySymbolMarket(symbol, input.market)) {
    throw new AppError('CONFLICT', `มี "${symbol}" อยู่แล้ว เลือกจากรายการค้นหาได้เลย`, { symbol: 'ชื่อย่อนี้มีอยู่แล้ว' })
  }
  const [row] = await db
    .insert(instruments)
    .values({
      symbol,
      market: input.market,
      name: input.name.trim() || symbol,
      currency: input.currency,
      assetClass: input.assetClass,
      manualPrice: true,
    })
    .returning()
  if (input.initialPrice !== undefined) await upsertPrice(row!.id, todayBkk(), input.initialPrice, 'manual')
  return row!
}

/**
 * The instrument behind a portfolio's `benchmarkSymbol` (`^GSPC`, `VOO`, `^SET.BK`, `PTT.BK`,
 * a Thai fund code…), created and back-filled on first use.
 */
export async function ensureBenchmarkInstrument(benchmarkSymbol: string): Promise<InstrumentRow> {
  const s = benchmarkSymbol.trim()
  if (!s) throw new AppError('VALIDATION', 'ต้องระบุ benchmark')
  const lower = s.toLowerCase()
  const known = await db
    .select()
    .from(instruments)
    .where(or(eq(sql`lower(${instruments.symbol})`, lower), eq(sql`lower(${instruments.providerRef}->>'yahoo')`, lower)))
  const order: Market[] = ['INDEX', 'US', 'SET', 'MAI', 'TH_FUND', 'CASH']
  known.sort((a, b) => order.indexOf(a.market) - order.indexOf(b.market))
  if (known[0]) return known[0]

  const upper = s.toUpperCase()
  if (upper.startsWith('^')) {
    const thai = upper.endsWith('.BK')
    return ensureInstrument({
      symbol: upper, market: 'INDEX', name: upper, currency: thai ? 'THB' : 'USD', assetClass: 'OTHER',
      providerRef: { yahoo: upper }, source: 'benchmark',
    })
  }
  if (upper.endsWith('.BK')) {
    const symbol = upper.slice(0, -3)
    return ensureInstrument({
      symbol, market: 'SET', name: symbol, currency: 'THB', assetClass: 'EQUITY', providerRef: { yahoo: upper }, source: 'benchmark',
    })
  }
  if (marketDataMode() === 'live') {
    const fund = await getFundCatalogue()
      .then((c) => {
        const f = c.byCode.get(upper)
        return f ? candidateFromFund(f, c.categories) : undefined
      })
      .catch(() => undefined)
    if (fund) return ensureInstrument(fund)
  }
  return ensureInstrument({
    symbol: upper, market: 'US', name: upper, currency: 'USD', assetClass: 'ETF', providerRef: { yahoo: upper }, source: 'benchmark',
  })
}

/**
 * Ids of every instrument the app needs prices for: referenced by a transaction, a watchlist
 * item, a thesis or a fund-peer pair. (Benchmarks are added by `refreshPrices`.)
 */
export async function trackedInstrumentIds(): Promise<string[]> {
  const [tx, watch, follows, thesis, peers] = await Promise.all([
    db.selectDistinct({ id: transactions.instrumentId }).from(transactions).where(isNotNull(transactions.instrumentId)),
    db.selectDistinct({ id: watchlistItems.instrumentId }).from(watchlistItems),
    db.selectDistinct({ id: watchFollows.instrumentId }).from(watchFollows),
    db.selectDistinct({ id: theses.instrumentId }).from(theses),
    db.select({ a: fundPeers.instrumentId, b: fundPeers.peerInstrumentId }).from(fundPeers),
  ])
  const ids = new Set<string>()
  for (const r of [...tx, ...watch, ...follows, ...thesis]) if (r.id) ids.add(r.id)
  for (const r of peers) ids.add(r.a).add(r.b)
  return [...ids]
}

async function benchmarkSymbols(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ s: portfolios.benchmarkSymbol })
    .from(portfolios)
    .where(isNotNull(portfolios.benchmarkSymbol))
  return rows.map((r) => r.s?.trim() ?? '').filter(Boolean)
}

/* ───────────────────────────── refresh jobs ───────────────────────────── */

/**
 * Fetches the latest closes for every tracked instrument (held, watch-listed, peers,
 * benchmarks) — or just `instrumentIds`. Never throws for a provider failure: failures are
 * reported in `failed` and the previous price stays in use (MKT-07).
 *
 * Window: `backfillDays` back from today when given; otherwise from 10 days before the last
 * stored close (or ~5 years for an instrument without history).
 */
export async function refreshPrices(opts: { instrumentIds?: string[]; backfillDays?: number } = {}): Promise<RefreshStats> {
  const stats: RefreshStats = { instruments: 0, pricesWritten: 0, failed: [] }
  const today = todayBkk()
  const ids = new Set(opts.instrumentIds ?? (await trackedInstrumentIds()))

  if (!opts.instrumentIds) {
    // benchmarks are plain symbols on the portfolio — make sure they exist as instruments
    for (const symbol of await benchmarkSymbols()) {
      try {
        ids.add((await ensureBenchmarkInstrument(symbol)).id)
      } catch (err) {
        stats.failed.push({ instrumentId: `benchmark:${symbol}`, symbol, error: errorMessage(err) })
      }
    }
  }
  if (ids.size === 0) return stats

  const rows = await db.select().from(instruments).where(inArray(instruments.id, [...ids]))
  const targets = rows.flatMap((row) => {
    const provider = providerFor(row)
    return provider ? [{ row, provider }] : []
  })
  stats.instruments = targets.length
  const stored = await storedState(targets.map((t) => t.row.id))

  await mapLimit(targets, MAX_PARALLEL, async ({ row, provider }) => {
    try {
      const r = await refreshOne(row, provider, today, stored.get(row.id) ?? NOTHING_STORED, opts.backfillDays)
      stats.pricesWritten += r.written
    } catch (err) {
      stats.failed.push({ instrumentId: row.id, symbol: row.symbol, error: errorMessage(err) })
    }
  })

  // fund facts age slowly — top them up a few at a time, never at the cost of the price run
  await refreshFundDetails({ instrumentIds: targets.map((t) => t.row.id), maxPerRun: 8 }).catch((err) =>
    console.warn(`[market] fund details: ${errorMessage(err)}`),
  )
  return stats
}

/** USD/THB daily rates (MKT-02). */
export async function refreshFx(opts: { backfillDays?: number } = {}): Promise<{ written: number; error?: string }> {
  try {
    const today = todayBkk()
    const provider = fxProvider()
    const live = provider.id !== 'mock'
    const [range] = await db
      .select({
        last: max(fxRates.date),
        firstSynthetic: sql<ISODate | null>`min(${fxRates.date}) filter (where ${fxRates.source} = ${SYNTHETIC})`,
      })
      .from(fxRates)
      .where(eq(fxRates.pair, USDTHB))
    let lastClose: string | null = null
    if (range?.last) {
      const [row] = await db
        .select({ rate: fxRates.rate })
        .from(fxRates)
        .where(and(eq(fxRates.pair, USDTHB), eq(fxRates.date, range.last)))
      lastClose = row?.rate ?? null
    }
    const stored: Stored = { last: range?.last ?? null, firstSynthetic: range?.firstSynthetic ?? null, lastClose }
    let points = await provider.usdThb(windowStart(today, stored, opts.backfillDays, live), today)
    if (points.length === 0) return { written: 0, error: 'no rates returned' }
    if (!live && stored.firstSynthetic) points = continueSeeded(points, stored)
    const written = await writeFx(points, provider.id)
    if (live && stored.firstSynthetic) {
      await db.delete(fxRates).where(and(eq(fxRates.pair, USDTHB), eq(fxRates.source, SYNTHETIC)))
    }
    return { written }
  } catch (err) {
    return { written: 0, error: errorMessage(err) }
  }
}

/**
 * XD / pay dates and amounts (MKT-03) for tracked instruments (or `instrumentIds`). Yahoo
 * knows the XD date and amount but not the pay date (stored as null); Finnomena gives both
 * for Thai funds. Provider failures are reported in `failed`, never thrown.
 */
export async function refreshDividends(
  opts: { instrumentIds?: string[]; /** fetch the whole back-fill window even if events are stored */ backfill?: boolean } = {},
): Promise<{ written: number; failed?: RefreshStats['failed'] }> {
  const today = todayBkk()
  const ids = opts.instrumentIds ?? (await trackedInstrumentIds())
  if (ids.length === 0) return { written: 0 }
  const rows = await db.select().from(instruments).where(inArray(instruments.id, ids))
  // only events from a provider count as "back-filled" — hand-entered or seeded events do not
  const have = new Set(
    (
      await db
        .selectDistinct({ id: dividendEvents.instrumentId, source: dividendEvents.source })
        .from(dividendEvents)
        .where(inArray(dividendEvents.instrumentId, ids))
    ).map((r) => `${r.id}:${r.source}`),
  )
  let written = 0
  const failed: RefreshStats['failed'] = []
  await mapLimit(rows, MAX_PARALLEL, async (row) => {
    const provider = providerFor(row)
    if (!provider || row.market === 'INDEX') return
    try {
      // first time: the whole back-fill window; afterwards the last ~13 months are enough
      const from =
        !opts.backfill && have.has(`${row.id}:${provider.id}`) ? addDays(today, -400) : addYears(today, -BACKFILL_YEARS)
      const events = await absorbAnnounced(row.id, await provider.dividends(row, from, today))
      written += await storeDividends(row, events, provider.id)
    } catch (err) {
      failed.push({ instrumentId: row.id, symbol: row.symbol, error: errorMessage(err) })
    }
  })
  return failed.length > 0 ? { written, failed } : { written }
}

/**
 * A dividend added ahead of time from FMP's declared list (`./company-events`) may carry an
 * ex-date a day or two off the one the price source reports once it is past. The price source's
 * event replaces it: the announced row is dropped and its pay date carried over.
 */
async function absorbAnnounced(instrumentId: string, events: DividendPoint[]): Promise<DividendPoint[]> {
  if (events.length === 0) return events
  const announced = await db
    .select({ id: dividendEvents.id, xdDate: dividendEvents.xdDate, payDate: dividendEvents.payDate })
    .from(dividendEvents)
    .where(and(eq(dividendEvents.instrumentId, instrumentId), eq(dividendEvents.source, 'fmp')))
  if (announced.length === 0) return events
  const out = events.map((e) => ({ ...e }))
  for (const a of announced) {
    if (out.some((e) => e.xdDate === a.xdDate)) continue
    const near = out.find((e) => Math.abs(diffDays(e.xdDate, a.xdDate)) <= SAME_DIVIDEND_DAYS)
    if (!near) continue
    near.payDate ??= a.payDate
    await db.delete(dividendEvents).where(eq(dividendEvents.id, a.id))
  }
  return out
}

/**
 * Fund facts for Thai funds (MKT-04): AMC, AIMC category, risk level, tax type, policy, fees →
 * `instruments` columns + `meta` (official SEC facts in `meta.sec`). Skips funds read within the
 * last 30 days unless `force` — or, once SEC_API_KEY is set, a fund still without `meta.sec`
 * that was last checked over a week ago.
 */
export async function refreshFundDetails(
  opts: { instrumentIds?: string[]; force?: boolean; maxPerRun?: number } = {},
): Promise<{ updated: number; failed: RefreshStats['failed'] }> {
  const today = todayBkk()
  const cutoff = addDays(today, -DETAIL_MAX_AGE_DAYS)
  const secCutoff = addDays(today, -SEC_RETRY_DAYS)
  const sec = secEnabled()
  const fresh = (r: InstrumentRow) => typeof r.meta.detailFetchedAt === 'string' && r.meta.detailFetchedAt >= cutoff
  const missingSec = (r: InstrumentRow) =>
    sec && !r.meta.sec && !(typeof r.meta.secCheckedAt === 'string' && r.meta.secCheckedAt >= secCutoff)
  const rows = await db
    .select()
    .from(instruments)
    .where(and(eq(instruments.market, 'TH_FUND'), opts.instrumentIds ? inArray(instruments.id, opts.instrumentIds) : undefined))
  const due = rows
    .filter((r) => providerFor(r))
    .filter((r) => opts.force || !fresh(r) || missingSec(r))
    .slice(0, opts.maxPerRun ?? Number.POSITIVE_INFINITY)
  let updated = 0
  const failed: RefreshStats['failed'] = []
  await mapLimit(due, MAX_PARALLEL, async (row) => {
    const provider = providerFor(row)!
    try {
      const details = await provider.details(row)
      if (!details) return
      await applyDetails(row, details, provider.id)
      updated += 1
    } catch (err) {
      failed.push({ instrumentId: row.id, symbol: row.symbol, error: errorMessage(err) })
    }
  })
  return { updated, failed }
}

/**
 * Close of the instrument on or before `date` — used to prefill forms. Asks the provider
 * first; when it cannot answer (manual instrument, outage) the stored history is used.
 */
export async function quoteOn(instrumentId: string, date: ISODate): Promise<{ close: number; date: ISODate } | null> {
  const row = await instrumentById(instrumentId)
  if (!row) return null
  const provider = providerFor(row)
  if (provider) {
    try {
      const { closes } = await withTimeout(provider.history(row, addDays(date, -REFRESH_WINDOW_DAYS), date), 10_000, 'quote')
      const hit = closes.filter((c) => c.date <= date).at(-1)
      if (hit) return { close: hit.close, date: hit.date }
    } catch (err) {
      console.warn(`[market] quote ${row.symbol} @ ${date}: ${errorMessage(err)}`)
    }
  }
  const stored = (await getLatestPrices([instrumentId], date)).get(instrumentId)
  return stored ? { close: stored.close.toNumber(), date: stored.date } : null
}

/** Earliest and latest stored close date of an instrument (null when it has no history). */
export async function storedPriceRange(instrumentId: string): Promise<{ first: ISODate; last: ISODate } | null> {
  const [r] = await db
    .select({ first: min(priceHistory.date), last: max(priceHistory.date) })
    .from(priceHistory)
    .where(eq(priceHistory.instrumentId, instrumentId))
  return r?.first && r.last ? { first: r.first, last: r.last } : null
}
