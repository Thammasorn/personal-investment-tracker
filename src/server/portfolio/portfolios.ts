/**
 * Portfolio CRUD + the read models behind /portfolios and /portfolios/[id] (PORT-01, PORT-04, PORT-05).
 * Numbers come from `@/server/core/valuation`; nothing here re-derives money totals.
 */
import { and, asc, count, desc, eq, isNotNull, max } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { goalAllocations, goals, portfolios, transactions } from '@/db/schema'
import { addDays, type ISODate } from '@/domain/dates'
import { CURRENCIES, PORTFOLIO_TYPES, type Currency, type PortfolioStatus, type PortfolioType } from '@/domain/enums'
import { toNum } from '@/domain/money'
import { formatPct } from '@/lib/format'
import { getNativeSeries, getSnapshotSeries, rebuildSnapshots } from '@/server/core/snapshots'
import { getPortfolioStatuses, type PortfolioStatusInfo } from '@/server/core/status'
import { getValuation, type PortfolioView, type Valuation } from '@/server/core/valuation'
import { AppError, invalid, notFound } from '@/server/errors'
import { getPortfolioSplits, type PortfolioGoalShare } from '@/server/goals'
import { PASTEL_NAMES } from '@/theme/tokens'

export type PortfolioRow = typeof portfolios.$inferSelect

/** D-09: cash is tracked by default only where the real cash balance matters. */
export function defaultTrackCash(type: PortfolioType): boolean {
  return type === 'SINKING_FUND' || type === 'CASH'
}
export function defaultCurrency(type: PortfolioType): Currency {
  return type === 'US_STOCK' ? 'USD' : 'THB'
}

const blankToNull = (v: string | null | undefined) => {
  const s = v?.trim()
  return s ? s : null
}

export const portfolioInput = z.object({
  type: z.enum(PORTFOLIO_TYPES),
  name: z.string().trim().min(1, 'กรุณาตั้งชื่อพอร์ต').max(80),
  institution: z.string().max(80).nullish(),
  /** SET-02: only the last 4 digits — a full account number is rejected, never stored */
  accountLast4: z
    .string()
    .trim()
    .regex(/^\d{0,4}$/, 'ใส่ได้เฉพาะตัวเลข 4 ตัวท้ายของเลขบัญชี')
    .nullish(),
  currency: z.enum(CURRENCIES).optional(),
  trackCash: z.boolean().optional(),
  /** only when creating: the whole new portfolio goes to this goal (GOAL-08 — later changes go through the split) */
  goalId: z.string().uuid().nullish(),
  benchmarkSymbol: z.string().max(30).nullish(),
  color: z.enum(PASTEL_NAMES).nullish(),
})
export type PortfolioInput = z.input<typeof portfolioInput>

async function assertGoal(userId: string, goalId: string | null | undefined) {
  if (!goalId) return
  const [g] = await db.select({ id: goals.id }).from(goals).where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
  if (!g) throw invalid('ไม่พบเป้าหมายที่เลือก', { goalId: 'ไม่พบเป้าหมายนี้' })
}

export async function getPortfolioRow(userId: string, id: string): Promise<PortfolioRow> {
  const [row] = await db.select().from(portfolios).where(and(eq(portfolios.userId, userId), eq(portfolios.id, id)))
  if (!row) throw notFound('ไม่พบพอร์ตนี้')
  return row
}

