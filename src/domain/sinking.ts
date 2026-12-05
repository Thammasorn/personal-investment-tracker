/**
 * Sinking-fund optimizer ("เงินพักรอจ่าย") — pure Decimal math, no IO (SINK-02 … SINK-07, BR-06).
 *
 * A bucket collects a monthly contribution until a due date. The engine answers four questions:
 *   1. is the money on schedule?            → `buildSchedule`
 *   2. what may it be placed in right now?  → `rungFor` (time-to-need ladder) + `yieldPlan`
 *   3. what must be moved to safety now?    → `glideDown`
 *   4. did placing it beat doing nothing?   → `yearlySummary`
 *
 * BR-06 is enforced here, not in the UI: inside the ladder's minimum rung the active rung never
 * allows a volatile asset class, whatever the stored ladder row says.
 */
import { addDays, addMonths, addYears, diffDays, diffMonths, endOfMonth, monthKey, startOfMonth, yearOf, type ISODate } from './dates'
import { DEFAULT_LADDER } from './defaults'
import { VOLATILE_ASSET_CLASSES, type AssetClass, type BucketRecurrence } from './enums'
import { D, Decimal, HUNDRED, ZERO, max, min, pctOf, sum, type Num } from './money'

/** Assumed fall of volatile assets in the worst-case scenario (%). Callers pass the user's threshold. */
export const DEFAULT_SHOCK_PCT = 15
/** Typical Thai withholding tax on dividends (%) — an assumption shown to the user, not a tax calculation. */
export const DEFAULT_DIVIDEND_WHT_PCT = 10
/** Idle cash below this (THB) is not worth a placement nudge. */
export const PLACEMENT_MIN_IDLE = 5000
/** Closer than this to the due date (months) new money simply stays in cash, ready to pay. */
export const HOLD_CASH_MONTHS = 0.5
const DAYS_PER_MONTH = 30.4375
const DAYS_PER_YEAR = 365

/* ───────────────────────────── time ───────────────────────────── */

/**
 * Months from `today` to `dueDate`: whole calendar months plus the leftover days as a fraction.
 * 2026-09-20 → 2026-12-20 is exactly 3 (so it sits in the "3–6 months" rung). Past due → 0.
 */
export function monthsUntil(today: ISODate, dueDate: ISODate): number {
  if (dueDate <= today) return 0
  const whole = diffMonths(today, dueDate)
  const rest = diffDays(addMonths(today, whole), dueDate)
  return whole + Math.min(Math.max(rest, 0) / DAYS_PER_MONTH, 0.999)
}

/* ───────────────────────────── ladder (SINK-03) ───────────────────────────── */

export type RungInput = {
  minMonths: number
  maxMonths: number | null
  allowedAssetClasses: AssetClass[]
  maxRiskyPct: Num
  expectedSafeYieldPct: Num
  expectedRiskyYieldPct: Num
}

export type Rung = {
  minMonths: number
  maxMonths: number | null
  allowedAssetClasses: AssetClass[]
  maxRiskyPct: Decimal
  expectedSafeYieldPct: Decimal
  expectedRiskyYieldPct: Decimal
}

/** The rung that applies today, with BR-06 already applied. */
export type ActiveRung = Rung & {
  /** position in the ladder sorted by `minMonths` (0 = closest to the due date) */
  index: number
  /** the ladder's minimum rung — volatile assets are never suggested here (BR-06) */
  isMinimum: boolean
  /** allowed classes whose price does not swing */
  allowedSafe: AssetClass[]
  /** allowed volatile classes — empty whenever the cap is 0 */
  allowedVolatile: AssetClass[]
}

export const isVolatile = (assetClass: AssetClass): boolean => VOLATILE_ASSET_CLASSES.includes(assetClass)

