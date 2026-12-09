/**
 * Shared portfolios (GOAL-08): which goal owns which share of which portfolio.
 *
 * A goal owns a share (%) of a portfolio, so every slice moves with the market and with each
 * deposit / withdrawal (pro-rata) — nothing is tagged on a transaction. The owner changes the
 * split whenever a sum belonged to one goal only. A portfolio that backs a sinking-fund bucket is
 * never split: it serves the bucket's goal whole through `buckets.linkedGoalId`.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db, type DbOrTx } from '@/db'
import { buckets, goalAllocations, goals, portfolios } from '@/db/schema'
import { freeShare, normalizeShare, sameSplit, sliceValues, validateSplit, SHARE_DP, type SplitIssue } from '@/domain/goal-split'
import { D, HUNDRED, toNum } from '@/domain/money'
import { formatPct } from '@/lib/format'
import { addJournalEntry } from '@/server/core/journal'
import { getValuation, type Valuation } from '@/server/core/valuation'
import { invalid, notFound } from '@/server/errors'

export type PortfolioGoalShare = {
  goalId: string
  goalName: string
  goalIcon: string | null
  sharePct: number
  /** the goal's slice of the portfolio today (THB) */
  valueThb: number
}

export type PortfolioSplit = {
  portfolioId: string
  portfolioName: string
  valueThb: number
  /** money of a sinking-fund bucket — serves the bucket's goal whole and cannot be split */
  bucketBacked: boolean
  shares: PortfolioGoalShare[]
  unassignedPct: number
  unassignedThb: number
}

export type SplitInput = { goalId: string; sharePct: number | string }

type AllocationWithGoal = { portfolioId: string; goalId: string; sharePct: string; goalName: string; goalIcon: string | null }

async function loadAllocations(userId: string, portfolioId?: string, tx: DbOrTx = db): Promise<AllocationWithGoal[]> {
  return tx
    .select({
      portfolioId: goalAllocations.portfolioId,
      goalId: goalAllocations.goalId,
      sharePct: goalAllocations.sharePct,
      goalName: goals.name,
      goalIcon: goals.icon,
    })
    .from(goalAllocations)
    .innerJoin(goals, eq(goals.id, goalAllocations.goalId))
    .where(and(eq(goalAllocations.userId, userId), portfolioId ? eq(goalAllocations.portfolioId, portfolioId) : undefined))
    .orderBy(asc(goals.priority), asc(goals.targetDate), asc(goals.createdAt))
}

export type GoalChoice = { id: string; name: string; icon: string | null }

/** Active goals for the split editor, most important first. */
export async function listGoalChoices(userId: string): Promise<GoalChoice[]> {
  return db
    .select({ id: goals.id, name: goals.name, icon: goals.icon })
    .from(goals)
    .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)))
    .orderBy(asc(goals.priority), asc(goals.targetDate), asc(goals.createdAt))
}

/** Portfolios that hold the money of an active sinking-fund bucket. */
export async function bucketPortfolioIds(userId: string, tx: DbOrTx = db): Promise<Set<string>> {
  const rows = await tx
    .select({ portfolioId: buckets.portfolioId })
    .from(buckets)
    .where(and(eq(buckets.userId, userId), isNull(buckets.archivedAt)))
  return new Set(rows.map((r) => r.portfolioId).filter((x): x is string => !!x))
}