export async function createPortfolio(userId: string, raw: PortfolioInput): Promise<PortfolioRow> {
  const input = portfolioInput.parse(raw)
  await assertGoal(userId, input.goalId)
  return db.transaction(async (tx) => {
    const [pos] = await tx.select({ m: max(portfolios.position) }).from(portfolios).where(eq(portfolios.userId, userId))
    const [row] = await tx
      .insert(portfolios)
      .values({
        userId,
        type: input.type,
        name: input.name,
        institution: blankToNull(input.institution),
        accountLast4: blankToNull(input.accountLast4),
        currency: input.currency ?? defaultCurrency(input.type),
        trackCash: input.trackCash ?? defaultTrackCash(input.type),
        benchmarkSymbol: blankToNull(input.benchmarkSymbol),
        color: input.color ?? null,
        position: (pos?.m ?? -1) + 1,
      })
      .returning()
    if (input.goalId) await tx.insert(goalAllocations).values({ userId, portfolioId: row!.id, goalId: input.goalId, sharePct: '100' })
    return row!
  })
}

/**
 * Edits a portfolio. The currency is frozen once the portfolio has transactions (every
 * transaction is stored in the portfolio currency). Changing `trackCash` changes how flows
 * are counted (D-09), so the snapshot history is rebuilt. Goals are not touched here — which goal
 * owns which share is changed through `setPortfolioSplit` (GOAL-08).
 */
export async function updatePortfolio(userId: string, id: string, raw: PortfolioInput): Promise<PortfolioRow> {
  const input = portfolioInput.parse(raw)
  const existing = await getPortfolioRow(userId, id)
  const currency = input.currency ?? existing.currency
  if (currency !== existing.currency) {
    const [n] = await db.select({ n: count() }).from(transactions).where(eq(transactions.portfolioId, id))
    if ((n?.n ?? 0) > 0) {
      throw invalid('เปลี่ยนสกุลเงินไม่ได้เพราะพอร์ตนี้มีรายการแล้ว', { currency: 'พอร์ตมีรายการแล้ว' })
    }
  }
  const trackCash = input.trackCash ?? existing.trackCash
  const [row] = await db
    .update(portfolios)
    .set({
      type: input.type,
      name: input.name,
      institution: blankToNull(input.institution),
      accountLast4: blankToNull(input.accountLast4),
      currency,
      trackCash,
      benchmarkSymbol: blankToNull(input.benchmarkSymbol),
      color: input.color ?? null,
    })
    .where(and(eq(portfolios.userId, userId), eq(portfolios.id, id)))
    .returning()
  if (trackCash !== existing.trackCash) await rebuildSnapshots(userId, { portfolioIds: [id] })
  return row!
}

/** Archived portfolios keep their history but drop out of valuation, rules and the dashboard. */
export async function setPortfolioArchived(userId: string, id: string, archived: boolean): Promise<void> {
  await getPortfolioRow(userId, id)
  await db
    .update(portfolios)
    .set({ archivedAt: archived ? new Date() : null })
    .where(and(eq(portfolios.userId, userId), eq(portfolios.id, id)))
  if (!archived) await rebuildSnapshots(userId, { portfolioIds: [id] })
}

/** Permanent delete — only for a portfolio without transactions (archive the rest). */
export async function deletePortfolio(userId: string, id: string): Promise<void> {
  await getPortfolioRow(userId, id)
  const [n] = await db.select({ n: count() }).from(transactions).where(eq(transactions.portfolioId, id))
  if ((n?.n ?? 0) > 0) {
    throw new AppError('CONFLICT', 'พอร์ตนี้มีรายการอยู่ ลบถาวรไม่ได้ — เก็บเข้าคลัง (archive) แทน หรือลบรายการทั้งหมดก่อน')
  }
  await db.delete(portfolios).where(and(eq(portfolios.userId, userId), eq(portfolios.id, id)))
}

/* ───────────────────────────── read models ───────────────────────────── */

export type PortfolioOption = {
  id: string
  name: string
  type: PortfolioType
  currency: Currency
  trackCash: boolean
  institution: string | null
}