/** Sorted ladder; an empty ladder falls back to the product default. */
export function normalizeLadder(rungs: RungInput[]): Rung[] {
  const src = rungs.length > 0 ? rungs : DEFAULT_LADDER
  return [...src]
    .sort((a, b) => a.minMonths - b.minMonths)
    .map((r) => ({
      minMonths: r.minMonths,
      maxMonths: r.maxMonths,
      allowedAssetClasses: [...r.allowedAssetClasses],
      maxRiskyPct: D(r.maxRiskyPct),
      expectedSafeYieldPct: D(r.expectedSafeYieldPct),
      expectedRiskyYieldPct: D(r.expectedRiskyYieldPct),
    }))
}

export type LadderIssue =
  | 'EMPTY'
  | 'START_NOT_ZERO'
  | 'BAD_RANGE'
  | 'NOT_CONTIGUOUS'
  | 'LAST_NOT_OPEN'
  | 'NO_ASSET_CLASS'
  | 'PCT_RANGE'
  | 'MIN_RUNG_VOLATILE'

/** Problems that make a user-edited ladder unusable. Empty array = valid. */
export function validateLadder(rungs: RungInput[]): LadderIssue[] {
  const issues = new Set<LadderIssue>()
  if (rungs.length === 0) return ['EMPTY']
  const sorted = [...rungs].sort((a, b) => a.minMonths - b.minMonths)
  if (sorted[0]!.minMonths !== 0) issues.add('START_NOT_ZERO')
  sorted.forEach((r, i) => {
    const next = sorted[i + 1]
    if (r.maxMonths !== null && r.maxMonths <= r.minMonths) issues.add('BAD_RANGE')
    if (next && r.maxMonths !== next.minMonths) issues.add('NOT_CONTIGUOUS')
    if (!next && r.maxMonths !== null) issues.add('LAST_NOT_OPEN')
    if (r.allowedAssetClasses.length === 0) issues.add('NO_ASSET_CLASS')
    const cap = D(r.maxRiskyPct)
    if (cap.lt(0) || cap.gt(100) || D(r.expectedSafeYieldPct).lt(0) || D(r.expectedRiskyYieldPct).lt(0)) issues.add('PCT_RANGE')
  })
  const first = sorted[0]!
  if (D(first.maxRiskyPct).gt(0) || first.allowedAssetClasses.some(isVolatile)) issues.add('MIN_RUNG_VOLATILE')
  return [...issues]
}

/**
 * Picks the rung for "months until due" (`minMonths ≤ m < maxMonths`). A ladder with gaps
 * resolves to the nearest rung below — i.e. the more conservative one.
 */
export function rungFor(ladder: RungInput[], months: number): ActiveRung {
  const rungs = normalizeLadder(ladder)
  let index = 0
  rungs.forEach((r, i) => {
    if (r.minMonths <= months) index = i
  })
  const exact = rungs.findIndex((r) => r.minMonths <= months && (r.maxMonths === null || months < r.maxMonths))
  if (exact >= 0) index = exact
  const rung = rungs[index]!
  const isMinimum = index === 0
  const volatileAllowed = !isMinimum && rung.maxRiskyPct.gt(0)
  const allowedVolatile = volatileAllowed ? rung.allowedAssetClasses.filter(isVolatile) : []
  const capPct = allowedVolatile.length > 0 ? Decimal.min(rung.maxRiskyPct, HUNDRED) : ZERO
  const allowedSafe = rung.allowedAssetClasses.filter((c) => !isVolatile(c))
  return {
    ...rung,
    allowedAssetClasses: [...allowedSafe, ...allowedVolatile],
    maxRiskyPct: capPct,
    expectedRiskyYieldPct: capPct.gt(0) ? rung.expectedRiskyYieldPct : ZERO,
    index,
    isMinimum,
    allowedSafe,
    allowedVolatile,
  }
}

/**
 * The next time the bucket drops into a stricter rung: the date it happens and that rung.
 * Null when it is already in the minimum rung or the due date has passed.
 */