/** GOAL-08: every valued portfolio with the goals that share it, their slices and what has no goal yet. */
export async function getPortfolioSplits(userId: string, valuation?: Valuation): Promise<Map<string, PortfolioSplit>> {
  const v = valuation ?? (await getValuation(userId))
  const [rows, bucketBacked] = await Promise.all([loadAllocations(userId), bucketPortfolioIds(userId)])
  const byPortfolio = new Map<string, AllocationWithGoal[]>()
  for (const r of rows) byPortfolio.set(r.portfolioId, [...(byPortfolio.get(r.portfolioId) ?? []), r])
  const out = new Map<string, PortfolioSplit>()
  for (const p of v.portfolios) {
    const isBucket = bucketBacked.has(p.id)
    const mine = isBucket ? [] : (byPortfolio.get(p.id) ?? [])
    const sliced = sliceValues(p.valueThb, mine)
    out.set(p.id, {
      portfolioId: p.id,
      portfolioName: p.name,
      valueThb: p.valueThb,
      bucketBacked: isBucket,
      shares: mine.map((r, i) => ({
        goalId: r.goalId,
        goalName: r.goalName,
        goalIcon: r.goalIcon,
        sharePct: toNum(r.sharePct, SHARE_DP),
        valueThb: toNum(sliced.slices[i]!.value, 2),
      })),
      unassignedPct: isBucket ? 0 : toNum(sliced.unassignedPct, SHARE_DP),
      unassignedThb: isBucket ? 0 : toNum(sliced.unassigned, 2),
    })
  }
  return out
}

export async function getPortfolioSplit(userId: string, portfolioId: string, valuation?: Valuation): Promise<PortfolioSplit | null> {
  return (await getPortfolioSplits(userId, valuation)).get(portfolioId) ?? null
}

const ISSUE_TH: Record<SplitIssue, string> = {
  NOT_POSITIVE: 'สัดส่วนของแต่ละเป้าหมายต้องมากกว่า 0',
  DUPLICATE_GOAL: 'มีเป้าหมายเดียวกันซ้ำสองแถว',
  OVER_100: 'สัดส่วนรวมกันเกิน 100% ของพอร์ต',
}

function shareText(pct: string | number): string {
  const n = toNum(pct, 2)
  return formatPct(n, { dp: Number.isInteger(n) ? 0 : 2 })
}

function splitText(rows: { goalName: string; sharePct: string | number }[]): string {
  return rows.length ? rows.map((r) => `${r.goalName} ${shareText(r.sharePct)}`).join(' · ') : 'ยังไม่มีเป้าหมาย'
}

/**
 * GOAL-08: replaces the split of a portfolio. `shares` is the complete list — a goal left out
 * loses its share, an empty list frees the whole portfolio. Writes a journal note when the split
 * really changed (there is no other history of it).
 */
export async function setPortfolioSplit(userId: string, portfolioId: string, shares: SplitInput[]): Promise<{ changed: boolean }> {
  const next = shares.map((s) => ({ goalId: s.goalId, sharePct: normalizeShare(s.sharePct) }))
  const issues = validateSplit(next)
  if (issues.length) throw invalid(ISSUE_TH[issues[0]!])

  const result = await db.transaction(async (tx) => {
    const [pf] = await tx
      .select({ id: portfolios.id, name: portfolios.name })
      .from(portfolios)
      .where(and(eq(portfolios.userId, userId), eq(portfolios.id, portfolioId)))
      .for('update')
    if (!pf) throw notFound('ไม่พบพอร์ตนี้')
    if ((await bucketPortfolioIds(userId, tx)).has(portfolioId)) {
      throw invalid('พอร์ตนี้เป็นบัญชีของเงินพักก้อน — เปลี่ยนเป้าหมายได้ที่หน้าเงินพักก้อนนั้น')
    }
    const goalRows = next.length
      ? await tx
          .select({ id: goals.id, name: goals.name })
          .from(goals)
          .where(
            and(
              eq(goals.userId, userId),
              inArray(
                goals.id,
                next.map((s) => s.goalId),
              ),
            ),
          )
      : []
    if (goalRows.length !== next.length) throw notFound('ไม่พบเป้าหมายนี้')
    const before = await loadAllocations(userId, portfolioId, tx)
    if (sameSplit(before, next)) return null
    await tx.delete(goalAllocations).where(eq(goalAllocations.portfolioId, portfolioId))
    if (next.length) {
      await tx.insert(goalAllocations).values(next.map((s) => ({ userId, portfolioId, goalId: s.goalId, sharePct: s.sharePct.toFixed(SHARE_DP) })))
    }
    const name = new Map(goalRows.map((g) => [g.id, g.name]))
    return { portfolioName: pf.name, before, after: next.map((s) => ({ goalName: name.get(s.goalId)!, sharePct: s.sharePct.toFixed() })) }
  })
  if (!result) return { changed: false }
  await addJournalEntry(userId, {
    kind: 'GOAL_SPLIT',
    note: `แบ่งเงินในพอร์ต "${result.portfolioName}" ใหม่: ${splitText(result.after)} (เดิม: ${splitText(result.before)})`,
    ref: { portfolioId },
  })
  return { changed: true }
}

