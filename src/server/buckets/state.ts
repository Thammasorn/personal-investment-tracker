/**
 * Loads buckets and runs the sinking-fund engine over the live valuation. Everything else in
 * the module (summaries, detail page, rules, mutations) starts from a `BucketState`.
 */
import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm'
import { db } from '@/db'
import { bucketLadderRules, buckets, transactions } from '@/db/schema'
import { addDays, diffDays, diffMonths, endOfMonth, monthKey, startOfMonth, todayBkk, type ISODate } from '@/domain/dates'
import type { PortfolioStatus } from '@/domain/enums'
import { D, Decimal, ZERO, toNum } from '@/domain/money'
import {
  DEFAULT_SHOCK_PCT,
  buildSchedule,
  glideDown,
  monthsUntil,
  nextRungChange,
  rungFor,
  splitBucket,
  yieldPlan,
  type ActiveRung,
  type BucketSplit,
  type GlideDown,
  type HoldingInput,
  type RungInput,
  type Schedule,
} from '@/domain/sinking'
import type { SnapshotPoint } from '@/domain/snapshots'
import { getSettings, type Settings } from '@/server/core/settings'
import { getSnapshotSeries } from '@/server/core/snapshots'
import { computeValuation, getValuation, type PortfolioView, type Valuation } from '@/server/core/valuation'
import type { ActiveRungView, BucketSummary, PlanView, RungView } from './types'

export type BucketRow = typeof buckets.$inferSelect
export type LadderRow = typeof bucketLadderRules.$inferSelect

/** A deposit of at least this share of the monthly amount counts as "this month's contribution". */
const CONTRIBUTION_RECORDED_SHARE = '0.5'
/** A projected gap smaller than this % of the target is rounding noise, not a shortfall. */
const SHORTFALL_TOLERANCE_PCT = '0.5'

export type BucketState = {
  bucket: BucketRow
  ladderRows: LadderRow[]
  ladder: RungInput[]
  /** the bucket's SINKING_FUND portfolio — null when it was archived / removed */
  pf: PortfolioView | null
  today: ISODate
  startDate: ISODate
  /** fractional months until the due date */
  months: number
  daysLeft: number
  rung: ActiveRung
  holdings: HoldingInput[]
  split: BucketSplit
  schedule: Schedule
  /** projected shortfall beyond the tolerance */
  isShort: boolean
  glide: GlideDown
  /** the next stricter rung and the glide-down it will require */
  upcoming: { date: ISODate; rung: ActiveRung; glide: GlideDown } | null
  /** stored daily values since shortly before the cycle start */
  series: SnapshotPoint[]
  riskLevel: number | null
  shockPct: number
  status: PortfolioStatus
}

export type StateOptions = {
  today?: ISODate
  valuation?: Valuation
  settings?: Settings
  includeArchived?: boolean
  ids?: string[]
}

export const ladderInput = (r: LadderRow): RungInput => ({
  minMonths: r.minMonths,
  maxMonths: r.maxMonths,
  allowedAssetClasses: r.allowedAssetClasses,
  maxRiskyPct: r.maxRiskyPct,
  expectedSafeYieldPct: r.expectedSafeYieldPct,
  expectedRiskyYieldPct: r.expectedRiskyYieldPct,
})

export const cycleStart = (b: BucketRow): ISODate => b.startDate ?? todayBkk(b.createdAt)

