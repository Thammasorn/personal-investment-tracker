/** Goals: CRUD, portfolio / bucket links and progress summaries (GOAL-01/02). */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { buckets, goals, portfolios } from '@/db/schema'
import { todayBkk, type ISODate } from '@/domain/dates'
import type { PortfolioType } from '@/domain/enums'
import { goalProgress, type GoalVerdict } from '@/domain/goals'
import { D, ZERO, toDb, toNum } from '@/domain/money'
import { getValuation, type Valuation } from '@/server/core/valuation'
import { invalid, notFound } from '@/server/errors'

export type GoalRow = typeof goals.$inferSelect

export const GOAL_CATEGORIES = ['RETIREMENT', 'HOME', 'EMERGENCY', 'EDUCATION', 'TRAVEL', 'OTHER'] as const
export type GoalCategory = (typeof GOAL_CATEGORIES)[number]

export type GoalLink = {
  kind: 'PORTFOLIO' | 'BUCKET'
  id: string
  name: string
  /** value counted toward the goal (0 for a bucket whose portfolio is already linked itself) */
  valueThb: number
  portfolioType: PortfolioType | null
  icon: string | null
}

export type GoalSummary = {
  id: string
  name: string
  category: string
  icon: string | null
  /** 1 high · 2 medium · 3 low */
  priority: number
  note: string | null
  targetAmount: number
  targetDate: ISODate
  /** GOAL-02 assumptions (user-adjustable) */
  expectedReturnPct: number
  monthlyContribution: number
  currentValueThb: number
  progressPct: number
  remainingThb: number
  monthsLeft: number
  /** value expected on the target date with the current plan */
  projectedValueThb: number
  projectedPct: number
  /** projected − target (negative = shortfall) */
  projectedGapThb: number
  verdict: GoalVerdict
  /** monthly contribution that hits the target on time */
  requiredMonthly: number
  extraMonthlyNeeded: number
  reachDate: ISODate | null
  links: GoalLink[]
}

export type GoalInput = {
  name: string
  category?: string
  icon?: string | null
  targetAmount: number
  targetDate: ISODate
  priority?: number
  expectedReturnPct?: number
  monthlyContribution?: number
  note?: string | null
}

async function ownGoal(userId: string, id: string): Promise<GoalRow> {
  const [row] = await db
    .select()
    .from(goals)
    .where(and(eq(goals.userId, userId), eq(goals.id, id)))
  if (!row) throw notFound('ไม่พบเป้าหมายนี้')
  return row
}

function summarize(
  g: GoalRow,
  valuation: Valuation,
  bucketRows: (typeof buckets.$inferSelect)[],
  today: ISODate,
): GoalSummary {
  const links: GoalLink[] = []
  const counted = new Set<string>()
  let current = ZERO
  for (const p of valuation.portfolios) {
    if (p.goalId !== g.id) continue
    counted.add(p.id)
    current = current.plus(p.valueThb)
    links.push({ kind: 'PORTFOLIO', id: p.id, name: p.name, valueThb: p.valueThb, portfolioType: p.type, icon: null })
  }
  for (const b of bucketRows) {
    if (b.linkedGoalId !== g.id) continue
    const pf = b.portfolioId ? valuation.portfolios.find((p) => p.id === b.portfolioId) : undefined
    const value = pf && !counted.has(pf.id) ? pf.valueThb : 0
    if (pf) counted.add(pf.id)
    current = current.plus(value)
    links.push({ kind: 'BUCKET', id: b.id, name: b.name, valueThb: value, portfolioType: pf?.type ?? null, icon: b.icon })
  }
  const p = goalProgress({
    currentValue: current,
    targetAmount: D(g.targetAmount),
    targetDate: g.targetDate,
    today,
    monthlyContribution: D(g.monthlyContribution),
    annualReturnPct: D(g.expectedReturnPct),
  })
  return {
    id: g.id,
    name: g.name,
    category: g.category,
    icon: g.icon,
    priority: g.priority,
    note: g.note,
    targetAmount: toNum(g.targetAmount, 2),
    targetDate: g.targetDate,
    expectedReturnPct: toNum(g.expectedReturnPct, 2),
    monthlyContribution: toNum(g.monthlyContribution, 2),
    currentValueThb: toNum(current, 2),
    progressPct: toNum(p.progressPct, 2),
    remainingThb: toNum(p.remaining, 2),
    monthsLeft: p.monthsLeft,
    projectedValueThb: toNum(p.projectedValue, 2),
    projectedPct: toNum(p.projectedPct, 2),
    projectedGapThb: toNum(p.projectedGap, 2),
    verdict: p.verdict,
    requiredMonthly: toNum(p.requiredMonthly, 2),
    extraMonthlyNeeded: toNum(p.extraMonthlyNeeded, 2),
    reachDate: p.reachDate,
    links,
  }
}

/**
 * GOAL-02: every active goal with its progress, projection and linked portfolios / buckets,
 * ordered by priority then target date. Pass a valuation in jobs / tests; pages use the
 * request-memoised one.
 */
export async function getGoalSummaries(userId: string, valuation?: Valuation): Promise<GoalSummary[]> {
  const rows = await db
    .select()
    .from(goals)
    .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)))
    .orderBy(asc(goals.priority), asc(goals.targetDate), asc(goals.createdAt))
  if (rows.length === 0) return []
  const v = valuation ?? (await getValuation(userId))
  const bucketRows = await db
    .select()
    .from(buckets)
    .where(
      and(
        eq(buckets.userId, userId),
        isNull(buckets.archivedAt),
        inArray(
          buckets.linkedGoalId,
          rows.map((r) => r.id),
        ),
      ),
    )
  return rows.map((g) => summarize(g, v, bucketRows, v.today ?? todayBkk()))
}