export function nextRungChange(ladder: RungInput[], today: ISODate, dueDate: ISODate): { date: ISODate; rung: ActiveRung } | null {
  const current = rungFor(ladder, monthsUntil(today, dueDate))
  if (current.index === 0 || dueDate <= today) return null
  // the bucket leaves the current rung when months-left falls below its minMonths
  const boundary = addMonths(dueDate, -current.minMonths)
  const date = boundary <= today ? addDays(today, 1) : addDays(boundary, 1)
  return { date, rung: rungFor(ladder, Math.max(current.minMonths - 0.001, 0)) }
}

/**
 * Risk profile (ACC-03, level 1–5) scales the rung's cap on volatile assets: cautious investors
 * are offered less than the ladder allows, never more. Unknown level is treated as cautious.
 */
export function riskCapFactor(riskLevel: number | null | undefined): Decimal {
  if (riskLevel === null || riskLevel === undefined) return D('0.4')
  if (riskLevel <= 1) return ZERO
  if (riskLevel === 2) return D('0.4')
  if (riskLevel === 3) return D('0.7')
  return D(1)
}

/* ───────────────────────────── where the money is ───────────────────────────── */

export type HoldingInput = { key: string; assetClass: AssetClass; value: Num }

export type BucketSplit = {
  total: Decimal
  /** idle cash — earns (almost) nothing */
  cash: Decimal
  /** placed in assets whose price does not swing */
  safe: Decimal
  /** placed in assets that can fall materially */
  volatile: Decimal
  /** safe + volatile */
  earning: Decimal
  cashPct: Decimal
  safePct: Decimal
  volatilePct: Decimal
}

export function splitBucket(cash: Num, holdings: HoldingInput[]): BucketSplit {
  const c = max(cash, 0)
  const safe = sum(holdings.filter((h) => !isVolatile(h.assetClass)).map((h) => h.value))
  const volatile = sum(holdings.filter((h) => isVolatile(h.assetClass)).map((h) => h.value))
  const total = c.plus(safe).plus(volatile)
  return {
    total,
    cash: c,
    safe,
    volatile,
    earning: safe.plus(volatile),
    cashPct: pctOf(c, total),
    safePct: pctOf(safe, total),
    volatilePct: pctOf(volatile, total),
  }
}

/* ───────────────────────────── schedule (SINK-02) ───────────────────────────── */

/** Contribution dates of one cycle: the `contributionDay` of every month within [startDate, dueDate]. */
export function contributionDates(startDate: ISODate, dueDate: ISODate, contributionDay: number): ISODate[] {
  const day = String(Math.min(Math.max(Math.trunc(contributionDay), 1), 28)).padStart(2, '0')
  const out: ISODate[] = []
  for (let m = startOfMonth(startDate); m <= dueDate; m = addMonths(m, 1)) {
    const d = `${monthKey(m)}-${day}`
    if (d >= startDate && d <= dueDate) out.push(d)
  }
  return out
}

export type ScheduleInput = {
  /** first day of the current cycle */
  startDate: ISODate
  dueDate: ISODate
  today: ISODate
  targetAmount: Num
  monthlyContribution: Num
  /** 1–28 */
  contributionDay: number
  /** balance carried into the cycle (value at the end of the day before `startDate`) */
  openingBalance: Num
  /** what the bucket is worth right now */
  currentBalance: Num
  /** observed month-end balances, 'YYYY-MM' → THB (months before the current one) */
  actualByMonth: Record<string, Num>
  /** a contribution has already been recorded in the current calendar month */
  depositedThisMonth: boolean
}

export type SchedulePoint = {
  /** 'YYYY-MM' */
  month: string
  /** planned balance at the end of this month (or on the due date in the last month) */
  expected: Decimal
  /** observed balance — past months and the current one */
  actual: Decimal | null
  /** forecast — the current month onwards */
  projected: Decimal | null
}

