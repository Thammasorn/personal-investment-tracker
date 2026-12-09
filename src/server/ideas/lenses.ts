/**
 * Strategy-lens board (IDEA-01, IDEA-03, IDEA-04 proposed): every stock / ETF the owner holds,
 * follows or has a buy plan for, seen through each lens, plus the market regime per region.
 *
 * Nothing is stored — the board is derived on read from prices, dividends and stored
 * fundamentals, so it can never disagree with them. It states facts only; what to do with a
 * name is Claude's research and the owner's decision.
 */
import { cache } from 'react'
import { and, eq, gte, inArray, min } from 'drizzle-orm'
import { db } from '@/db'
import { dividendEvents, instruments, priceHistory } from '@/db/schema'
import { addDays, addYears, todayBkk, type ISODate } from '@/domain/dates'
import { DEFAULT_REGIME_INDICES } from '@/domain/defaults'
import type { AssetClass, Currency, Market } from '@/domain/enums'
import {
  applicableLenses,
  evaluateLenses,
  marketRegime,
  priceFacts,
  regimeMarketOf,
  rsPercentiles,
  type LensBar,
  type LensResult,
  type MarketRegime,
  type PriceFacts,
  type RegimeMarket,
} from '@/domain/lenses'
import { resolveIdeaSettings, type IdeaSettingsResolved } from '@/domain/stock-ideas'
import { resolveLensThresholds } from '@/domain/lenses'
import { getBars } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { getValuation, type Valuation } from '@/server/core/valuation'
import { getFundamentals } from '@/server/market/fundamentals'
import { fundamentalsProviderFor } from '@/server/market/providers'
import { getRegimeIndexRows } from '@/server/market/regime'
import { getWatchlistInstrumentsForAi } from '@/server/watch/ai-contract'

/** Days of bars the lenses need: 12 months of momentum / volatility + a 200-day average with room for holidays. */
export const LENS_BAR_DAYS = 430
const DIVIDEND_YEARS = 5

export type LensRow = {
  instrumentId: string
  symbol: string
  name: string
  market: Market
  assetClass: AssetClass
  currency: Currency
  sector: string | null
  held: boolean
  /** followed or on an active buy plan */
  followed: boolean
  /** % of the owner's total value (0 when not held) */
  weightOfTotalPct: number
  price: number | null
  priceDate: ISODate | null
  mom12_1: number | null
  fromHighPct: number | null
  /** percentile of the 12-1 return inside the owner's list; null when the list is too small */
  rsPercentile: number | null
  regimeMarket: RegimeMarket | null
  lenses: LensResult[]
  fundamentals: {
    /** statements can be fetched for this instrument (a listed single stock) */
    available: boolean
    /** latest fiscal period the figures belong to */
    asOf: ISODate | null
    fetchedOn: ISODate | null
    error: string | null
  }
}

export type IdeasBoard = {
  today: ISODate
  rows: LensRow[]
  regimes: MarketRegime[]
  settings: IdeaSettingsResolved
  /** oldest price date among the rows — "ข้อมูล ณ วันที่" (MKT-07) */
  priceAsOf: ISODate | null
}

const negate = (v: number | null): number | null => (v === null ? null : -v)

type Inst = { id: string; symbol: string; name: string; market: Market; assetClass: AssetClass; currency: Currency; sector: string | null; manualPrice: boolean }

async function loadFacts(ids: string[], today: ISODate) {
  const from = addDays(today, -LENS_BAR_DAYS)
  const [bars, starts, dividends, fundamentals] = await Promise.all([
    getBars(ids, from, today),
    ids.length
      ? db
          .select({ id: priceHistory.instrumentId, first: min(priceHistory.date) })
          .from(priceHistory)
          .where(inArray(priceHistory.instrumentId, ids))
          .groupBy(priceHistory.instrumentId)
      : [],
    ids.length
      ? db
          .select({ id: dividendEvents.instrumentId, xdDate: dividendEvents.xdDate, amount: dividendEvents.amountPerUnit })
          .from(dividendEvents)
          .where(and(inArray(dividendEvents.instrumentId, ids), gte(dividendEvents.xdDate, addYears(today, -DIVIDEND_YEARS - 1))))
      : [],
    getFundamentals(ids),
  ])
  const divs = new Map<string, { xdDate: ISODate; amount: number }[]>()
  for (const d of dividends) {
    let list = divs.get(d.id)
    if (!list) divs.set(d.id, (list = []))
    list.push({ xdDate: d.xdDate, amount: Number(d.amount) })
  }
  return { bars, starts: new Map(starts.map((s) => [s.id, s.first])), divs, fundamentals }
}

