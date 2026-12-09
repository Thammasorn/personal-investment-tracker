/** Goals: CRUD, portfolio / bucket links, planned events and progress summaries (GOAL-01/02/07/08). */
import { and, asc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { buckets, goals } from '@/db/schema'
import { isValidISODate, todayBkk, type ISODate } from '@/domain/dates'
import { DEFAULT_INFLATION_PCT } from '@/domain/defaults'
import type { PortfolioType } from '@/domain/enums'
import { GOAL_EVENT_KINDS, MAX_GOAL_EVENTS, planProgress, type GoalEvent, type GoalEventKind, type GoalPlan } from '@/domain/goal-plan'
import type { GoalVerdict } from '@/domain/goals'
import { D, ZERO, toDb, toNum } from '@/domain/money'
import { resolveActions } from '@/server/core/inbox'
import { getValuation, type Valuation } from '@/server/core/valuation'
import { invalid, notFound } from '@/server/errors'
import { getPortfolioSplits, type PortfolioGoalShare, type PortfolioSplit } from './allocations'

export type GoalRow = typeof goals.$inferSelect

export const GOAL_CATEGORIES = ['RETIREMENT', 'HOME', 'EMERGENCY', 'EDUCATION', 'TRAVEL', 'OTHER'] as const
export type GoalCategory = (typeof GOAL_CATEGORIES)[number]

export type GoalLink = {
  kind: 'PORTFOLIO' | 'BUCKET'
  id: string
  name: string
  /** value counted toward the goal: the goal's slice of a portfolio, or the whole money of a bucket */
  valueThb: number
  /** GOAL-08: share of the portfolio that belongs to this goal (null for a bucket — it counts whole) */
  sharePct: number | null
  /** value of the whole portfolio behind the link */
  portfolioValueThb: number
  /** GOAL-08: names of the other goals that share the same portfolio */
  sharedWith: string[]
  portfolioType: PortfolioType | null
  icon: string | null
}

/** GOAL-07: the plan of a goal with every assumption filled in. */
export type GoalPlanView = { events: GoalEvent[]; contributionGrowthPct: number; inflationPct: number }

export function planOf(g: Pick<GoalRow, 'plan'>): GoalPlanView {
  return {
    events: g.plan.events ?? [],
    contributionGrowthPct: g.plan.contributionGrowthPct ?? 0,
    inflationPct: g.plan.inflationPct ?? DEFAULT_INFLATION_PCT,
  }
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
  /** the base amount; planned events add to / take from it over time */
  monthlyContribution: number
  /** GOAL-07: what goes in each month right now — base + the monthly events in force */
  monthlyNow: number
  plan: GoalPlanView
  /** GOAL-07: first month in which the plan runs out of money before the target date */
  shortfallDate: ISODate | null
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
  splits: Map<string, PortfolioSplit>,
  today: ISODate,
): GoalSummary {
  const links: GoalLink[] = []
  let current = ZERO
  // GOAL-08: an ordinary portfolio counts by the share this goal owns
  for (const p of valuation.portfolios) {
    const split = splits.get(p.id)
    const mine = split?.shares.find((s) => s.goalId === g.id)
    if (!split || !mine) continue
    current = current.plus(mine.valueThb)
    links.push({
      kind: 'PORTFOLIO',
      id: p.id,
      name: p.name,
      valueThb: mine.valueThb,
      sharePct: mine.sharePct,
      portfolioValueThb: p.valueThb,
      sharedWith: split.shares.filter((s) => s.goalId !== g.id).map((s) => s.goalName),
      portfolioType: p.type,
      icon: null,
    })
  }
  // a bucket's portfolio counts whole (once, even when two buckets keep their money in it)
  const counted = new Set<string>()
  for (const b of bucketRows) {
    if (b.linkedGoalId !== g.id) continue
    const pf = b.portfolioId ? valuation.portfolios.find((p) => p.id === b.portfolioId) : undefined
    const value = pf && !counted.has(pf.id) ? pf.valueThb : 0
    if (pf) counted.add(pf.id)
    current = current.plus(value)
    links.push({ kind: 'BUCKET', id: b.id, name: b.name, valueThb: value, sharePct: null, portfolioValueThb: pf?.valueThb ?? 0, sharedWith: [], portfolioType: pf?.type ?? null, icon: b.icon })
  }
  const plan = planOf(g)
  const p = planProgress({
    currentValue: current,
    targetAmount: D(g.targetAmount),
    targetDate: g.targetDate,
    today,
    monthlyContribution: D(g.monthlyContribution),
    annualReturnPct: D(g.expectedReturnPct),
    plan,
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
    monthlyNow: toNum(p.monthlyNow, 2),
    plan,
    shortfallDate: p.shortfallDate,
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
  const [bucketRows, splits] = await Promise.all([
    db
      .select()
      .from(buckets)
      .where(and(eq(buckets.userId, userId), isNull(buckets.archivedAt)))
      .orderBy(asc(buckets.createdAt)),
    getPortfolioSplits(userId, v),
  ])
  return rows.map((g) => summarize(g, v, bucketRows, splits, v.today ?? todayBkk()))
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

/**
 * GOAL-02/07: only the projection assumptions — expected return, monthly contribution and,
 * when given, the yearly step-up of the contribution and the inflation rate.
 */
export async function updateGoalAssumptions(
  userId: string,
  id: string,
  a: { expectedReturnPct: number; monthlyContribution: number; contributionGrowthPct?: number; inflationPct?: number },
): Promise<void> {
  const row = await ownGoal(userId, id)
  const plan: GoalPlan = { ...row.plan }
  if (a.contributionGrowthPct !== undefined) plan.contributionGrowthPct = a.contributionGrowthPct
  if (a.inflationPct !== undefined) plan.inflationPct = a.inflationPct
  await db
    .update(goals)
    .set({ expectedReturnPct: toDb(a.expectedReturnPct), monthlyContribution: toDb(a.monthlyContribution), plan })
    .where(and(eq(goals.userId, userId), eq(goals.id, id)))
}

export type GoalEventInput = {
  /** omit to add a new event */
  id?: string
  name: string
  kind: GoalEventKind
  date: ISODate
  lumpSum?: number
  monthly?: number
  monthlyFrom?: ISODate | null
  monthlyCount?: number | null
}

/** GOAL-07: adds an event to the goal's plan, or replaces the one with the same id. */
export async function saveGoalEvent(userId: string, goalId: string, input: GoalEventInput): Promise<GoalEvent> {
  const row = await ownGoal(userId, goalId)
  const name = input.name.trim()
  const lumpSum = input.lumpSum ?? 0
  const monthly = input.monthly ?? 0
  if (!name) throw invalid('กรุณาตั้งชื่อเหตุการณ์', { name: 'กรุณาตั้งชื่อเหตุการณ์' })
  if (!(GOAL_EVENT_KINDS as readonly string[]).includes(input.kind)) throw invalid('ประเภทเหตุการณ์ไม่ถูกต้อง')
  if (!isValidISODate(input.date)) throw invalid('วันที่ไม่ถูกต้อง', { date: 'วันที่ไม่ถูกต้อง' })
  if (lumpSum === 0 && monthly === 0) throw invalid('กรุณาใส่จำนวนเงินของเหตุการณ์', { amount: 'กรุณาใส่จำนวนเงิน' })
  const monthlyCount = monthly === 0 ? null : (input.monthlyCount ?? null)
  if (monthlyCount !== null && !(Number.isInteger(monthlyCount) && monthlyCount >= 1)) throw invalid('จำนวนงวดต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป', { monthlyCount: 'ต้องตั้งแต่ 1 งวดขึ้นไป' })
  const monthlyFrom = monthly === 0 ? null : (input.monthlyFrom ?? null)
  if (monthlyFrom !== null && !isValidISODate(monthlyFrom)) throw invalid('วันที่เริ่มรายเดือนไม่ถูกต้อง', { monthlyFrom: 'วันที่ไม่ถูกต้อง' })

  const events = row.plan.events ?? []
  const at = input.id ? events.findIndex((e) => e.id === input.id) : -1
  if (input.id && at < 0) throw notFound('ไม่พบเหตุการณ์นี้')
  if (at < 0 && events.length >= MAX_GOAL_EVENTS) throw invalid(`เป้าหมายหนึ่งมีเหตุการณ์ได้ไม่เกิน ${MAX_GOAL_EVENTS} รายการ`)
  const event: GoalEvent = { id: input.id ?? crypto.randomUUID(), name, kind: input.kind, date: input.date, lumpSum, monthly, monthlyFrom, monthlyCount }
  const next = at < 0 ? [...events, event] : events.map((e, i) => (i === at ? event : e))
  await db
    .update(goals)
    .set({ plan: { ...row.plan, events: next } })
    .where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
  return event
}

export async function deleteGoalEvent(userId: string, goalId: string, eventId: string): Promise<void> {
  const row = await ownGoal(userId, goalId)
  const events = row.plan.events ?? []
  if (!events.some((e) => e.id === eventId)) throw notFound('ไม่พบเหตุการณ์นี้')
  await db
    .update(goals)
    .set({ plan: { ...row.plan, events: events.filter((e) => e.id !== eventId) } })
    .where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
}

/** Deletes the goal; its buckets are unlinked and its shares of portfolios go back to "no goal yet". */
export async function deleteGoal(userId: string, id: string): Promise<void> {
  await ownGoal(userId, id)
  await db.delete(goals).where(and(eq(goals.userId, userId), eq(goals.id, id)))
  // its event reminders would point at a page that no longer exists
  await resolveActions(userId, `goal-event:${id}:`, [], { includeAccepted: true })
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
  /** whole value of the portfolio / bucket */
  valueThb: number
  /** bucket only: the goal it is linked to right now (null = free) */
  goalId: string | null
  goalName: string | null
  /** GOAL-08, portfolio only: the goals that already own a share, and what is still free */
  shares: PortfolioGoalShare[]
  freePct: number
}

/** Everything that could be linked to a goal, with where it is linked today. */
export async function listLinkCandidates(userId: string, valuation?: Valuation): Promise<LinkCandidate[]> {
  const v = valuation ?? (await getValuation(userId))
  const [goalRows, bucketRows, splits] = await Promise.all([
    db.select({ id: goals.id, name: goals.name }).from(goals).where(eq(goals.userId, userId)),
    db
      .select()
      .from(buckets)
      .where(and(eq(buckets.userId, userId), isNull(buckets.archivedAt)))
      .orderBy(asc(buckets.createdAt)),
    getPortfolioSplits(userId, v),
  ])
  const goalName = new Map(goalRows.map((g) => [g.id, g.name]))
  const out: LinkCandidate[] = []
  for (const p of v.portfolios) {
    const split = splits.get(p.id)
    // a sinking-fund portfolio is linked through its bucket
    if (!split || split.bucketBacked) continue
    out.push({ kind: 'PORTFOLIO', id: p.id, name: p.name, valueThb: p.valueThb, goalId: null, goalName: null, shares: split.shares, freePct: split.unassignedPct })
  }
  for (const b of bucketRows) {
    const pf = b.portfolioId ? v.portfolios.find((p) => p.id === b.portfolioId) : undefined
    out.push({ kind: 'BUCKET', id: b.id, name: b.name, valueThb: pf?.valueThb ?? 0, goalId: b.linkedGoalId, goalName: b.linkedGoalId ? (goalName.get(b.linkedGoalId) ?? null) : null, shares: [], freePct: 0 })
  }
  return out
}
