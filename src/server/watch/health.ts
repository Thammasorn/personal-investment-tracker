/** Holding health scores, hygiene flags and concentration over the live valuation (WATCH-02/03/04). */
import { and, desc, eq, gte, inArray, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiRecommendations, aiReports, instruments, theses } from '@/db/schema'
import { addDays, diffDays, todayBkk, type ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market, PortfolioType, Severity, ThesisRole } from '@/domain/enums'
import {
  DEFAULT_MAX_SINGLE_WEIGHT_PCT,
  concentration,
  healthScore,
  hygieneCheck,
  needsThesis,
  type AiSignal,
  type ConcentrationReport,
  type HealthDeduction,
  type HealthGrade,
  type HygieneFlag,
  type HygieneFlagType,
} from '@/domain/health'
import { getCurrentPolicies } from '@/server/goals/policy'
import { getPriceSeries, type PricePoint } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { getValuation, type PortfolioView, type Valuation } from '@/server/core/valuation'

/** Portfolio types the stock watch looks at (tax funds and sinking funds have their own modules). */
export const WATCH_PORTFOLIO_TYPES: readonly PortfolioType[] = ['US_STOCK', 'TH_STOCK', 'MUTUAL_FUND', 'OTHER']
const SKIP_ASSET_CLASSES: readonly AssetClass[] = ['CASH', 'DEPOSIT', 'MONEY_MARKET']
/** the benchmark comparison looks back at most this far */
const RETURN_WINDOW_DAYS = 365
/** AI recommendations older than this no longer count as "the latest signal" */
const AI_SIGNAL_MAX_AGE_DAYS = 45

export type HealthRow = {
  portfolioId: string
  portfolioName: string
  instrumentId: string
  symbol: string
  name: string
  market: Market
  assetClass: AssetClass
  sector: string | null
  currency: Currency
  /** % of its portfolio */
  weightPct: number
  valueThb: number
  unrealizedPct: number
  /** ≤ 0 (BR-04) */
  drawdownPct: number
  /** price return over the comparison window (≤ 1 year, since purchase if shorter) */
  returnPct: number | null
  benchmarkReturnPct: number | null
  benchmarkSymbol: string | null
  windowFrom: ISODate | null
  score: number
  grade: HealthGrade
  deductions: HealthDeduction[]
  thesis: { role: ThesisRole; nextReviewDate: ISODate | null; daysSinceReview: number | null } | null
  aiSignal: AiSignal | null
}

export type PortfolioHygiene = {
  portfolioId: string
  portfolioName: string
  holdingCount: number
  maxHoldings: number | null
  flags: HygieneFlag[]
  flaggedSymbols: string[]
  counts: Record<HygieneFlagType, number>
}

export type HealthReport = {
  today: ISODate
  priceAsOf: ISODate | null
  /** thresholds used (Settings → เกณฑ์) */
  minWeightPct: number
  thesisStaleDays: number
  /** all scored holdings, worst → best */
  rows: HealthRow[]
  averageScore: number | null
  counts: Record<HealthGrade, number>
  /** WATCH-03, one entry per watched portfolio (also those with no flags) */
  hygiene: PortfolioHygiene[]
  flagCount: number
}

type ThesisRow = typeof theses.$inferSelect

export const isWatched = (p: Pick<PortfolioView, 'type'>) => WATCH_PORTFOLIO_TYPES.includes(p.type)

/** Days since a timestamp, counted in Bangkok business dates. */
export function daysSince(ts: Date | null, today: ISODate): number | null {
  return ts ? Math.max(0, diffDays(todayBkk(ts), today)) : null
}

function windowReturn(series: PricePoint[] | undefined, from: ISODate): number | null {
  if (!series || series.length < 2) return null
  const first = series.find((p) => p.date >= from) ?? series[0]!
  const last = series[series.length - 1]!
  if (first.date >= last.date || first.value.lte(0)) return null
  return last.value.div(first.value).minus(1).times(100).toDecimalPlaces(2).toNumber()
}

export async function resolveBenchmarks(symbols: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (symbols.length === 0) return out
  const rows = await db
    .select({ id: instruments.id, symbol: instruments.symbol, yahoo: sql<string | null>`${instruments.providerRef}->>'yahoo'` })
    .from(instruments)
    .where(or(inArray(instruments.symbol, symbols), inArray(sql`${instruments.providerRef}->>'yahoo'`, symbols)))
  for (const s of symbols) {
    const hit = rows.find((r) => r.symbol === s) ?? rows.find((r) => r.yahoo === s)
    if (hit) out.set(s, hit.id)
  }
  return out
}