/** Active portfolios for selects (forms, filters, import). */
export async function listPortfolioOptions(userId: string, opts: { includeArchived?: boolean } = {}): Promise<PortfolioOption[]> {
  const rows = await db
    .select()
    .from(portfolios)
    .where(eq(portfolios.userId, userId))
    .orderBy(asc(portfolios.position), asc(portfolios.createdAt))
  return rows
    .filter((r) => opts.includeArchived || !r.archivedAt)
    .map((r) => ({ id: r.id, name: r.name, type: r.type, currency: r.currency, trackCash: r.trackCash, institution: r.institution }))
}

export type GoalOption = { id: string; name: string; icon: string | null }

export async function listGoalOptions(userId: string): Promise<GoalOption[]> {
  const rows = await db
    .select({ id: goals.id, name: goals.name, icon: goals.icon, archivedAt: goals.archivedAt })
    .from(goals)
    .where(eq(goals.userId, userId))
    .orderBy(asc(goals.priority), asc(goals.createdAt))
  return rows.filter((g) => !g.archivedAt).map(({ id, name, icon }) => ({ id, name, icon }))
}

/** "🎯 เกษียณ" for a whole portfolio, "เกษียณ 70% · แต่งงาน 30%" for a shared one; null without a goal. */
export function goalSharesLabel(shares: PortfolioGoalShare[]): string | null {
  if (shares.length === 0) return null
  const [only] = shares
  if (shares.length === 1 && only!.sharePct >= 100) return `${only!.goalIcon ? `${only!.goalIcon} ` : ''}${only!.goalName}`
  return shares.map((s) => `${s.goalName} ${formatPct(s.sharePct, { dp: Number.isInteger(s.sharePct) ? 0 : 1 })}`).join(' · ')
}

export type PortfolioCard = {
  view: PortfolioView
  status: PortfolioStatus
  statusInfo: PortfolioStatusInfo | null
  accountLast4: string | null
  /** GOAL-08: the goals this portfolio holds money for, as one line */
  goalName: string | null
  /** last ~90 days of value (portfolio currency), oldest first — for the sparkline */
  spark: number[]
}

export type ArchivedPortfolio = { id: string; name: string; type: PortfolioType; institution: string | null; archivedAt: string }

export type PortfolioListData = {
  valuation: Valuation
  cards: PortfolioCard[]
  archived: ArchivedPortfolio[]
  goals: GoalOption[]
  /** editable fields per portfolio (the valuation view does not carry all of them) */
  rows: Record<string, { accountLast4: string | null; benchmarkSymbol: string | null; color: string | null; hasTransactions: boolean }>
}

const SPARK_DAYS = 90
const SPARK_POINTS = 45

function downsample(values: number[], n: number): number[] {
  if (values.length <= n) return values
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push(values[Math.round((i * (values.length - 1)) / (n - 1))]!)
  return out
}

export async function getPortfolioListData(userId: string): Promise<PortfolioListData> {
  const valuation = await getValuation(userId)
  const ids = valuation.portfolios.map((p) => p.id)
  const sparkFrom = addDays(valuation.today, -SPARK_DAYS)
  const yesterday = addDays(valuation.today, -1)
  const [statuses, series, rows, goalRows, splits, nativeSeries] = await Promise.all([
    getPortfolioStatuses(userId, valuation),
    getSnapshotSeries(ids, sparkFrom),
    db.select().from(portfolios).where(eq(portfolios.userId, userId)).orderBy(desc(portfolios.archivedAt)),
    listGoalOptions(userId),
    getPortfolioSplits(userId, valuation),
    Promise.all(
      valuation.portfolios
        .filter((p) => p.native)
        .map(async (p) => [p.id, (await getNativeSeries(userId, p.id, yesterday)).filter((s) => s.date >= sparkFrom)] as const),
    ).then((pairs) => new Map(pairs)),
  ])
  const byId = new Map(rows.map((r) => [r.id, r]))

  const cards: PortfolioCard[] = valuation.portfolios.map((view) => {
    const info = statuses.get(view.id) ?? null
    // USD portfolios chart in USD (the native series' `valueThb` is in the portfolio currency)
    const history = view.native ? (nativeSeries.get(view.id) ?? []) : (series.get(view.id) ?? [])
    const stored = history.filter((s) => s.date < valuation.today).map((s) => toNum(s.valueThb, 2))
    const spark = view.hasTransactions ? downsample([...stored, view.native?.value ?? view.valueThb], SPARK_POINTS) : []
    return {
      view,
      status: info?.status ?? 'GREEN',
      statusInfo: info,
      accountLast4: byId.get(view.id)?.accountLast4 ?? null,
      goalName: goalSharesLabel(splits.get(view.id)?.shares ?? []),
      spark,
    }
  })

  return {
    valuation,
    cards,
    archived: rows
      .filter((r) => r.archivedAt)
      .map((r) => ({ id: r.id, name: r.name, type: r.type, institution: r.institution, archivedAt: r.archivedAt!.toISOString() })),
    goals: goalRows,
    rows: Object.fromEntries(
      valuation.portfolios.map((p) => [
        p.id,
        {
          accountLast4: byId.get(p.id)?.accountLast4 ?? null,
          benchmarkSymbol: p.benchmarkSymbol,
          color: p.color,
          hasTransactions: p.hasTransactions,
        },
      ]),
    ),
  }
}

