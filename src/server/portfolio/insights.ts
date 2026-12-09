/**
 * What the portfolio overview (/portfolios) shows on top of the per-portfolio cards: the trend of
 * all the money, where it sits, which holdings made / lost the most and which ones are starting
 * to need attention. Nothing new is calculated here — it shapes what the valuation, the daily
 * snapshots and the health score (WATCH-02) already know. Sums in Decimal, display numbers out.
 */
import { addDays, type ISODate } from '@/domain/dates'
import { SAFE_ASSET_CLASSES, type AssetClass } from '@/domain/enums'
import type { HealthGrade, LText } from '@/domain/health'
import { D, Decimal, ZERO, pctOf, toNum } from '@/domain/money'
import { getSnapshotSeries } from '@/server/core/snapshots'
import { getValuation } from '@/server/core/valuation'
import { buildAllocationView, type AllocationView } from '@/server/dashboard/allocation'
import { getHealthReport, type HealthRow } from '@/server/watch/health'

// ── trend ────────────────────────────────────────────────────────────────────────────────────

export type TrendPoint = { date: ISODate; value: number; cost: number }

export type TrendData = {
  /** all portfolios together per day (THB), oldest first, today's live value last */
  points: TrendPoint[]
  /** the portfolios behind the total, in display order */
  parts: { id: string; name: string }[]
  /** value of each part on each date: `partValues[part][point]` — each column adds up to the point's value */
  partValues: number[][]
}

export type TrendPart = {
  id: string
  name: string
  /** stored daily history, ascending */
  series: { date: ISODate; valueThb: Decimal; costThb: Decimal }[]
  /** today's live figures; null when there is nothing to add after the stored history */
  live: { valueThb: number; costThb: number } | null
}

/** daily points for about the last 13 months, weekly before that — plenty for a chart */
const DAILY_WINDOW_DAYS = 400

/**
 * Puts every portfolio on the same dates. A portfolio is worth 0 before its first snapshot and
 * keeps its last known value on a day it has none, so the parts always add up to the total.
 */
export function alignTrend(parts: TrendPart[], today: ISODate): TrendData {
  const histories = parts.map((p) => {
    const points = p.series.filter((s) => s.date < today).map((s) => ({ date: s.date, value: s.valueThb, cost: s.costThb }))
    if (p.live) points.push({ date: today, value: D(p.live.valueThb), cost: D(p.live.costThb) })
    return points
  })
  const recentFrom = addDays(today, -DAILY_WINDOW_DAYS)
  let lastKept: ISODate | null = null
  const dates = [...new Set(histories.flatMap((h) => h.map((p) => p.date)))].sort().filter((date, i, all) => {
    if (date >= recentFrom || i === 0 || i === all.length - 1) return true
    if (!lastKept || date >= addDays(lastKept, 7)) {
      lastKept = date
      return true
    }
    return false
  })

  const partValues: number[][] = parts.map(() => [])
  const points: TrendPoint[] = []
  const cursor = histories.map(() => 0)
  for (const date of dates) {
    let value = ZERO
    let cost = ZERO
    histories.forEach((history, i) => {
      while (cursor[i]! < history.length && history[cursor[i]!]!.date <= date) cursor[i]!++
      const at = cursor[i]! > 0 ? history[cursor[i]! - 1]! : null
      value = value.plus(at?.value ?? ZERO)
      cost = cost.plus(at?.cost ?? ZERO)
      partValues[i]!.push(toNum(at?.value ?? ZERO, 2))
    })
    points.push({ date, value: toNum(value, 2), cost: toNum(cost, 2) })
  }
  return { points, parts: parts.map(({ id, name }) => ({ id, name })), partValues }
}

// ── winners / losers ─────────────────────────────────────────────────────────────────────────

export type Performer = {
  instrumentId: string
  symbol: string
  name: string
  valueThb: number
  costThb: number
  /** gain or loss still on paper, in THB — for a foreign holding this includes the currency effect */
  unrealizedThb: number
  /** the same as % of what was paid */
  unrealizedPct: number
}

export type Performers = {
  /** ranked by how many baht were made / lost */
  byAmount: { up: Performer[]; down: Performer[] }
  /** ranked by % of cost */
  byPct: { up: Performer[]; down: Performer[] }
}

/** The slice of the valuation the ranking needs (structurally compatible with `Valuation`). */
export type PerformerSource = {
  portfolios: {
    holdings: { instrumentId: string; symbol: string; name: string; assetClass: AssetClass; valueThb: number; costThb: number; unrealizedThb: number }[]
  }[]
}

/** below half a satang there is no gain or loss to speak of */
const FLAT_THB = 0.005

/**
 * PORT-04: holdings by unrealised gain / loss, biggest first — one row per instrument even when
 * it sits in several portfolios. Cash, deposits and money-market funds are left out: they do
 * not win or lose.
 */