/** Latest AI recommendation per instrument (optional input of D-15 — empty until the AI module ingests reports). */
async function latestAiSignals(userId: string, instrumentIds: string[], today: ISODate): Promise<Map<string, AiSignal>> {
  const out = new Map<string, AiSignal>()
  if (instrumentIds.length === 0) return out
  try {
    const rows = await db
      .select({
        instrumentId: aiRecommendations.instrumentId,
        kind: aiRecommendations.kind,
        severity: aiRecommendations.severity,
        rationale: aiRecommendations.rationale,
      })
      .from(aiRecommendations)
      .innerJoin(aiReports, eq(aiReports.id, aiRecommendations.aiReportId))
      .where(
        and(
          eq(aiReports.userId, userId),
          inArray(aiRecommendations.instrumentId, instrumentIds),
          gte(aiReports.receivedAt, new Date(`${addDays(today, -AI_SIGNAL_MAX_AGE_DAYS)}T00:00:00+07:00`)),
        ),
      )
      .orderBy(desc(aiReports.receivedAt), aiRecommendations.position)
    for (const r of rows) {
      if (!r.instrumentId || out.has(r.instrumentId)) continue
      const note = r.rationale ? (r.rationale.length > 90 ? `${r.rationale.slice(0, 90)}…` : r.rationale) : null
      out.set(r.instrumentId, { kind: r.kind, severity: r.severity as Severity, note })
    }
  } catch (err) {
    console.error('[watch] reading AI signals failed', err)
  }
  return out
}

/**
 * WATCH-02 + WATCH-03 in one pass: health score per holding (worst first) and hygiene flags per
 * watched portfolio. Pass a valuation in jobs / tests; pages use the request-memoised one.
 */