export async function loadBucketRows(
  userId: string,
  opts: { includeArchived?: boolean; ids?: string[] } = {},
): Promise<{ rows: BucketRow[]; ladders: Map<string, LadderRow[]> }> {
  const rows = await db
    .select()
    .from(buckets)
    .where(
      and(
        eq(buckets.userId, userId),
        opts.includeArchived ? undefined : isNull(buckets.archivedAt),
        opts.ids ? inArray(buckets.id, opts.ids.length ? opts.ids : ['00000000-0000-0000-0000-000000000000']) : undefined,
      ),
    )
    .orderBy(asc(buckets.dueDate), asc(buckets.createdAt))
  const ladders = new Map<string, LadderRow[]>()
  if (rows.length) {
    const rungs = await db
      .select()
      .from(bucketLadderRules)
      .where(
        inArray(
          bucketLadderRules.bucketId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(asc(bucketLadderRules.minMonths), asc(bucketLadderRules.position))
    for (const r of rungs) {
      const list = ladders.get(r.bucketId) ?? []
      list.push(r)
      ladders.set(r.bucketId, list)
    }
  }
  return { rows, ladders }
}

/** Runs the engine for every (active) bucket of the user. */
export async function loadBucketStates(userId: string, opts: StateOptions = {}): Promise<BucketState[]> {
  const { rows, ladders } = await loadBucketRows(userId, opts)
  if (rows.length === 0) return []
  const [valuation, settings] = await Promise.all([
    opts.valuation ?? (opts.today ? computeValuation(userId, { today: opts.today }) : getValuation(userId)),
    opts.settings ?? getSettings(userId),
  ])
  const today = opts.today ?? valuation.today

  const portfolioIds = rows.map((r) => r.portfolioId).filter((x): x is string => !!x)
  const earliest = rows.map(cycleStart).reduce((a, b) => (a < b ? a : b))
  const [seriesByPf, deposits] = await Promise.all([
    getSnapshotSeries(portfolioIds, addDays(earliest < today ? earliest : today, -40)),
    portfolioIds.length
      ? db
          .select({ portfolioId: transactions.portfolioId, tradeDate: transactions.tradeDate, amount: transactions.amount })
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              inArray(transactions.portfolioId, portfolioIds),
              eq(transactions.type, 'DEPOSIT'),
              eq(transactions.status, 'CONFIRMED'),
              gte(transactions.tradeDate, startOfMonth(today)),
              lte(transactions.tradeDate, endOfMonth(today)),
            ),
          )
      : Promise.resolve([]),
  ])

  const shockPct = settings.resolvedThresholds.defaultDrawdownPct || DEFAULT_SHOCK_PCT
  return rows.map((bucket) => {
    const ladderRows = ladders.get(bucket.id) ?? []
    const ladder = ladderRows.map(ladderInput)
    const pf = bucket.portfolioId ? (valuation.portfolios.find((p) => p.id === bucket.portfolioId) ?? null) : null
    const startDate = cycleStart(bucket)
    const series = (bucket.portfolioId ? seriesByPf.get(bucket.portfolioId) : undefined) ?? []

    const months = monthsUntil(today, bucket.dueDate)
    const rung = rungFor(ladder, months)
    const holdings: HoldingInput[] = (pf?.holdings ?? []).map((h) => ({ key: h.instrumentId, assetClass: h.assetClass, value: h.valueThb }))
    const split = splitBucket(pf?.cashThb ?? 0, holdings)

    let opening = ZERO
    const actualByMonth: Record<string, Decimal> = {}
    for (const p of series) {
      if (p.date < startDate) opening = p.valueThb
      if (p.date < today) actualByMonth[monthKey(p.date)] = p.valueThb
    }
    const monthly = D(bucket.monthlyContribution)
    const depositedThisMonth = deposits
      .filter((d) => d.portfolioId === bucket.portfolioId && d.tradeDate >= startDate)
      .reduce((acc, d) => acc.plus(D(d.amount)), ZERO)
    const schedule = buildSchedule({
      startDate,
      dueDate: bucket.dueDate,
      today,
      targetAmount: bucket.targetAmount,
      monthlyContribution: monthly,
      contributionDay: bucket.contributionDay,
      openingBalance: opening,
      currentBalance: split.total,
      actualByMonth,
      depositedThisMonth: depositedThisMonth.gt(0) && depositedThisMonth.gte(monthly.times(CONTRIBUTION_RECORDED_SHARE)),
    })
    const isShort = schedule.shortfall.gt(D(bucket.targetAmount).times(SHORTFALL_TOLERANCE_PCT).div(100))

    const glide = glideDown({ cash: split.cash, holdings, rung })
    const next = nextRungChange(ladder, today, bucket.dueDate)
    const upcoming = next ? { date: next.date, rung: next.rung, glide: glideDown({ cash: split.cash, holdings, rung: next.rung, tolerancePct: 0 }) } : null

    const daysLeft = diffDays(today, bucket.dueDate)
    const status: PortfolioStatus =
      glide.severity === 'CRITICAL' || daysLeft < 0 || (isShort && daysLeft <= 30)
        ? 'RED'
        : isShort || glide.severity === 'NORMAL' || schedule.contributionOverdue
          ? 'YELLOW'
          : 'GREEN'

    return {
      bucket,
      ladderRows,
      ladder,
      pf,
      today,
      startDate,
      months,
      daysLeft,
      rung,
      holdings,
      split,
      schedule,
      isShort,
      glide,
      upcoming,
      series,
      riskLevel: settings.riskLevel,
      shockPct,
      status,
    }
  })
}

/* ───────────────────────────── DTO mappers ───────────────────────────── */

export const rungView = (r: RungInput, index: number): RungView => ({
  index,
  minMonths: r.minMonths,
  maxMonths: r.maxMonths,
  allowedAssetClasses: [...r.allowedAssetClasses],
  maxRiskyPct: toNum(r.maxRiskyPct, 2),
  expectedSafeYieldPct: toNum(r.expectedSafeYieldPct, 2),
  expectedRiskyYieldPct: toNum(r.expectedRiskyYieldPct, 2),
})

export const activeRungView = (r: ActiveRung): ActiveRungView => ({
  ...rungView(r, r.index),
  isMinimum: r.isMinimum,
  allowedSafe: [...r.allowedSafe],
  allowedVolatile: [...r.allowedVolatile],
})

