/**
 * View DTOs of the buckets module (plain rounded numbers for display — never feed them back
 * into money math). Type-only file: safe to import from client components.
 */
import type { InsurancePolicyInfo } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import type { AssetClass, BucketPurpose, BucketRecurrence, PortfolioStatus, TransactionType } from '@/domain/enums'
import type { GlideMoveReason, LadderIssue, YieldPlanReason } from '@/domain/sinking'

export type { LadderIssue }

export type RungView = {
  index: number
  minMonths: number
  maxMonths: number | null
  /** as stored (what the editor shows) */
  allowedAssetClasses: AssetClass[]
  /** cap on volatile assets, % of the bucket */
  maxRiskyPct: number
  expectedSafeYieldPct: number
  expectedRiskyYieldPct: number
}

export type ActiveRungView = RungView & {
  isMinimum: boolean
  allowedSafe: AssetClass[]
  allowedVolatile: AssetClass[]
}

/** Contract DTO — used by the dashboard, the AI snapshot and the tax plan. */
export type BucketSummary = {
  id: string
  name: string
  icon: string | null
  purpose: BucketPurpose
  portfolioId: string | null
  accountName: string | null
  recurrence: BucketRecurrence
  archived: boolean

  targetAmount: number
  /** what the bucket is worth now (cash + placements) */
  balance: number
  progressPct: number

  dueDate: ISODate
  daysLeft: number
  /** whole months until the due date (0 when less than a month or past due) */
  monthsLeft: number
  /** fractional months used to pick the ladder rung */
  monthsLeftExact: number
  overdue: boolean

  monthlyContribution: number
  contributionDay: number
  nextContributionDate: ISODate | null
  /** this month's contribution day has passed with no deposit recorded */
  contributionOverdue: boolean
  remainingContributions: number

  /** plan vs reality (SINK-02) */
  expectedNow: number
  gapNow: number
  projectedAtDue: number
  projectedShortfall: number
  projectedSurplus: number
  /** projection reaches the target (within a 0.5 % tolerance) */
  onTrack: boolean
  extraPerContribution: number

  /** where the money is (SINK-03) */
  idleCash: number
  safe: number
  volatile: number
  earning: number
  volatilePct: number
  idlePct: number

  rung: ActiveRungView
  /** SINK-06 */
  glide: { severity: 'NONE' | 'NORMAL' | 'CRITICAL'; amountToMove: number }
  status: PortfolioStatus

  linkedTaxYear: number | null
  linkedGoalId: string | null
  policies: InsurancePolicyInfo[]
  /** oldest price date among the bucket's holdings */
  priceAsOf: ISODate | null
}

export type PlanView = {
  /** what this plan is about */
  basis: 'IDLE_CASH' | 'NEXT_CONTRIBUTION' | 'CONTRIBUTION'
  mode: 'HOLD_CASH' | 'SAFE_ONLY' | 'MIXED'
  amount: number
  safeAmount: number
  volatileAmount: number
  safePct: number
  volatilePct: number
  rungCapPct: number
  capPct: number
  safeClasses: AssetClass[]
  volatileClasses: AssetClass[]
  safeYieldPct: number
  volatileYieldPct: number
  expectedReturn: number
  expectedSafeReturn: number
  expectedVolatileReturn: number
  baselineReturn: number
  extraVsBaseline: number
  safeOnlyReturn: number
  shockPct: number
  volatileAfter: number
  worstCaseLoss: number
  worstCaseBalanceAtDue: number
  worstCaseShortfall: number
  reasons: YieldPlanReason[]
  monthsLeft: number
  riskLevel: number | null
  baselineRatePct: number
  /** instruments already held in the bucket that fit each side — examples, not advice */
  safeHeld: { instrumentId: string; symbol: string }[]
  volatileHeld: { instrumentId: string; symbol: string }[]
}

export type BucketHoldingView = {
  instrumentId: string
  symbol: string
  name: string
  assetClass: AssetClass
  group: 'SAFE' | 'VOLATILE'
  valueThb: number
  weightPct: number
  unrealizedThb: number
  /** the current rung allows this asset class */
  allowedNow: boolean
}

export type GlideView = {
  severity: 'NONE' | 'NORMAL' | 'CRITICAL'
  total: number
  volatile: number
  volatilePct: number
  capPct: number
  allowedVolatile: number
  amountToMove: number
  moves: { instrumentId: string; symbol: string; assetClass: AssetClass; valueThb: number; move: number; reason: GlideMoveReason }[]
  outOfRung: { instrumentId: string; symbol: string; assetClass: AssetClass; valueThb: number }[]
  /** the next, stricter rung and what will have to move by then */
  upcoming: { date: ISODate; daysUntil: number; capPct: number; amountToMove: number; minMonths: number; maxMonths: number | null } | null
}

export type TimelinePoint = { month: string; expected: number; actual: number | null; projected: number | null }

export type DividendRowView = {
  instrumentId: string
  symbol: string
  name: string
  /** why it is listed */
  origin: 'BUCKET' | 'HELD' | 'WATCHLIST'
  xdDate: ISODate
  payDate: ISODate | null
  daysToXd: number
  amountPerUnit: number
  taxPerUnit: number
  netPerUnit: number
  netYieldPct: number | null
  price: number | null
  paidBeforeDue: boolean
}

export type YearSummaryView = {
  year: number
  from: ISODate
  to: ISODate
  /** the year is still running */
  partial: boolean
  netFlows: number
  earned: number
  baselineEarned: number
  extra: number
  avgBalance: number
  yieldPct: number
  baselineRatePct: number
}

export type BucketTxView = {
  id: string
  date: ISODate
  type: TransactionType
  symbol: string | null
  amount: number
  note: string | null
}

export type BucketDetail = {
  summary: BucketSummary
  startDate: ISODate
  baselineRatePct: number
  riskLevel: number | null
  shockPct: number
  whtPct: number
  timeline: TimelinePoint[]
  plannedAtDue: number
  holdings: BucketHoldingView[]
  /** plan for the cash that is sitting idle right now (null when there is none) */
  planIdle: PlanView | null
  /** plan for the next monthly contribution (null when the bucket has no contribution) */
  planNext: PlanView | null
  glide: GlideView
  ladder: RungView[]
  ladderIsDefault: boolean
  dividends: { visible: boolean; rows: DividendRowView[] }
  years: YearSummaryView[]
  recent: BucketTxView[]
  goal: { id: string; name: string; icon: string | null } | null
  goalOptions: { id: string; name: string; icon: string | null }[]
  /**
   * TAX-03 link. `plan` is null when the year has no plan targets. When the plan is linked to this
   * bucket, `gap` is the same number /tax shows (projection at due − still to buy); `inSync` = the
   * bucket's target / due date already follow the plan.
   */
  taxPlan: {
    year: number
    plan: { totalTarget: number; bought: number; remaining: number; endDate: ISODate; linkedHere: boolean; inSync: boolean; gap: number | null } | null
  } | null
  /** other portfolio already archived / removed */
  portfolioMissing: boolean
}