export type Schedule = {
  points: SchedulePoint[]
  /** every planned contribution date of the cycle */
  dates: ISODate[]
  /** contributions still expected before the due date (incl. this month's when not recorded yet) */
  remainingContributions: number
  nextContributionDate: ISODate | null
  /** this month's contribution day has passed and nothing was recorded */
  contributionOverdue: boolean
  /** what the plan says should be there today */
  expectedNow: Decimal
  /** current − expectedNow (negative = behind the plan) */
  gapNow: Decimal
  /** the plan's balance on the due date (opening + all contributions) */
  plannedAtDue: Decimal
  /** forecast on the due date: current balance + remaining contributions (no investment return assumed) */
  projectedAtDue: Decimal
  /** target − projectedAtDue when positive */
  shortfall: Decimal
  /** projectedAtDue − target when positive */
  surplus: Decimal
  onTrack: boolean
  /** extra amount per remaining contribution that closes the shortfall (whole shortfall when none remain) */
  extraPerContribution: Decimal
  /** current balance as % of target, capped at 100 */
  progressPct: Decimal
}

export function buildSchedule(input: ScheduleInput): Schedule {
  const { startDate, dueDate, today } = input
  const monthly = max(input.monthlyContribution, 0)
  const opening = D(input.openingBalance)
  const current = D(input.currentBalance)
  const target = D(input.targetAmount)
  const dates = contributionDates(startDate, dueDate, input.contributionDay)
  const thisMonth = monthKey(today)

  const thisMonthDate = dates.find((d) => monthKey(d) === thisMonth) ?? null
  const pendingThisMonth = thisMonthDate !== null && !input.depositedThisMonth
  const future = dates.filter((d) => monthKey(d) > thisMonth)
  const remaining = monthly.isZero() ? [] : [...(pendingThisMonth ? [thisMonthDate] : []), ...future]
  const contributionOverdue = monthly.gt(0) && pendingThisMonth && thisMonthDate <= today
  const nextContributionDate = remaining[0] ?? null

  const plannedBy = (date: ISODate) => opening.plus(monthly.times(dates.filter((d) => d <= date).length))
  const projectedBy = (date: ISODate) => current.plus(monthly.times(remaining.filter((d) => d <= date).length))

  const firstMonth = startOfMonth(startDate < today ? startDate : today)
  const lastMonth = startOfMonth(dueDate > today ? dueDate : today)
  const points: SchedulePoint[] = []
  for (let m = firstMonth; m <= lastMonth; m = addMonths(m, 1)) {
    const key = monthKey(m)
    const end = key === monthKey(dueDate) ? dueDate : endOfMonth(m)
    const observed = input.actualByMonth[key]
    points.push({
      month: key,
      expected: plannedBy(end),
      actual: key === thisMonth ? current : key < thisMonth && observed !== undefined ? D(observed) : null,
      projected: key >= thisMonth ? projectedBy(end) : null,
    })
  }

  const expectedNow = plannedBy(today)
  const plannedAtDue = plannedBy(dueDate)
  const projectedAtDue = projectedBy(dueDate)
  const shortfall = max(target.minus(projectedAtDue), 0)
  const surplus = max(projectedAtDue.minus(target), 0)
  return {
    points,
    dates,
    remainingContributions: remaining.length,
    nextContributionDate,
    contributionOverdue,
    expectedNow,
    gapNow: current.minus(expectedNow),
    plannedAtDue,
    projectedAtDue,
    shortfall,
    surplus,
    onTrack: shortfall.lt('0.005'),
    extraPerContribution: shortfall.isZero() ? ZERO : shortfall.div(Math.max(remaining.length, 1)),
    progressPct: target.gt(0) ? min(pctOf(max(current, 0), target), HUNDRED) : HUNDRED,
  }
}

/* ───────────────────────────── yield plan (SINK-04) ───────────────────────────── */