export async function getGoalSummary(userId: string, goalId: string, valuation?: Valuation): Promise<GoalSummary | null> {
  const all = await getGoalSummaries(userId, valuation)
  return all.find((g) => g.id === goalId) ?? null
}

function toValues(input: GoalInput) {
  if (!input.name.trim()) throw invalid('กรุณาตั้งชื่อเป้าหมาย', { name: 'กรุณาตั้งชื่อเป้าหมาย' })
  if (!(input.targetAmount > 0)) throw invalid('ยอดเป้าหมายต้องมากกว่า 0', { targetAmount: 'ต้องมากกว่า 0' })
  return {
    name: input.name.trim(),
    category: input.category ?? 'OTHER',
    icon: input.icon?.trim() || null,
    targetAmount: toDb(input.targetAmount),
    targetDate: input.targetDate,
    priority: input.priority ?? 2,
    expectedReturnPct: toDb(input.expectedReturnPct ?? 5),
    monthlyContribution: toDb(input.monthlyContribution ?? 0),
    note: input.note?.trim() || null,
  }
}

/** GOAL-01 */
export async function createGoal(userId: string, input: GoalInput): Promise<GoalRow> {
  const [row] = await db
    .insert(goals)
    .values({ userId, ...toValues(input) })
    .returning()
  return row!
}

export async function updateGoal(userId: string, id: string, input: GoalInput): Promise<GoalRow> {
  await ownGoal(userId, id)
  const [row] = await db
    .update(goals)
    .set(toValues(input))
    .where(and(eq(goals.userId, userId), eq(goals.id, id)))
    .returning()
  return row!
}

/** GOAL-02: only the projection assumptions (expected return, monthly contribution). */
export async function updateGoalAssumptions(
  userId: string,
  id: string,
  a: { expectedReturnPct: number; monthlyContribution: number },
): Promise<void> {
  await ownGoal(userId, id)
  await db
    .update(goals)
    .set({ expectedReturnPct: toDb(a.expectedReturnPct), monthlyContribution: toDb(a.monthlyContribution) })
    .where(and(eq(goals.userId, userId), eq(goals.id, id)))
}

/** Deletes the goal; linked portfolios / buckets are simply unlinked (FK set null). */
export async function deleteGoal(userId: string, id: string): Promise<void> {
  await ownGoal(userId, id)
  await db.delete(goals).where(and(eq(goals.userId, userId), eq(goals.id, id)))
}

/** GOAL-02: link (goalId) or unlink (null) a portfolio. One portfolio serves one goal. */
export async function linkPortfolioToGoal(userId: string, portfolioId: string, goalId: string | null): Promise<void> {
  if (goalId) await ownGoal(userId, goalId)
  const rows = await db
    .update(portfolios)
    .set({ goalId })
    .where(and(eq(portfolios.userId, userId), eq(portfolios.id, portfolioId)))
    .returning({ id: portfolios.id })
  if (rows.length === 0) throw notFound('ไม่พบพอร์ตนี้')
}

/** GOAL-02: link (goalId) or unlink (null) a sinking-fund bucket. */
export async function linkBucketToGoal(userId: string, bucketId: string, goalId: string | null): Promise<void> {
  if (goalId) await ownGoal(userId, goalId)
  const rows = await db
    .update(buckets)
    .set({ linkedGoalId: goalId })
    .where(and(eq(buckets.userId, userId), eq(buckets.id, bucketId)))
    .returning({ id: buckets.id })
  if (rows.length === 0) throw notFound('ไม่พบเงินพักก้อนนี้')
}

export type LinkCandidate = {
  kind: 'PORTFOLIO' | 'BUCKET'
  id: string
  name: string
  valueThb: number
  /** goal it is linked to right now (null = free) */
  goalId: string | null
  goalName: string | null
}

/** Everything that could be linked to a goal, with where it is linked today. */
export async function listLinkCandidates(userId: string, valuation?: Valuation): Promise<LinkCandidate[]> {
  const v = valuation ?? (await getValuation(userId))
  const [goalRows, bucketRows] = await Promise.all([
    db.select({ id: goals.id, name: goals.name }).from(goals).where(eq(goals.userId, userId)),
    db
      .select()
      .from(buckets)
      .where(and(eq(buckets.userId, userId), isNull(buckets.archivedAt)))
      .orderBy(asc(buckets.createdAt)),
  ])
  const goalName = new Map(goalRows.map((g) => [g.id, g.name]))
  const bucketPortfolios = new Set(bucketRows.map((b) => b.portfolioId).filter((x): x is string => !!x))
  const out: LinkCandidate[] = []
  for (const p of v.portfolios) {
    // a sinking-fund portfolio is linked through its bucket
    if (bucketPortfolios.has(p.id)) continue
    out.push({ kind: 'PORTFOLIO', id: p.id, name: p.name, valueThb: p.valueThb, goalId: p.goalId, goalName: p.goalId ? (goalName.get(p.goalId) ?? null) : null })
  }
  for (const b of bucketRows) {
    const pf = b.portfolioId ? v.portfolios.find((p) => p.id === b.portfolioId) : undefined
    out.push({ kind: 'BUCKET', id: b.id, name: b.name, valueThb: pf?.valueThb ?? 0, goalId: b.linkedGoalId, goalName: b.linkedGoalId ? (goalName.get(b.linkedGoalId) ?? null) : null })
  }
  return out
}
