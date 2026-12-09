/**
 * "หุ้นที่ติดตาม" — stocks / ETFs / funds the user follows without holding them (WATCH-05, card
 * "ติดตามหุ้น"). The list is the explicit follows (`watch_follows`) plus the instruments of active
 * buy plans that are not held, each with a price snapshot from stored history (no extra API):
 * day move, 1M / 3M / YTD / 1Y returns, distance from the 1-year high, volatility and the 1Y
 * return of the matching portfolio benchmark. Followed instruments are part of the daily price
 * refresh (`trackedInstrumentIds`) and of the AI research queue (`getWatchlistInstrumentsForAi`).
 */
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, theses, watchFollows } from '@/db/schema'
import { addDays, type ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market, PortfolioType } from '@/domain/enums'
import { computePerformance } from '@/domain/performance'
import { getPriceSeries, type PricePoint } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { getValuation, type Valuation } from '@/server/core/valuation'
import { notFound } from '@/server/errors'
import { listBuyPlans } from './buy-plans'
import { isWatched, resolveBenchmarks } from './health'
import { thesisNotes, thesisViewOf, type ThesisView } from './thesis'

/** 1 year for the returns and the high, plus slack for the close the 1Y return is measured from */
const HISTORY_DAYS = 365 + 45
const SPARK_POINTS = 60
const OPEN_PLAN = ['WATCHING', 'READY', 'PAUSED'] as const
/** benchmark of a followed instrument = the benchmark of the user's watched portfolio for its market */
const PORTFOLIO_TYPE_FOR: Partial<Record<Market, PortfolioType>> = { US: 'US_STOCK', SET: 'TH_STOCK', MAI: 'TH_STOCK', TH_FUND: 'MUTUAL_FUND' }
const r2 = (n: number) => Math.round(n * 100) / 100

export type FollowView = {
  instrumentId: string
  symbol: string
  name: string
  market: Market
  assetClass: AssetClass
  currency: Currency
  sector: string | null
  /** followed explicitly (false = only shown because of an open buy plan) */
  followed: boolean
  followedAt: string | null
  note: string | null
  /** open buy plan for the instrument, if any */
  plan: { id: string; status: (typeof OPEN_PLAN)[number]; near: boolean } | null
  /** bought since — still listed while it is followed */
  held: boolean
  price: number | null
  priceDate: ISODate | null
  dayChangePct: number | null
  ret1m: number | null
  ret3m: number | null
  retYtd: number | null
  ret1y: number | null
  /** current fall from the highest close of the last year, % (≤ 0) */
  fromHighPct: number | null
  high1y: number | null
  vol1y: number | null
  benchmark: { symbol: string; ret1y: number | null } | null
  /** closes of the last year, thinned to ≤ 60 points, oldest first */
  spark: number[]
  thesis: ThesisView
}

export type FollowInput = { instrumentId: string; note?: string | null }

function thin(series: PricePoint[], n: number): number[] {
  if (series.length <= n) return series.map((p) => p.value.toNumber())
  const step = (series.length - 1) / (n - 1)
  return Array.from({ length: n }, (_, i) => series[Math.round(i * step)]!.value.toNumber())
}

function highOf(series: PricePoint[], from: ISODate): number | null {
  let max: number | null = null
  for (const p of series) if (p.date >= from && (max === null || p.value.toNumber() > max)) max = p.value.toNumber()
  return max
}