export type YieldPlanInput = {
  /** the money to place — this month's contribution or the idle cash */
  amount: Num
  /** the bucket as it is now */
  cash: Num
  safe: Num
  volatile: Num
  /** true when `amount` is already sitting in `cash` (the deposit has been recorded) */
  amountInCash: boolean
  monthsLeft: number
  rung: ActiveRung
  /** ACC-03 risk level 1–5, null when not assessed */
  riskLevel: number | null
  targetAmount: Num
  /** forecast on the due date without any investment return (`Schedule.projectedAtDue`) */
  projectedAtDue: Num
  /** yield of leaving the money where it is (% p.a.) */
  baselineRatePct: Num
  /** assumed fall of volatile assets right before the due date (%) */
  shockPct?: Num
}

export type YieldPlanReason =
  /** inside the ladder's minimum rung — safe assets only (BR-06) */
  | 'MIN_RUNG'
  /** this rung does not allow volatile assets */
  | 'RUNG_SAFE_ONLY'
  /** too close to the due date to bother moving the money */
  | 'HOLD_CASH'
  /** risk profile lowered the cap */
  | 'RISK_LIMITED'
  /** no risk assessment yet — cautious cap used */
  | 'RISK_UNKNOWN'
  /** the bucket already holds as much volatile assets as the cap allows */
  | 'AT_CAP'

export type YieldPlan = {
  mode: 'HOLD_CASH' | 'SAFE_ONLY' | 'MIXED'
  amount: Decimal
  safeAmount: Decimal
  volatileAmount: Decimal
  safePct: Decimal
  volatilePct: Decimal
  /** the rung's cap on volatile assets (% of the bucket) */
  rungCapPct: Decimal
  /** cap after the risk profile */
  capPct: Decimal
  safeClasses: AssetClass[]
  volatileClasses: AssetClass[]
  safeYieldPct: Decimal
  volatileYieldPct: Decimal
  /** expected return in THB from now until the due date */
  expectedSafeReturn: Decimal
  expectedVolatileReturn: Decimal
  expectedReturn: Decimal
  /** what the same money earns if it is left alone */
  baselineReturn: Decimal
  extraVsBaseline: Decimal
  /** expected return if everything went into the safe option instead */
  safeOnlyReturn: Decimal
  shockPct: Decimal
  /** all volatile money in the bucket after following the plan */
  volatileAfter: Decimal
  /** THB lost if the volatile part falls by `shockPct` right before the due date */
  worstCaseLoss: Decimal
  worstCaseBalanceAtDue: Decimal
  /** THB missing against the target in that scenario */
  worstCaseShortfall: Decimal
  reasons: YieldPlanReason[]
}