export type ValuePoint = { date: ISODate; value: number; cost: number }

export type PortfolioDetailData = {
  valuation: Valuation
  view: PortfolioView
  status: PortfolioStatus
  statusInfo: PortfolioStatusInfo | null
  accountLast4: string | null
  /** GOAL-08: the goals this portfolio holds money for, as one line (null = none) */
  goalLabel: string | null
  /** money of a sinking-fund bucket: its goal is set on the bucket, the portfolio cannot be split */
  bucketBacked: boolean
  goals: GoalOption[]
  /** full daily history with today's live value as the last point — in `seriesCurrency` */
  series: ValuePoint[]
  /** THB, or the portfolio currency when it has a native view (USD portfolios chart in USD) */
  seriesCurrency: Currency
}

/** null when the portfolio does not exist, belongs to someone else or is archived. */
export async function getPortfolioDetailData(userId: string, id: string): Promise<PortfolioDetailData | null> {
  const valuation = await getValuation(userId)
  const view = valuation.portfolios.find((p) => p.id === id)
  if (!view) return null
  const native = view.native
  const [statuses, series, row, goalRows, splits] = await Promise.all([
    getPortfolioStatuses(userId, valuation),
    native ? getNativeSeries(userId, id, addDays(valuation.today, -1)) : getSnapshotSeries([id]).then((m) => m.get(id) ?? []),
    getPortfolioRow(userId, id),
    listGoalOptions(userId),
    getPortfolioSplits(userId, valuation),
  ])
  const points: ValuePoint[] = series
    .filter((s) => s.date < valuation.today)
    .map((s) => ({ date: s.date, value: toNum(s.valueThb, 2), cost: toNum(s.costThb, 2) }))
  if (view.hasTransactions) {
    points.push({ date: valuation.today, value: native?.value ?? view.valueThb, cost: native?.cost ?? view.costThb })
  }
  const info = statuses.get(id) ?? null
  return {
    valuation,
    view,
    status: info?.status ?? 'GREEN',
    statusInfo: info,
    accountLast4: row.accountLast4,
    goalLabel: goalSharesLabel(splits.get(id)?.shares ?? []),
    bucketBacked: splits.get(id)?.bucketBacked ?? false,
    goals: goalRows,
    series: points,
    seriesCurrency: native?.currency ?? 'THB',
  }
}

/** Whether the user has archived portfolios (cheap check for the list page). */
export async function countArchived(userId: string): Promise<number> {
  const [n] = await db
    .select({ n: count() })
    .from(portfolios)
    .where(and(eq(portfolios.userId, userId), isNotNull(portfolios.archivedAt)))
  return n?.n ?? 0
}