export function toSummary(s: BucketState): BucketSummary {
  const { bucket: b, schedule, split } = s
  return {
    id: b.id,
    name: b.name,
    icon: b.icon,
    purpose: b.purpose,
    portfolioId: b.portfolioId,
    accountName: b.accountName,
    recurrence: b.recurrence,
    archived: b.archivedAt !== null,
    targetAmount: toNum(b.targetAmount, 2),
    balance: toNum(split.total, 2),
    progressPct: toNum(schedule.progressPct, 1),
    dueDate: b.dueDate,
    daysLeft: s.daysLeft,
    monthsLeft: b.dueDate > s.today ? diffMonths(s.today, b.dueDate) : 0,
    monthsLeftExact: Math.round(s.months * 100) / 100,
    overdue: s.daysLeft < 0,
    monthlyContribution: toNum(b.monthlyContribution, 2),
    contributionDay: b.contributionDay,
    nextContributionDate: schedule.nextContributionDate,
    contributionOverdue: schedule.contributionOverdue,
    remainingContributions: schedule.remainingContributions,
    expectedNow: toNum(schedule.expectedNow, 2),
    gapNow: toNum(schedule.gapNow, 2),
    projectedAtDue: toNum(schedule.projectedAtDue, 2),
    projectedShortfall: s.isShort ? toNum(schedule.shortfall, 2) : 0,
    projectedSurplus: toNum(schedule.surplus, 2),
    onTrack: !s.isShort,
    extraPerContribution: s.isShort ? toNum(schedule.extraPerContribution, 2) : 0,
    idleCash: toNum(split.cash, 2),
    safe: toNum(split.safe, 2),
    volatile: toNum(split.volatile, 2),
    earning: toNum(split.earning, 2),
    volatilePct: toNum(split.volatilePct, 2),
    idlePct: toNum(split.cashPct, 2),
    rung: activeRungView(s.rung),
    glide: { severity: s.glide.severity, amountToMove: toNum(s.glide.amountToMove, 2) },
    status: s.status,
    linkedTaxYear: b.linkedTaxYear,
    linkedGoalId: b.linkedGoalId,
    policies: b.policies,
    priceAsOf: s.pf?.priceAsOf ?? null,
  }
}

/**
 * SINK-04 placement suggestion for `amount`. `amountInCash` = the money is already recorded in
 * the bucket (idle cash / a deposit that was just confirmed).
 */
export function planFor(s: BucketState, amount: Decimal, basis: PlanView['basis'], amountInCash: boolean): PlanView {
  const { bucket: b, split } = s
  const plan = yieldPlan({
    amount,
    cash: split.cash,
    safe: split.safe,
    volatile: split.volatile,
    amountInCash,
    monthsLeft: s.months,
    rung: s.rung,
    riskLevel: s.riskLevel,
    targetAmount: b.targetAmount,
    // a contribution that is not in the bucket yet is already part of the projection
    projectedAtDue: s.schedule.projectedAtDue,
    baselineRatePct: b.baselineRatePct,
    shockPct: s.shockPct,
  })
  const held = (s.pf?.holdings ?? []).map((h) => ({ instrumentId: h.instrumentId, symbol: h.symbol, assetClass: h.assetClass }))
  const n = (v: Decimal, dp = 2) => toNum(v, dp)
  return {
    basis,
    mode: plan.mode,
    amount: n(plan.amount),
    safeAmount: n(plan.safeAmount),
    volatileAmount: n(plan.volatileAmount),
    safePct: n(plan.safePct, 1),
    volatilePct: n(plan.volatilePct, 1),
    rungCapPct: n(plan.rungCapPct),
    capPct: n(plan.capPct),
    safeClasses: plan.safeClasses,
    volatileClasses: plan.volatileClasses,
    safeYieldPct: n(plan.safeYieldPct),
    volatileYieldPct: n(plan.volatileYieldPct),
    expectedReturn: n(plan.expectedReturn),
    expectedSafeReturn: n(plan.expectedSafeReturn),
    expectedVolatileReturn: n(plan.expectedVolatileReturn),
    baselineReturn: n(plan.baselineReturn),
    extraVsBaseline: n(plan.extraVsBaseline),
    safeOnlyReturn: n(plan.safeOnlyReturn),
    shockPct: n(plan.shockPct),
    volatileAfter: n(plan.volatileAfter),
    worstCaseLoss: n(plan.worstCaseLoss),
    worstCaseBalanceAtDue: n(plan.worstCaseBalanceAtDue),
    worstCaseShortfall: n(plan.worstCaseShortfall),
    reasons: plan.reasons,
    monthsLeft: Math.round(s.months * 10) / 10,
    riskLevel: s.riskLevel,
    baselineRatePct: toNum(b.baselineRatePct, 2),
    safeHeld: held.filter((h) => plan.safeClasses.includes(h.assetClass)).map(({ instrumentId, symbol }) => ({ instrumentId, symbol })),
    volatileHeld: held.filter((h) => plan.volatileClasses.includes(h.assetClass)).map(({ instrumentId, symbol }) => ({ instrumentId, symbol })),
  }
}

/**
 * Contract (dashboard, AI snapshot, tax plan): one summary per active bucket, soonest due first.
 * Pass `today` in jobs / tests; pages use the request-memoised valuation.
 */
export async function getBucketSummaries(userId: string, opts: StateOptions = {}): Promise<BucketSummary[]> {
  return (await loadBucketStates(userId, opts)).map(toSummary)
}