export function yieldPlan(input: YieldPlanInput): YieldPlan {
  const amount = max(input.amount, 0)
  const { rung } = input
  const shockPct = D(input.shockPct ?? DEFAULT_SHOCK_PCT)
  const years = D(Math.max(input.monthsLeft, 0)).div(12)
  const reasons: YieldPlanReason[] = []

  const totalNow = D(input.cash).plus(input.safe).plus(input.volatile)
  const totalAfter = input.amountInCash ? totalNow : totalNow.plus(amount)
  const volatileNow = max(input.volatile, 0)

  const rungCapPct = rung.maxRiskyPct
  let capPct = rungCapPct
  if (rung.isMinimum) reasons.push('MIN_RUNG')
  else if (rungCapPct.isZero()) reasons.push('RUNG_SAFE_ONLY')
  else {
    const factor = riskCapFactor(input.riskLevel)
    capPct = rungCapPct.times(factor)
    if (input.riskLevel === null || input.riskLevel === undefined) reasons.push('RISK_UNKNOWN')
    else if (factor.lt(1)) reasons.push('RISK_LIMITED')
  }

  const holdCash = input.monthsLeft < HOLD_CASH_MONTHS
  if (holdCash) reasons.push('HOLD_CASH')

  let volatileAmount = ZERO
  if (!holdCash && capPct.gt(0)) {
    const room = totalAfter.times(capPct).div(HUNDRED).minus(volatileNow)
    volatileAmount = min(max(room, 0), amount)
    if (volatileAmount.isZero() && amount.gt(0)) reasons.push('AT_CAP')
  }
  const safeAmount = amount.minus(volatileAmount)

  const safeYieldPct = holdCash ? D(input.baselineRatePct) : rung.expectedSafeYieldPct
  const volatileYieldPct = rung.expectedRiskyYieldPct
  const expectedSafeReturn = safeAmount.times(safeYieldPct).div(HUNDRED).times(years)
  const expectedVolatileReturn = volatileAmount.times(volatileYieldPct).div(HUNDRED).times(years)
  const expectedReturn = expectedSafeReturn.plus(expectedVolatileReturn)
  const baselineReturn = amount.times(input.baselineRatePct).div(HUNDRED).times(years)

  const volatileAfter = volatileNow.plus(volatileAmount)
  const worstCaseLoss = volatileAfter.times(shockPct).div(HUNDRED)
  const worstCaseBalanceAtDue = D(input.projectedAtDue).minus(worstCaseLoss)

  return {
    mode: holdCash ? 'HOLD_CASH' : volatileAmount.gt(0) ? 'MIXED' : 'SAFE_ONLY',
    amount,
    safeAmount,
    volatileAmount,
    safePct: amount.gt(0) ? pctOf(safeAmount, amount) : HUNDRED,
    volatilePct: pctOf(volatileAmount, amount),
    rungCapPct,
    capPct,
    safeClasses: holdCash ? ['CASH'] : preferEarning(rung.allowedSafe),
    volatileClasses: volatileAmount.gt(0) ? rung.allowedVolatile : [],
    safeYieldPct,
    volatileYieldPct,
    expectedSafeReturn,
    expectedVolatileReturn,
    expectedReturn,
    baselineReturn,
    extraVsBaseline: expectedReturn.minus(baselineReturn),
    safeOnlyReturn: amount.times(safeYieldPct).div(HUNDRED).times(years),
    shockPct,
    volatileAfter,
    worstCaseLoss,
    worstCaseBalanceAtDue,
    worstCaseShortfall: max(D(input.targetAmount).minus(worstCaseBalanceAtDue), 0),
    reasons,
  }
}

/** Safe classes that actually earn something come first; plain cash is only listed when it is all there is. */
function preferEarning(classes: AssetClass[]): AssetClass[] {
  const earning = classes.filter((c) => c !== 'CASH')
  return earning.length > 0 ? earning : classes.length > 0 ? classes : ['CASH']
}

/* ───────────────────────────── glide-down (SINK-06) ───────────────────────────── */

export type GlideMoveReason =
  /** inside the minimum rung: every volatile asset has to go (BR-06) */
  | 'MIN_RUNG'
  /** this asset class is not allowed in the current rung at all */
  | 'CLASS_NOT_ALLOWED'
  /** allowed, but together the volatile assets exceed the rung's cap */
  | 'OVER_CAP'

export type GlideMove = { key: string; assetClass: AssetClass; value: Decimal; move: Decimal; reason: GlideMoveReason }

export type GlideDown = {
  severity: 'NONE' | 'NORMAL' | 'CRITICAL'
  total: Decimal
  volatile: Decimal
  volatilePct: Decimal
  capPct: Decimal
  /** volatile money the rung tolerates right now */
  allowedVolatile: Decimal
  /** THB that should move from volatile to safe assets now */
  amountToMove: Decimal
  moves: GlideMove[]
  /** non-volatile holdings whose class the rung does not list (e.g. a short-bond fund inside 3 months) */
  outOfRung: { key: string; assetClass: AssetClass; value: Decimal }[]
}

export type GlideInput = {
  cash: Num
  holdings: HoldingInput[]
  rung: ActiveRung
  /**
   * Excess below this % of the bucket is ignored outside the minimum rung, so a small price
   * move does not flip the alert on and off. Default 1.
   */
  tolerancePct?: Num
}

