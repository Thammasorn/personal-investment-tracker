/** Everything the bucket page shows (SINK-02 … SINK-08), computed from one `BucketState`. */
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt } from 'drizzle-orm'
import { db } from '@/db'
import { buckets, dividendEvents, goals, instruments, transactions, watchlistItems } from '@/db/schema'
import { diffDays, yearOf, type ISODate } from '@/domain/dates'
import { D, ZERO, sum, toNum } from '@/domain/money'
import { DEFAULT_LADDER } from '@/domain/defaults'
import { DEFAULT_DIVIDEND_WHT_PCT, dividendCapture, isVolatile, normalizeLadder, yearlySummary } from '@/domain/sinking'
import { notFound } from '@/server/errors'
import { getLatestPrices } from '@/server/core/prices'
import { getSnapshotSeries } from '@/server/core/snapshots'
import { computeValuation, getValuation } from '@/server/core/valuation'
import { getTaxFacts } from '@/server/tax/facts'
import { buildTaxPlanner } from '@/server/tax/planner'
import { loadBucketStates, planFor, rungView, toSummary, type BucketState, type StateOptions } from './state'
import type { BucketDetail, BucketTxView, DividendRowView, GlideView, YearSummaryView } from './types'

const DIVIDEND_CLASSES = ['EQUITY', 'ETF', 'FUND_EQUITY', 'FUND_MIXED'] as const

function glideView(s: BucketState): GlideView {
  const symbolOf = new Map((s.pf?.holdings ?? []).map((h) => [h.instrumentId, h.symbol]))
  const { glide, upcoming } = s
  return {
    severity: glide.severity,
    total: toNum(glide.total, 2),
    volatile: toNum(glide.volatile, 2),
    volatilePct: toNum(glide.volatilePct, 2),
    capPct: toNum(glide.capPct, 2),
    allowedVolatile: toNum(glide.allowedVolatile, 2),
    amountToMove: toNum(glide.amountToMove, 2),
    moves: glide.moves.map((m) => ({
      instrumentId: m.key,
      symbol: symbolOf.get(m.key) ?? '',
      assetClass: m.assetClass,
      valueThb: toNum(m.value, 2),
      move: toNum(m.move, 2),
      reason: m.reason,
    })),
    outOfRung: glide.outOfRung.map((o) => ({
      instrumentId: o.key,
      symbol: symbolOf.get(o.key) ?? '',
      assetClass: o.assetClass,
      valueThb: toNum(o.value, 2),
    })),
    upcoming: upcoming
      ? {
          date: upcoming.date,
          daysUntil: Math.max(0, diffDays(s.today, upcoming.date)),
          capPct: toNum(upcoming.rung.maxRiskyPct, 2),
          amountToMove: toNum(upcoming.glide.amountToMove, 2),
          minMonths: upcoming.rung.minMonths,
          maxMonths: upcoming.rung.maxMonths,
        }
      : null,
  }
}

/** SINK-07: one row per calendar year the bucket's portfolio has history for (newest first). */
async function yearSummaries(s: BucketState): Promise<YearSummaryView[]> {
  if (!s.bucket.portfolioId) return []
  const series = (await getSnapshotSeries([s.bucket.portfolioId])).get(s.bucket.portfolioId) ?? []
  if (series.length === 0) return []
  const out: YearSummaryView[] = []
  const firstYear = yearOf(series[0]!.date)
  for (let year = yearOf(s.today); year >= firstYear && out.length < 5; year--) {
    const from: ISODate = `${year - 1}-12-31`
    const to: ISODate = year === yearOf(s.today) ? s.today : `${year}-12-31`
    let opening = ZERO
    let closing = ZERO
    const flows: { date: ISODate; amount: ReturnType<typeof D> }[] = []
    for (const p of series) {
      if (p.date <= from) opening = p.valueThb
      if (p.date <= to) closing = p.valueThb
      if (p.date > from && p.date <= to && !p.netFlowThb.isZero()) flows.push({ date: p.date, amount: p.netFlowThb })
    }
    // the running year closes on the live valuation, not on the last stored snapshot
    if (year === yearOf(s.today)) closing = s.split.total
    const y = yearlySummary({ from, to, openingValue: opening, closingValue: closing, flows, baselineRatePct: s.bucket.baselineRatePct })
    if (flows.length === 0 && opening.isZero() && closing.isZero()) continue
    out.push({
      year,
      from,
      to,
      partial: year === yearOf(s.today) && to < `${year}-12-31`,
      netFlows: toNum(y.netFlows, 2),
      earned: toNum(y.earned, 2),
      baselineEarned: toNum(y.baselineEarned, 2),
      extra: toNum(y.extra, 2),
      avgBalance: toNum(y.avgBalance, 2),
      yieldPct: toNum(y.yieldPct, 2),
      baselineRatePct: toNum(s.bucket.baselineRatePct, 2),
    })
  }
  return out
}