async function loadRegimeBars(today: ISODate) {
  const index = await getRegimeIndexRows()
  const ids = [index.US?.id, index.TH?.id, index.VIX?.id].filter((v): v is string => !!v)
  const bars = await getBars(ids, addDays(today, -LENS_BAR_DAYS), today)
  const of = (id: string | undefined): LensBar[] => (id ? (bars.get(id) ?? []) : [])
  return { US: of(index.US?.id), TH: of(index.TH?.id), VIX: of(index.VIX?.id) }
}

function regimesOf(today: ISODate, indexBars: { US: LensBar[]; TH: LensBar[]; VIX: LensBar[] }, facts: { market: RegimeMarket | null; p: PriceFacts }[], settings: IdeaSettingsResolved): MarketRegime[] {
  const breadth = (m: RegimeMarket) => {
    const known = facts.filter((f) => f.market === m && f.p.last !== null && f.p.sma200 !== null)
    return { above: known.filter((f) => f.p.last! > f.p.sma200!).length, total: known.length }
  }
  const vix = indexBars.VIX.at(-1) ?? null
  return (['US', 'TH'] as const).map((market) =>
    marketRegime(
      { market, indexSymbol: DEFAULT_REGIME_INDICES[market], today, indexBars: indexBars[market], vix: market === 'US' ? vix : null, breadth: breadth(market) },
      settings.thresholds,
    ),
  )
}