export function glideDown(input: GlideInput): GlideDown {
  const { rung } = input
  const split = splitBucket(input.cash, input.holdings)
  const volatileHoldings = input.holdings.filter((h) => isVolatile(h.assetClass) && D(h.value).gt(0))
  const capPct = rung.maxRiskyPct
  const allowedVolatile = split.total.times(capPct).div(HUNDRED)

  const moves: GlideMove[] = []
  // 1) classes the rung forbids outright leave completely
  const kept: HoldingInput[] = []
  for (const h of volatileHoldings) {
    if (rung.allowedVolatile.includes(h.assetClass)) kept.push(h)
    else {
      moves.push({
        key: h.key,
        assetClass: h.assetClass,
        value: D(h.value),
        move: D(h.value),
        reason: rung.isMinimum ? 'MIN_RUNG' : 'CLASS_NOT_ALLOWED',
      })
    }
  }
  // 2) what remains is trimmed pro rata down to the cap
  const keptTotal = sum(kept.map((h) => h.value))
  const excess = max(keptTotal.minus(allowedVolatile), 0)
  const tolerance = split.total.times(D(input.tolerancePct ?? 1)).div(HUNDRED)
  if (excess.gt(tolerance)) {
    for (const h of kept) {
      moves.push({
        key: h.key,
        assetClass: h.assetClass,
        value: D(h.value),
        move: excess.times(h.value).div(keptTotal),
        reason: 'OVER_CAP',
      })
    }
  }

  const amountToMove = sum(moves.map((m) => m.move))
  const outOfRung = input.holdings
    .filter((h) => !isVolatile(h.assetClass) && D(h.value).gt(0) && !rung.allowedSafe.includes(h.assetClass))
    .map((h) => ({ key: h.key, assetClass: h.assetClass, value: D(h.value) }))

  return {
    severity: amountToMove.lte(0) ? 'NONE' : rung.isMinimum ? 'CRITICAL' : 'NORMAL',
    total: split.total,
    volatile: split.volatile,
    volatilePct: split.volatilePct,
    capPct,
    allowedVolatile,
    amountToMove,
    moves: moves.sort((a, b) => b.move.cmp(a.move)),
    outOfRung,
  }
}

/* ───────────────────────────── yearly summary (SINK-07) ───────────────────────────── */

export type YearlyInput = {
  /** value at the end of this day opens the period (e.g. 31 Dec of the previous year) */
  from: ISODate
  /** value at the end of this day closes it */
  to: ISODate
  openingValue: Num
  closingValue: Num
  /** money moved in (+) / out (−) of the bucket, dated within (from, to] */
  flows: { date: ISODate; amount: Num }[]
  /** savings-account rate the money would have earned untouched (% p.a.) */
  baselineRatePct: Num
}

export type YearlySummary = {
  days: number
  netFlows: Decimal
  /** what the bucket actually earned: interest, dividends and price changes */
  earned: Decimal
  /** what the same cash flows would have earned at the baseline rate (simple daily interest) */
  baselineEarned: Decimal
  /** earned − baselineEarned */
  extra: Decimal
  /** time-weighted average money at work */
  avgBalance: Decimal
  /** earned ÷ avgBalance, annualised (%) */
  yieldPct: Decimal
}

export function yearlySummary(input: YearlyInput): YearlySummary {
  const days = Math.max(diffDays(input.from, input.to), 0)
  const flows = input.flows.filter((f) => f.date > input.from && f.date <= input.to)
  const netFlows = sum(flows.map((f) => f.amount))
  const earned = D(input.closingValue).minus(input.openingValue).minus(netFlows)

  // balance-days: every baht counts for the days it was in the bucket
  let balanceDays = D(input.openingValue).times(days)
  for (const f of flows) balanceDays = balanceDays.plus(D(f.amount).times(diffDays(f.date, input.to)))
  balanceDays = max(balanceDays, 0)

  const baselineEarned = balanceDays.times(input.baselineRatePct).div(HUNDRED).div(DAYS_PER_YEAR)
  const avgBalance = days > 0 ? balanceDays.div(days) : D(input.openingValue)
  const yieldPct = avgBalance.gt(0) && days > 0 ? earned.div(avgBalance).times(DAYS_PER_YEAR).div(days).times(HUNDRED) : ZERO
  return { days, netFlows, earned, baselineEarned, extra: earned.minus(baselineEarned), avgBalance, yieldPct }
}