export async function getHealthReport(userId: string, valuation?: Valuation): Promise<HealthReport> {
  const v = valuation ?? (await getValuation(userId))
  const today = v.today
  const settings = await getSettings(userId)
  const { minWeightPct, thesisStaleDays } = settings.resolvedThresholds
  const watched = v.portfolios.filter(isWatched)
  const holdings = watched.flatMap((p) => p.holdings.filter((h) => !SKIP_ASSET_CLASSES.includes(h.assetClass)))
  const instrumentIds = [...new Set(holdings.map((h) => h.instrumentId))]

  const benchSymbols = [...new Set(watched.map((p) => p.benchmarkSymbol).filter((s): s is string => !!s))]
  const [thesisRows, policies, benchIds, aiSignals] = await Promise.all([
    instrumentIds.length
      ? db
          .select()
          .from(theses)
          .where(and(eq(theses.userId, userId), inArray(theses.instrumentId, instrumentIds)))
      : Promise.resolve([] as ThesisRow[]),
    getCurrentPolicies(
      userId,
      watched.map((p) => p.id),
    ),
    resolveBenchmarks(benchSymbols),
    latestAiSignals(userId, instrumentIds, today),
  ])
  const thesisBy = new Map(thesisRows.map((t) => [t.instrumentId, t]))
  const series = await getPriceSeries(
    [...new Set([...instrumentIds, ...benchIds.values()])],
    addDays(today, -RETURN_WINDOW_DAYS - 7),
    today,
  )

  const rows: HealthRow[] = []
  const hygiene: PortfolioHygiene[] = []
  for (const p of watched) {
    const policy = policies.get(p.id)
    const benchId = p.benchmarkSymbol ? benchIds.get(p.benchmarkSymbol) : undefined
    const targetOf = new Map((policy?.targetAllocation ?? []).filter((t) => t.kind === 'INSTRUMENT').map((t) => [t.key, t.targetPct]))
    const band = policy?.rebalanceBandPct ?? settings.resolvedThresholds.defaultRebalanceBandPct
    const scored = p.holdings.filter((h) => !SKIP_ASSET_CLASSES.includes(h.assetClass))

    for (const h of scored) {
      const t = thesisBy.get(h.instrumentId)
      const from = h.firstBuyDate && h.firstBuyDate > addDays(today, -RETURN_WINDOW_DAYS) ? h.firstBuyDate : addDays(today, -RETURN_WINDOW_DAYS)
      const returnPct = windowReturn(series.get(h.instrumentId), from)
      const benchmarkReturnPct = benchId ? (benchId === h.instrumentId ? returnPct : windowReturn(series.get(benchId), from)) : null
      const target = targetOf.get(h.instrumentId)
      const maxWeightPct = target !== undefined ? target + band : h.assetClass === 'EQUITY' ? DEFAULT_MAX_SINGLE_WEIGHT_PCT : null
      const daysSinceReview = t ? daysSince(t.lastReviewedAt, today) : null
      const aiSignal = aiSignals.get(h.instrumentId) ?? null
      const result = healthScore({
        weightPct: h.weightPct,
        drawdownPct: h.drawdownPct,
        returnPct,
        benchmarkReturnPct: returnPct === null ? null : benchmarkReturnPct,
        benchmarkLabel: p.benchmarkSymbol,
        minWeightPct,
        maxWeightPct,
        needsThesis: needsThesis(h.assetClass),
        thesis: {
          exists: !!t,
          daysSinceReview,
          reviewOverdueDays: t?.nextReviewDate ? diffDays(t.nextReviewDate, today) : null,
        },
        thesisStaleDays,
        aiSignal,
      })
      rows.push({
        portfolioId: p.id,
        portfolioName: p.name,
        instrumentId: h.instrumentId,
        symbol: h.symbol,
        name: h.name,
        market: h.market,
        assetClass: h.assetClass,
        sector: h.sector,
        currency: h.currency,
        weightPct: h.weightPct,
        valueThb: h.valueThb,
        unrealizedPct: h.unrealizedPct,
        drawdownPct: h.drawdownPct,
        returnPct,
        benchmarkReturnPct,
        benchmarkSymbol: benchId ? p.benchmarkSymbol : null,
        windowFrom: returnPct === null ? null : from,
        score: result.score,
        grade: result.grade,
        deductions: result.deductions,
        thesis: t ? { role: t.role, nextReviewDate: t.nextReviewDate, daysSinceReview } : null,
        aiSignal,
      })
    }

    const check = hygieneCheck(
      scored.map((h) => {
        const t = thesisBy.get(h.instrumentId)
        return {
          instrumentId: h.instrumentId,
          symbol: h.symbol,
          market: h.market,
          assetClass: h.assetClass,
          sector: h.sector,
          weightPct: h.weightPct,
          hasThesis: !!t,
          daysSinceReview: t ? daysSince(t.lastReviewedAt, today) : null,
          heldDays: h.firstBuyDate ? diffDays(h.firstBuyDate, today) : null,
        }
      }),
      { minWeightPct, thesisStaleDays, maxHoldings: policy?.maxHoldings ?? null },
    )
    hygiene.push({
      portfolioId: p.id,
      portfolioName: p.name,
      holdingCount: check.holdingCount,
      maxHoldings: policy?.maxHoldings ?? null,
      flags: check.flags,
      flaggedSymbols: check.flaggedSymbols,
      counts: {
        TOO_SMALL: check.byType.TOO_SMALL.length,
        OVERLAP: check.byType.OVERLAP.length,
        THESIS_STALE: check.byType.THESIS_STALE.length,
        TOO_MANY: check.byType.TOO_MANY.length,
      },
    })
  }

  rows.sort((a, b) => a.score - b.score || a.weightPct - b.weightPct || a.symbol.localeCompare(b.symbol))
  const asOf = watched.map((p) => p.priceAsOf).filter((d): d is string => !!d)
  return {
    today,
    priceAsOf: asOf.length ? asOf.reduce((a, b) => (a < b ? a : b)) : null,
    minWeightPct,
    thesisStaleDays,
    rows,
    averageScore: rows.length ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length) : null,
    counts: {
      GOOD: rows.filter((r) => r.grade === 'GOOD').length,
      WATCH: rows.filter((r) => r.grade === 'WATCH').length,
      WEAK: rows.filter((r) => r.grade === 'WEAK').length,
    },
    hygiene,
    flagCount: hygiene.reduce((a, h) => a + h.flags.length, 0),
  }
}

export type ConcentrationView = ConcentrationReport & {
  scope: { portfolioId: string | null; portfolios: { id: string; name: string }[] }
  priceAsOf: ISODate | null
}

/** WATCH-04 (light): per holding / sector / top-10, over all watched portfolios or one of them. */
export async function getConcentration(userId: string, portfolioId?: string | null, valuation?: Valuation): Promise<ConcentrationView> {
  const v = valuation ?? (await getValuation(userId))
  const watched = v.portfolios.filter(isWatched)
  const scope = portfolioId ? watched.filter((p) => p.id === portfolioId) : watched
  const used = scope.length ? scope : watched
  const report = concentration(
    used.flatMap((p) => p.holdings.map((h) => ({ symbol: h.symbol, sector: h.sector, assetClass: h.assetClass, valueThb: h.valueThb }))),
  )
  const asOf = used.map((p) => p.priceAsOf).filter((d): d is string => !!d)
  return {
    ...report,
    scope: { portfolioId: scope.length && portfolioId ? portfolioId : null, portfolios: watched.map((p) => ({ id: p.id, name: p.name })) },
    priceAsOf: asOf.length ? asOf.reduce((a, b) => (a < b ? a : b)) : null,
  }
}