/**
 * SINK-05: XD dates before the due date for dividend payers the user already holds or watches
 * (THB instruments only — a bucket is a THB portfolio). Shown only while the rung allows
 * volatile assets; information, never a buy suggestion.
 */
async function dividendRows(userId: string, s: BucketState): Promise<{ visible: boolean; rows: DividendRowView[] }> {
  if (s.rung.allowedVolatile.length === 0 || s.bucket.dueDate <= s.today) return { visible: false, rows: [] }
  const valuation = await getValuation(userId)
  const origin = new Map<string, DividendRowView['origin']>()
  const watch = await db.select({ instrumentId: watchlistItems.instrumentId }).from(watchlistItems).where(eq(watchlistItems.userId, userId))
  for (const w of watch) origin.set(w.instrumentId, 'WATCHLIST')
  for (const p of valuation.portfolios) for (const h of p.holdings) origin.set(h.instrumentId, 'HELD')
  for (const h of s.pf?.holdings ?? []) origin.set(h.instrumentId, 'BUCKET')
  if (origin.size === 0) return { visible: true, rows: [] }

  const insts = await db
    .select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name })
    .from(instruments)
    .where(and(inArray(instruments.id, [...origin.keys()]), eq(instruments.currency, 'THB'), inArray(instruments.assetClass, [...DIVIDEND_CLASSES])))
  if (insts.length === 0) return { visible: true, rows: [] }
  const ids = insts.map((i) => i.id)
  const [events, prices] = await Promise.all([
    db
      .select()
      .from(dividendEvents)
      .where(and(inArray(dividendEvents.instrumentId, ids), gt(dividendEvents.xdDate, s.today), lt(dividendEvents.xdDate, s.bucket.dueDate))),
    getLatestPrices(ids),
  ])
  const meta = new Map(insts.map((i) => [i.id, i]))
  const rows = dividendCapture(
    events.map((e) => ({
      instrumentId: e.instrumentId,
      xdDate: e.xdDate,
      payDate: e.payDate,
      amountPerUnit: e.amountPerUnit,
      price: prices.get(e.instrumentId)?.close ?? null,
    })),
    { today: s.today, dueDate: s.bucket.dueDate, whtPct: DEFAULT_DIVIDEND_WHT_PCT },
  )
  return {
    visible: true,
    rows: rows.slice(0, 24).map((r) => ({
      instrumentId: r.instrumentId,
      symbol: meta.get(r.instrumentId)!.symbol,
      name: meta.get(r.instrumentId)!.name,
      origin: origin.get(r.instrumentId) ?? 'HELD',
      xdDate: r.xdDate,
      payDate: r.payDate,
      daysToXd: r.daysToXd,
      amountPerUnit: toNum(r.amountPerUnit, 4),
      taxPerUnit: toNum(r.taxPerUnit, 4),
      netPerUnit: toNum(r.netPerUnit, 4),
      netYieldPct: r.netYieldPct ? toNum(r.netYieldPct, 2) : null,
      price: prices.get(r.instrumentId) ? toNum(prices.get(r.instrumentId)!.close, 4) : null,
      paidBeforeDue: r.paidBeforeDue,
    })),
  }
}

async function recentTransactions(userId: string, portfolioId: string | null): Promise<BucketTxView[]> {
  if (!portfolioId) return []
  const rows = await db
    .select({
      id: transactions.id,
      date: transactions.tradeDate,
      type: transactions.type,
      amount: transactions.amount,
      quantity: transactions.quantity,
      price: transactions.price,
      note: transactions.note,
      symbol: instruments.symbol,
    })
    .from(transactions)
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(and(eq(transactions.userId, userId), eq(transactions.portfolioId, portfolioId), eq(transactions.status, 'CONFIRMED')))
    .orderBy(desc(transactions.tradeDate), desc(transactions.createdAt))
    .limit(6)
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    type: r.type,
    symbol: r.symbol,
    amount: toNum(r.amount !== null ? D(r.amount) : D(r.quantity).times(D(r.price)), 2),
    note: r.note,
  }))
}

/** TAX-03: the tax plan this bucket saves for (the plan is the source of truth for the amount). */
async function linkedTaxPlan(userId: string, taxYear: number, opts: StateOptions) {
  const [valuation, facts] = await Promise.all([
    opts.valuation ?? (opts.today ? computeValuation(userId, { today: opts.today }) : getValuation(userId)),
    getTaxFacts(userId),
  ])
  return buildTaxPlanner(userId, taxYear, { valuation, facts, today: opts.today })
}

