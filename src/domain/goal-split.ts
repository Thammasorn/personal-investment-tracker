/**
 * Shared portfolios (GOAL-08). Pure — no IO.
 *
 * One portfolio can hold money for several goals. A goal owns a share (%) of the portfolio, so its
 * slice moves with the market and with every deposit / withdrawal (pro-rata). The owner may type a
 * baht amount instead; it is turned into a share at today's value and only the share is kept.
 * Shares of a portfolio add up to at most 100 — what is left has no goal yet.
 */
import { D, Decimal, HUNDRED, ZERO, round, sum, type Num } from './money'

/** decimals kept for a share: enough for a typed baht amount to read back to the satang */
export const SHARE_DP = 8

export type GoalShare = { goalId: string; sharePct: Num }
export type GoalAmount = { goalId: string; amount: Num }

export type SplitIssue = 'NOT_POSITIVE' | 'DUPLICATE_GOAL' | 'OVER_100'

/** A share as stored: 8 decimals, rounded down so a set of shares can never creep above 100. */
export function normalizeShare(v: Num): Decimal {
  return D(v).toDecimalPlaces(SHARE_DP, Decimal.ROUND_DOWN)
}

export function totalShare(shares: readonly GoalShare[]): Decimal {
  return sum(shares.map((s) => s.sharePct))
}

/** Share of the portfolio that no goal owns (never negative). */
export function freeShare(shares: readonly GoalShare[]): Decimal {
  return Decimal.max(HUNDRED.minus(totalShare(shares)), ZERO)
}

/** What is wrong with a split; empty when it can be saved. */
export function validateSplit(shares: readonly GoalShare[]): SplitIssue[] {
  const issues = new Set<SplitIssue>()
  const seen = new Set<string>()
  for (const s of shares) {
    if (D(s.sharePct).lte(0)) issues.add('NOT_POSITIVE')
    if (seen.has(s.goalId)) issues.add('DUPLICATE_GOAL')
    seen.add(s.goalId)
  }
  if (totalShare(shares).gt(HUNDRED)) issues.add('OVER_100')
  return [...issues]
}

/** Baht of one share at the given portfolio value (2 dp). */
export function amountOfShare(valueThb: Num, sharePct: Num): Decimal {
  return round(D(valueThb).times(D(sharePct)).div(HUNDRED))
}

export type SliceValues = {
  slices: { goalId: string; sharePct: Decimal; value: Decimal }[]
  unassignedPct: Decimal
  unassigned: Decimal
}

/**
 * Splits a portfolio value between its goals. Every slice is rounded to the satang and the rounding
 * difference goes to the money without a goal — or to the largest slice when every baht is taken —
 * so slices + unassigned always equal the portfolio value.
 */
export function sliceValues(valueThb: Num, shares: readonly GoalShare[]): SliceValues {
  const value = round(valueThb)
  const slices = shares.map((s) => ({ goalId: s.goalId, sharePct: D(s.sharePct), value: amountOfShare(value, s.sharePct) }))
  const unassignedPct = freeShare(shares)
  let unassigned = value.minus(sum(slices.map((s) => s.value)))
  const takeRounding = unassignedPct.isZero() || unassigned.isNegative()
  if (takeRounding && slices.length > 0 && value.gt(0) && !unassigned.isZero()) {
    const largest = slices.reduce((a, b) => (b.value.gt(a.value) ? b : a))
    largest.value = largest.value.plus(unassigned)
    unassigned = ZERO
  }
  return { slices, unassignedPct, unassigned }
}

/**
 * Shares for baht amounts typed at today's value; null when the portfolio is worth nothing (a share
 * of nothing cannot be worked out — use % instead). Amounts that cover the whole value give exactly
 * 100 %. Amounts above the value give more than 100 % — `validateSplit` reports it.
 */
export function sharesFromAmounts(valueThb: Num, amounts: readonly GoalAmount[]): { goalId: string; sharePct: Decimal }[] | null {
  const value = D(valueThb)
  if (value.lte(0)) return null
  const shares = amounts.map((a) => ({ goalId: a.goalId, sharePct: normalizeShare(D(a.amount).div(value).times(HUNDRED)) }))
  const covered = round(sum(amounts.map((a) => a.amount))).eq(round(value))
  if (covered && shares.length > 0) {
    const largest = shares.reduce((a, b) => (b.sharePct.gt(a.sharePct) ? b : a))
    largest.sharePct = largest.sharePct.plus(HUNDRED.minus(sum(shares.map((s) => s.sharePct))))
  }
  return shares
}

/** The whole portfolio in equal parts; the first goal takes the indivisible remainder. */
export function equalSplit(goalIds: readonly string[]): { goalId: string; sharePct: Decimal }[] {
  if (goalIds.length === 0) return []
  const each = normalizeShare(HUNDRED.div(goalIds.length))
  const rest = HUNDRED.minus(each.times(goalIds.length))
  return goalIds.map((goalId, i) => ({ goalId, sharePct: i === 0 ? each.plus(rest) : each }))
}

/** True when two splits give every goal the same share (order does not matter). */
export function sameSplit(a: readonly GoalShare[], b: readonly GoalShare[]): boolean {
  if (a.length !== b.length) return false
  const byGoal = new Map(a.map((s) => [s.goalId, normalizeShare(s.sharePct)]))
  return b.every((s) => byGoal.get(s.goalId)?.eq(normalizeShare(s.sharePct)) ?? false)
}