export function rankHoldings(v: PerformerSource, n = 5): Performers {
  const byInstrument = new Map<string, { instrumentId: string; symbol: string; name: string; value: Decimal; cost: Decimal; unrealized: Decimal }>()
  for (const p of v.portfolios) {
    for (const h of p.holdings) {
      if (SAFE_ASSET_CLASSES.includes(h.assetClass)) continue
      const cur = byInstrument.get(h.instrumentId)
      if (cur) {
        cur.value = cur.value.plus(h.valueThb)
        cur.cost = cur.cost.plus(h.costThb)
        cur.unrealized = cur.unrealized.plus(h.unrealizedThb)
      } else {
        byInstrument.set(h.instrumentId, {
          instrumentId: h.instrumentId,
          symbol: h.symbol,
          name: h.name,
          value: D(h.valueThb),
          cost: D(h.costThb),
          unrealized: D(h.unrealizedThb),
        })
      }
    }
  }
  const all: Performer[] = [...byInstrument.values()].map((x) => ({
    instrumentId: x.instrumentId,
    symbol: x.symbol,
    name: x.name,
    valueThb: toNum(x.value, 2),
    costThb: toNum(x.cost, 2),
    unrealizedThb: toNum(x.unrealized, 2),
    unrealizedPct: x.cost.gt(0) ? toNum(pctOf(x.unrealized, x.cost), 2) : 0,
  }))
  const winners = all.filter((x) => x.unrealizedThb > FLAT_THB)
  const losers = all.filter((x) => x.unrealizedThb < -FLAT_THB)
  const rank = (list: Performer[], key: 'unrealizedThb' | 'unrealizedPct', dir: 1 | -1) =>
    [...list].sort((a, b) => dir * (b[key] - a[key]) || a.symbol.localeCompare(b.symbol)).slice(0, n)
  return {
    byAmount: { up: rank(winners, 'unrealizedThb', 1), down: rank(losers, 'unrealizedThb', -1) },
    byPct: { up: rank(winners, 'unrealizedPct', 1), down: rank(losers, 'unrealizedPct', -1) },
  }
}

// ── starting to need attention ───────────────────────────────────────────────────────────────

export type WatchRow = {
  instrumentId: string
  symbol: string
  name: string
  portfolioId: string
  portfolioName: string
  grade: Exclude<HealthGrade, 'GOOD'>
  score: number
  /** the deduction that cost the most points, in plain words; null when the score lists none */
  reason: LText | null
  /** further reasons behind the score */
  moreReasons: number
}

export type WatchList = {
  /** lowest health score first */
  rows: WatchRow[]
  /** all holdings graded WATCH / WEAK, also those beyond `rows` */
  counts: { WATCH: number; WEAK: number }
}

/** WATCH-02: holdings whose health score has slipped below "good" — the facts only, no advice. */
export function watchList(rows: HealthRow[], n = 5): WatchList {
  const flagged = rows.filter((r) => r.grade !== 'GOOD').sort((a, b) => a.score - b.score || a.symbol.localeCompare(b.symbol))
  return {
    rows: flagged.slice(0, n).map((r) => {
      const worst = [...r.deductions].sort((a, b) => b.points - a.points)[0]
      return {
        instrumentId: r.instrumentId,
        symbol: r.symbol,
        name: r.name,
        portfolioId: r.portfolioId,
        portfolioName: r.portfolioName,
        grade: r.grade as WatchRow['grade'],
        score: r.score,
        reason: worst?.reason ?? null,
        moreReasons: Math.max(0, r.deductions.length - 1),
      }
    }),
    counts: { WATCH: flagged.filter((r) => r.grade === 'WATCH').length, WEAK: flagged.filter((r) => r.grade === 'WEAK').length },
  }
}

// ── service ──────────────────────────────────────────────────────────────────────────────────

export type PortfolioInsights = {
  today: ISODate
  priceAsOf: ISODate | null
  trend: TrendData
  allocation: AllocationView
  performers: Performers
  /** null when the health score could not be read — the card is simply not shown */
  watch: WatchList | null
}

export async function getPortfolioInsights(userId: string): Promise<PortfolioInsights> {
  const valuation = await getValuation(userId)
  const [series, health] = await Promise.all([
    getSnapshotSeries(valuation.portfolios.map((p) => p.id)),
    // WATCH module contract — the overview still works without it
    getHealthReport(userId, valuation).catch((e) => {
      console.warn('[portfolio] health report unavailable', e)
      return null
    }),
  ])
  return {
    today: valuation.today,
    priceAsOf: valuation.priceAsOf,
    trend: alignTrend(
      // a portfolio nothing was ever booked in has no line to draw
      valuation.portfolios
        .filter((p) => p.hasTransactions)
        .map((p) => ({ id: p.id, name: p.name, series: series.get(p.id) ?? [], live: { valueThb: p.valueThb, costThb: p.costThb } })),
      valuation.today,
    ),
    allocation: buildAllocationView(valuation, ['assetClass', 'market', 'currency']),
    performers: rankHoldings(valuation),
    watch: health ? watchList(health.rows) : null,
  }
}