export async function getBucketDetail(userId: string, id: string, opts: StateOptions = {}): Promise<BucketDetail> {
  const [s] = await loadBucketStates(userId, { ...opts, ids: [id], includeArchived: true })
  if (!s) throw notFound('ไม่พบเงินพักนี้')
  const { bucket: b } = s
  const summary = toSummary(s)
  const monthly = D(b.monthlyContribution)

  const [years, dividends, recent, goalRows, taxRows] = await Promise.all([
    yearSummaries(s),
    dividendRows(userId, s),
    recentTransactions(userId, b.portfolioId),
    db
      .select({ id: goals.id, name: goals.name, icon: goals.icon })
      .from(goals)
      .where(and(eq(goals.userId, userId), isNull(goals.archivedAt))),
    b.linkedTaxYear ? linkedTaxPlan(userId, b.linkedTaxYear, opts) : Promise.resolve(null),
  ])

  const holdingTotal = s.split.total
  const stored = s.ladder.length > 0 ? s.ladder : DEFAULT_LADDER
  const sameAsDefault =
    JSON.stringify(normalizeLadder(stored).map((r, i) => rungView(r, i))) ===
    JSON.stringify(normalizeLadder(DEFAULT_LADDER).map((r, i) => rungView(r, i)))

  return {
    summary,
    startDate: s.startDate,
    baselineRatePct: toNum(b.baselineRatePct, 2),
    riskLevel: s.riskLevel,
    shockPct: s.shockPct,
    whtPct: DEFAULT_DIVIDEND_WHT_PCT,
    timeline: s.schedule.points.map((p) => ({
      month: p.month,
      expected: toNum(p.expected, 2),
      actual: p.actual ? toNum(p.actual, 2) : null,
      projected: p.projected ? toNum(p.projected, 2) : null,
    })),
    plannedAtDue: toNum(s.schedule.plannedAtDue, 2),
    holdings: (s.pf?.holdings ?? []).map((h) => ({
      instrumentId: h.instrumentId,
      symbol: h.symbol,
      name: h.name,
      assetClass: h.assetClass,
      group: isVolatile(h.assetClass) ? 'VOLATILE' : 'SAFE',
      valueThb: h.valueThb,
      weightPct: holdingTotal.gt(0) ? toNum(D(h.valueThb).div(holdingTotal).times(100), 1) : 0,
      unrealizedThb: h.unrealizedThb,
      allowedNow: s.rung.allowedAssetClasses.includes(h.assetClass),
    })),
    planIdle: s.split.cash.gte(1) ? planFor(s, s.split.cash, 'IDLE_CASH', true) : null,
    planNext: monthly.gt(0) && s.schedule.nextContributionDate ? planFor(s, monthly, 'NEXT_CONTRIBUTION', false) : null,
    glide: glideView(s),
    ladder: normalizeLadder(stored).map((r, i) => rungView(r, i)),
    ladderIsDefault: sameAsDefault,
    dividends,
    years,
    recent,
    goal: goalRows.find((g) => g.id === b.linkedGoalId) ?? null,
    goalOptions: goalRows,
    taxPlan: b.linkedTaxYear
      ? {
          year: b.linkedTaxYear,
          plan:
            taxRows?.plan && taxRows.plan.hasTargets
              ? {
                  totalTarget: taxRows.plan.totalTarget,
                  bought: taxRows.plan.boughtTowardTarget,
                  remaining: taxRows.plan.remaining,
                  endDate: taxRows.plan.endDate,
                  linkedHere: taxRows.plan.bucket?.id === b.id,
                  inSync: taxRows.plan.bucket?.id === b.id ? taxRows.plan.bucket.inSync : true,
                  gap: taxRows.plan.bucket?.id === b.id ? taxRows.plan.bucketGap : null,
                }
              : null,
        }
      : null,
    portfolioMissing: s.pf === null,
  }
}

/** Data of the /buckets page: active summaries, Decimal totals, archived buckets and goal options. */
export async function getBucketsOverview(userId: string, opts: StateOptions = {}) {
  const [states, archivedRows, goalOptions] = await Promise.all([
    loadBucketStates(userId, opts),
    db
      .select({ id: buckets.id, name: buckets.name, icon: buckets.icon, purpose: buckets.purpose })
      .from(buckets)
      .where(and(eq(buckets.userId, userId), isNotNull(buckets.archivedAt)))
      .orderBy(desc(buckets.archivedAt)),
    db
      .select({ id: goals.id, name: goals.name, icon: goals.icon })
      .from(goals)
      .where(and(eq(goals.userId, userId), isNull(goals.archivedAt))),
  ])
  return {
    buckets: states.map(toSummary),
    archived: archivedRows,
    goalOptions,
    totals: {
      balance: toNum(sum(states.map((s) => s.split.total)), 2),
      earning: toNum(sum(states.map((s) => s.split.earning)), 2),
      idle: toNum(sum(states.map((s) => s.split.cash)), 2),
    },
  }
}