/**
 * GOAL-02/08: gives the goal everything in the portfolio that no goal owns yet (the whole
 * portfolio when it is free). Other goals keep their shares — when nothing is left the split has
 * to be changed in the split editor instead.
 */
export async function linkPortfolioToGoal(userId: string, portfolioId: string, goalId: string): Promise<void> {
  const current = await loadAllocations(userId, portfolioId)
  const free = freeShare(current)
  if (free.lte(0)) throw invalid('พอร์ตนี้แบ่งให้เป้าหมายอื่นครบ 100% แล้ว — กด "แบ่งเงิน" เพื่อปรับสัดส่วนก่อน')
  const mine = current.find((r) => r.goalId === goalId)
  await setPortfolioSplit(userId, portfolioId, [
    ...current.filter((r) => r.goalId !== goalId).map((r) => ({ goalId: r.goalId, sharePct: r.sharePct })),
    { goalId, sharePct: D(mine?.sharePct ?? 0).plus(free).toFixed() },
  ])
}

/** GOAL-02/08: takes this goal's share out of the portfolio; the other goals keep theirs. */
export async function unlinkPortfolioFromGoal(userId: string, portfolioId: string, goalId: string): Promise<void> {
  const current = await loadAllocations(userId, portfolioId)
  await setPortfolioSplit(
    userId,
    portfolioId,
    current.filter((r) => r.goalId !== goalId).map((r) => ({ goalId: r.goalId, sharePct: r.sharePct })),
  )
}

export type UnassignedMoney = {
  totalThb: number
  portfolios: { id: string; name: string; freePct: number; freeThb: number }[]
}

/** GOAL-08: money in ordinary portfolios that no goal owns yet (bucket money already has a purpose). */
export async function getUnassignedMoney(userId: string, valuation?: Valuation, splits?: Map<string, PortfolioSplit>): Promise<UnassignedMoney> {
  const all = splits ?? (await getPortfolioSplits(userId, valuation))
  const list = [...all.values()]
    .filter((s) => !s.bucketBacked && s.unassignedThb > 0)
    .map((s) => ({ id: s.portfolioId, name: s.portfolioName, freePct: s.unassignedPct, freeThb: s.unassignedThb }))
  return { totalThb: toNum(list.reduce((a, s) => a.plus(s.freeThb), D(0)), 2), portfolios: list }
}

/**
 * A bucket was archived but its portfolio stays (money left in it): the portfolio becomes an
 * ordinary one, so the bucket's goal keeps it as a whole-portfolio share.
 */
export async function handOverBucketPortfolio(userId: string, portfolioId: string, goalId: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(goalAllocations).where(and(eq(goalAllocations.userId, userId), eq(goalAllocations.portfolioId, portfolioId)))
    if (goalId) await tx.insert(goalAllocations).values({ userId, portfolioId, goalId, sharePct: HUNDRED.toFixed(SHARE_DP) })
  })
}

/** A bucket took the portfolio back (restore): the bucket's goal link is the only one again. */
export async function clearPortfolioSplit(userId: string, portfolioId: string): Promise<void> {
  await db.delete(goalAllocations).where(and(eq(goalAllocations.userId, userId), eq(goalAllocations.portfolioId, portfolioId)))
}