/** The whole board. `valuation` / `today` are for jobs and tests; pages use `getIdeasBoard`. */
export async function computeIdeasBoard(userId: string, opts: { valuation?: Valuation; today?: ISODate } = {}): Promise<IdeasBoard> {
  const [valuation, watched, settingsRow] = await Promise.all([
    opts.valuation ?? getValuation(userId),
    getWatchlistInstrumentsForAi(userId),
    getSettings(userId),
  ])
  const today = opts.today ?? valuation.today
  const settings = resolveIdeaSettings(settingsRow.ideaSettings)

  const weight = new Map<string, number>()
  for (const p of valuation.portfolios) for (const h of p.holdings) if (h.quantity > 0) weight.set(h.instrumentId, (weight.get(h.instrumentId) ?? 0) + h.weightOfTotalPct)
  const followedIds = new Set(watched.map((w) => w.instrumentId))
  const ids = [...new Set([...weight.keys(), ...followedIds])]
  const insts: Inst[] = ids.length
    ? (await db.select().from(instruments).where(inArray(instruments.id, ids))).filter((i) => applicableLenses(i.assetClass, i.market).length > 0)
    : []

  const [facts, indexBars] = await Promise.all([loadFacts(insts.map((i) => i.id), today), loadRegimeBars(today)])
  const price = new Map(insts.map((i) => [i.id, priceFacts(facts.bars.get(i.id) ?? [], today)]))
  const t = resolveLensThresholds(settings.thresholds)
  const rs = rsPercentiles(insts.map((i) => ({ id: i.id, value: price.get(i.id)!.mom12_1 })), t.minUniverseForRank)
  // calmest = highest rank, so the volatility is ranked upside down
  const calm = rsPercentiles(insts.map((i) => ({ id: i.id, value: negate(price.get(i.id)!.vol1y) })), t.minUniverseForRank)
  const regimes = regimesOf(today, indexBars, insts.map((i) => ({ market: regimeMarketOf(i.market), p: price.get(i.id)! })), settings)
  const regimeOf = (m: RegimeMarket | null) => regimes.find((r) => r.market === m)?.state ?? null

  const rows = insts
    .map((i) => rowOf(i, { today, facts, price: price.get(i.id)!, indexBars, rsPercentile: rs.get(i.id) ?? null, calmPercentile: calm.get(i.id) ?? null, regime: regimeOf(regimeMarketOf(i.market)), settings, held: weight.has(i.id), followed: followedIds.has(i.id), weight: weight.get(i.id) ?? 0 }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
  const dates = rows.map((r) => r.priceDate).filter((d): d is ISODate => !!d)
  return { today, rows, regimes, settings, priceAsOf: dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null }
}

type RowCtx = {
  today: ISODate
  facts: Awaited<ReturnType<typeof loadFacts>>
  price: PriceFacts
  indexBars: { US: LensBar[]; TH: LensBar[] }
  rsPercentile: number | null
  calmPercentile: number | null
  regime: MarketRegime['state'] | null
  settings: IdeaSettingsResolved
  held: boolean
  followed: boolean
  weight: number
}

function rowOf(i: Inst, c: RowCtx): LensRow {
  const market = regimeMarketOf(i.market)
  const stored = c.facts.fundamentals.get(i.id)
  const lenses = evaluateLenses(
    {
      today: c.today,
      assetClass: i.assetClass,
      market: i.market,
      currency: i.currency,
      sector: i.sector,
      bars: c.facts.bars.get(i.id) ?? [],
      historyStart: c.facts.starts.get(i.id) ?? null,
      indexBars: market ? c.indexBars[market] : [],
      dividends: c.facts.divs.get(i.id) ?? [],
      fundamentals: stored?.data ?? null,
      rsPercentile: c.rsPercentile,
      calmPercentile: c.calmPercentile,
      regime: c.regime,
    },
    c.settings.thresholds,
  )
  return {
    instrumentId: i.id,
    symbol: i.symbol,
    name: i.name,
    market: i.market,
    assetClass: i.assetClass,
    currency: i.currency,
    sector: i.sector,
    held: c.held,
    followed: c.followed,
    weightOfTotalPct: Math.round(c.weight * 100) / 100,
    price: c.price.last,
    priceDate: c.price.asOf,
    mom12_1: c.price.mom12_1,
    fromHighPct: c.price.fromHighPct,
    rsPercentile: c.rsPercentile,
    regimeMarket: market,
    lenses,
    fundamentals: {
      available: fundamentalsProviderFor(i) !== null,
      asOf: stored?.quarterEnd ?? stored?.periodEnd ?? null,
      fetchedOn: stored?.fetchedAt ? todayBkk(stored.fetchedAt) : null,
      error: stored?.error ?? null,
    },
  }
}

/** Request-memoised board — the page, its cards and the instrument slot share one computation. */
export const getIdeasBoard = cache((userId: string): Promise<IdeasBoard> => computeIdeasBoard(userId))

export async function getMarketRegimes(userId: string): Promise<MarketRegime[]> {
  return (await getIdeasBoard(userId)).regimes
}

/**
 * Lenses of one instrument (instrument page). On the board → that row; otherwise it is scored
 * alone, without a rank inside the owner's list. Null when no lens applies (funds, indices, cash).
 */
export async function getInstrumentLenses(userId: string, instrumentId: string): Promise<LensRow | null> {
  // funds, indices and cash have no lens — answer before computing the whole board
  const [inst] = await db.select().from(instruments).where(eq(instruments.id, instrumentId))
  if (!inst || applicableLenses(inst.assetClass, inst.market).length === 0) return null
  const board = await getIdeasBoard(userId)
  const onBoard = board.rows.find((r) => r.instrumentId === instrumentId)
  if (onBoard) return onBoard
  const [facts, indexBars] = await Promise.all([loadFacts([inst.id], board.today), loadRegimeBars(board.today)])
  const market = regimeMarketOf(inst.market)
  return rowOf(inst, {
    today: board.today,
    facts,
    price: priceFacts(facts.bars.get(inst.id) ?? [], board.today),
    indexBars,
    rsPercentile: null,
    calmPercentile: null,
    regime: board.regimes.find((r) => r.market === market)?.state ?? null,
    settings: board.settings,
    held: false,
    followed: false,
    weight: 0,
  })
}