/** The follow list: explicit follows + not-held instruments of open buy plans, A → Z. */
export async function listFollows(userId: string, valuation?: Valuation): Promise<FollowView[]> {
  const v = valuation ?? (await getValuation(userId))
  const today = v.today
  const [follows, plans, settings] = await Promise.all([
    db.select().from(watchFollows).where(eq(watchFollows.userId, userId)).orderBy(asc(watchFollows.createdAt)),
    listBuyPlans(userId, v),
    getSettings(userId),
  ])
  const held = new Map<string, { weightOfTotalPct: number; valueThb: number }>()
  for (const p of v.portfolios)
    for (const h of p.holdings) {
      const cur = held.get(h.instrumentId)
      held.set(h.instrumentId, { weightOfTotalPct: (cur?.weightOfTotalPct ?? 0) + h.weightOfTotalPct, valueThb: (cur?.valueThb ?? 0) + h.valueThb })
    }
  const openPlans = new Map(plans.filter((p) => (OPEN_PLAN as readonly string[]).includes(p.status)).map((p) => [p.instrumentId, p]))
  const followBy = new Map(follows.map((f) => [f.instrumentId, f]))
  const ids = [...new Set([...followBy.keys(), ...[...openPlans.keys()].filter((id) => !held.has(id))])]
  if (ids.length === 0) return []

  const [insts, thesisRows] = await Promise.all([
    db.select().from(instruments).where(inArray(instruments.id, ids)),
    db
      .select()
      .from(theses)
      .where(and(eq(theses.userId, userId), inArray(theses.instrumentId, ids))),
  ])
  const thesisBy = new Map(thesisRows.map((t) => [t.instrumentId, t]))
  const noteBy = await thesisNotes(userId, ids, thesisRows)

  // benchmark per market from the watched portfolios (first one with a benchmark set)
  const benchFor = new Map<PortfolioType, string>()
  for (const p of v.portfolios) if (isWatched(p) && p.benchmarkSymbol && !benchFor.has(p.type)) benchFor.set(p.type, p.benchmarkSymbol)
  const benchIds = await resolveBenchmarks([...new Set(benchFor.values())])
  const series = await getPriceSeries([...new Set([...ids, ...benchIds.values()])], addDays(today, -HISTORY_DAYS), today)
  const benchRet = new Map<string, number | null>()
  for (const [symbol, id] of benchIds) {
    benchRet.set(symbol, computePerformance((series.get(id) ?? []).map((p) => ({ date: p.date, close: p.value })), today).ret1y)
  }

  const out: FollowView[] = []
  for (const i of insts) {
    const s = series.get(i.id) ?? []
    const last = s.at(-1)
    const prev = s.at(-2)
    const perf = computePerformance(
      s.map((p) => ({ date: p.date, close: p.value })),
      today,
    )
    const price = last ? last.value.toNumber() : null
    const bt = PORTFOLIO_TYPE_FOR[i.market]
    const benchSymbol = bt ? benchFor.get(bt) : undefined
    const f = followBy.get(i.id)
    const plan = openPlans.get(i.id)
    const h = held.get(i.id)
    out.push({
      instrumentId: i.id,
      symbol: i.symbol,
      name: i.name,
      market: i.market,
      assetClass: i.assetClass,
      currency: i.currency,
      sector: i.sector,
      followed: !!f,
      followedAt: f ? f.createdAt.toISOString() : null,
      note: f?.note ?? null,
      plan: plan ? { id: plan.id, status: plan.status as (typeof OPEN_PLAN)[number], near: plan.near } : null,
      held: !!h,
      price,
      priceDate: last?.date ?? null,
      dayChangePct: last && prev && prev.value.gt(0) ? r2(last.value.div(prev.value).minus(1).times(100).toNumber()) : null,
      ret1m: perf.ret1m,
      ret3m: perf.ret3m,
      retYtd: perf.retYtd,
      ret1y: perf.ret1y,
      fromHighPct: perf.drawdownFromPeak1y,
      high1y: last ? highOf(s, addDays(last.date, -365)) : null,
      vol1y: perf.vol1y,
      benchmark: benchSymbol && benchIds.has(benchSymbol) ? { symbol: benchSymbol, ret1y: benchRet.get(benchSymbol) ?? null } : null,
      spark: thin(
        s.filter((p) => !last || p.date >= addDays(last.date, -365)),
        SPARK_POINTS,
      ),
      thesis: thesisViewOf(i, thesisBy.get(i.id), h, price !== null ? { price, date: last?.date ?? null } : undefined, today, settings.resolvedThresholds.thesisStaleDays, noteBy.get(i.id)),
    })
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol))
}

/** Whether the user follows an instrument (instrument page button). */
export async function getFollow(userId: string, instrumentId: string): Promise<{ note: string | null } | null> {
  const [row] = await db
    .select({ note: watchFollows.note })
    .from(watchFollows)
    .where(and(eq(watchFollows.userId, userId), eq(watchFollows.instrumentId, instrumentId)))
  return row ?? null
}

/** Follow an instrument (idempotent — following again only updates the note). */
export async function followInstrument(userId: string, input: FollowInput): Promise<void> {
  const [inst] = await db.select({ id: instruments.id }).from(instruments).where(eq(instruments.id, input.instrumentId))
  if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
  const note = input.note?.trim() || null
  await db
    .insert(watchFollows)
    .values({ userId, instrumentId: input.instrumentId, note })
    .onConflictDoUpdate({ target: [watchFollows.userId, watchFollows.instrumentId], set: input.note === undefined ? { instrumentId: input.instrumentId } : { note } })
}

export async function unfollowInstrument(userId: string, instrumentId: string): Promise<void> {
  await db.delete(watchFollows).where(and(eq(watchFollows.userId, userId), eq(watchFollows.instrumentId, instrumentId)))
}

/** Instrument ids the user follows (AI research queue). */
export async function listFollowedInstruments(userId: string) {
  return db
    .select({ instrumentId: instruments.id, symbol: instruments.symbol, market: instruments.market, name: instruments.name, assetClass: instruments.assetClass })
    .from(watchFollows)
    .innerJoin(instruments, eq(instruments.id, watchFollows.instrumentId))
    .where(eq(watchFollows.userId, userId))
}