/* ───────────────────────────── cycle roll-over ───────────────────────────── */

export type PolicyDates = { dueDate: ISODate }

export type RollInput<P extends PolicyDates> = {
  dueDate: ISODate
  recurrence: BucketRecurrence
  /** the day the bill was paid */
  paidDate: ISODate
  policies: P[]
  linkedTaxYear: number | null
}

export type RolledCycle<P extends PolicyDates> = {
  dueDate: ISODate
  startDate: ISODate
  policies: P[]
  linkedTaxYear: number | null
}

/**
 * After the payment a YEARLY bucket starts its next cycle: the due date moves one year on
 * (further when the payment was very late), the cycle starts the day after the payment, policy
 * due dates that have passed move with it and a linked tax year follows the new due date.
 * Returns null for one-off buckets.
 */
export function rollCycle<P extends PolicyDates>(input: RollInput<P>): RolledCycle<P> | null {
  if (input.recurrence !== 'YEARLY') return null
  let dueDate = addYears(input.dueDate, 1)
  while (dueDate <= input.paidDate) dueDate = addYears(dueDate, 1)
  const cutoff = input.paidDate > input.dueDate ? input.paidDate : input.dueDate
  return {
    dueDate,
    startDate: addDays(input.paidDate, 1),
    policies: input.policies.map((p) => {
      let d = p.dueDate
      while (d <= cutoff) d = addYears(d, 1)
      return { ...p, dueDate: d }
    }),
    linkedTaxYear: input.linkedTaxYear === null ? null : yearOf(dueDate),
  }
}

/* ───────────────────────────── dividend capture calendar (SINK-05) ───────────────────────────── */

export type DividendEventInput = {
  instrumentId: string
  xdDate: ISODate
  payDate: ISODate | null
  amountPerUnit: Num
  /** latest price, for the yield of this single payment */
  price: Num | null
}

export type DividendCaptureRow = {
  instrumentId: string
  xdDate: ISODate
  payDate: ISODate | null
  amountPerUnit: Decimal
  /** withholding tax per unit */
  taxPerUnit: Decimal
  netPerUnit: Decimal
  /** net dividend ÷ price (%) — null without a price */
  netYieldPct: Decimal | null
  /** the cash is expected in the account on or before the bucket's due date */
  paidBeforeDue: boolean
  daysToXd: number
}

/** Upcoming XD dates that fall before the bucket's due date, soonest first. Information only. */
export function dividendCapture(
  events: DividendEventInput[],
  opts: { today: ISODate; dueDate: ISODate; whtPct?: Num },
): DividendCaptureRow[] {
  const wht = D(opts.whtPct ?? DEFAULT_DIVIDEND_WHT_PCT)
  return events
    .filter((e) => e.xdDate > opts.today && e.xdDate < opts.dueDate)
    .sort((a, b) => (a.xdDate < b.xdDate ? -1 : a.xdDate > b.xdDate ? 1 : 0))
    .map((e) => {
      const amount = D(e.amountPerUnit)
      const tax = amount.times(wht).div(HUNDRED)
      const net = amount.minus(tax)
      const price = e.price === null ? null : D(e.price)
      return {
        instrumentId: e.instrumentId,
        xdDate: e.xdDate,
        payDate: e.payDate,
        amountPerUnit: amount,
        taxPerUnit: tax,
        netPerUnit: net,
        netYieldPct: price && price.gt(0) ? pctOf(net, price) : null,
        paidBeforeDue: e.payDate !== null && e.payDate <= opts.dueDate,
        daysToXd: diffDays(opts.today, e.xdDate),
      }
    })
}
