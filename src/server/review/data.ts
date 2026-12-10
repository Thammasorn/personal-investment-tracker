/**
 * Read models of the weekly / monthly review wizards (REV-01, REV-02). Each module summary is
 * loaded defensively: a module that is missing or failing leaves its step empty instead of
 * breaking the review.
 */
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { aiReports } from '@/db/schema'
import { addDays, monthKey, todayBkk, type ISODate } from '@/domain/dates'
import type { AiReportType, PortfolioType } from '@/domain/enums'
import type { HygieneFlagType, LText } from '@/domain/health'
import { toNum } from '@/domain/money'
import { aggregateSeries, changeSince } from '@/domain/snapshots'
import { countOpenActions, listActions } from '@/server/core/inbox'
import { getSnapshotSeries } from '@/server/core/snapshots'
import { getValuation, type Valuation } from '@/server/core/valuation'
import type { AiView } from '@/server/ai'
import { toActionView, type ActionView } from '@/server/dashboard/inbox'
import { periodFor, periodFromKey, timingOf, type ReviewPeriod, type ReviewTiming, type WizardKind } from './periods'
import { getSession, type SessionView } from './sessions'

async function safe<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn()
  } catch (err) {
    console.warn(`[review] ${label} unavailable:`, err instanceof Error ? err.message : err)
    return null
  }
}

export function resolvePeriod(kind: WizardKind, key: string | null | undefined, today: ISODate = todayBkk()): ReviewPeriod {
  const fromKey = key ? periodFromKey(kind, key) : null
  // never review a future period
  return fromKey && fromKey.start <= today ? fromKey : periodFor(kind, today)
}

export type PeriodResult = {
  from: ISODate | null
  to: ISODate | null
  valueThb: number
  pnlThb: number
  pct: number
  portfolios: { id: string; name: string; type: PortfolioType; valueThb: number; pnlThb: number; pct: number }[]
}

/** P&L (net of flows) and TWR % over the period up to `to` (or today), total and per portfolio. */
export async function periodResult(valuation: Valuation, period: ReviewPeriod): Promise<PeriodResult> {
  const ids = valuation.portfolios.map((p) => p.id)
  const base = addDays(period.start, -1)
  const end = period.end < valuation.today ? period.end : valuation.today
  const map = await getSnapshotSeries(ids, addDays(base, -7))
  const clip = (s: ReturnType<typeof aggregateSeries>) => s.filter((p) => p.date <= end)
  const totalSeries = clip(aggregateSeries([...map.values()]))
  const total = changeSince(totalSeries, base)
  const last = totalSeries[totalSeries.length - 1]
  return {
    from: total.since,
    to: last?.date ?? null,
    valueThb: last ? toNum(last.valueThb, 2) : 0,
    pnlThb: toNum(total.pnlThb, 2),
    pct: toNum(total.pct, 4),
    portfolios: valuation.portfolios.map((p) => {
      const s = clip(map.get(p.id) ?? [])
      const c = changeSince(s, base)
      const l = s[s.length - 1]
      return {
        id: p.id,
        name: p.name,
        type: p.type,
        valueThb: l ? toNum(l.valueThb, 2) : 0,
        pnlThb: toNum(c.pnlThb, 2),
        pct: toNum(c.pct, 4),
      }
    }),
  }
}

export type AiSummaryView = {
  id: string
  type: AiReportType
  periodEnd: ISODate | null
  receivedAt: string
  summary: string[]
  notePageId: string | null
}

const WEEKLY_AI_TYPES: AiReportType[] = ['WEEKLY_PORTFOLIO_REVIEW', 'AD_HOC']
const MONTHLY_AI_TYPES: AiReportType[] = ['MONTHLY_STRATEGY_REVIEW', 'WEEKLY_PORTFOLIO_REVIEW']

/** Latest AI report of the given types received within the last `days` days (AI-03). */
export async function latestAiReport(userId: string, types: AiReportType[], sinceDays = 14): Promise<AiSummaryView | null> {
  const since = new Date(Date.now() - sinceDays * 86_400_000)
  const rows = await db
    .select()
    .from(aiReports)
    .where(and(eq(aiReports.userId, userId), inArray(aiReports.type, types)))
    .orderBy(desc(aiReports.receivedAt))
    .limit(1)
  const r = rows[0]
  if (!r || r.receivedAt < since) return null
  return {
    id: r.id,
    type: r.type,
    periodEnd: r.periodEnd,
    receivedAt: r.receivedAt.toISOString(),
    summary: Array.isArray(r.summary) ? r.summary.filter((s): s is string => typeof s === 'string') : [],
    notePageId: r.notePageId,
  }
}

type Base = {
  period: ReviewPeriod
  timing: ReviewTiming
  session: SessionView | null
  today: ISODate
  priceAsOf: ISODate | null
}

async function base(userId: string, kind: WizardKind, periodKey?: string | null): Promise<Base & { valuation: Valuation }> {
  const valuation = await getValuation(userId)
  const period = resolvePeriod(kind, periodKey, valuation.today)
  const session = await getSession(userId, kind, period.periodKey)
  return {
    period,
    session,
    timing: timingOf(period, !!session?.completedAt, valuation.today),
    today: valuation.today,
    priceAsOf: valuation.dataAsOf,
    valuation,
  }
}

/* ───────────────────────────── weekly (REV-01) ───────────────────────────── */

export type WeeklyReviewData = Base & {
  result: PeriodResult | null
  /** open + snoozed action items to clear inline (severity first, then due date) */
  inbox: ActionView[]
  /** open items that need a decision — the same number as the inbox badge (INFO excluded) */
  openCount: number
  ai: AiSummaryView | null
}

export async function getWeeklyReviewData(userId: string, periodKey?: string | null): Promise<WeeklyReviewData> {
  const { valuation, ...b } = await base(userId, 'WEEKLY', periodKey)
  const [result, items, counts, ai] = await Promise.all([
    safe('week result', () => periodResult(valuation, b.period)),
    listActions(userId, { status: ['OPEN', 'SNOOZED'], limit: 200 }),
    countOpenActions(userId),
    safe('ai report', () => latestAiReport(userId, WEEKLY_AI_TYPES)),
  ])
  return { ...b, result, inbox: items.map((a) => toActionView(a)), openCount: counts.total, ai }
}

/* ───────────────────────────── monthly (REV-02) ───────────────────────────── */

export type GoalStepItem = {
  id: string
  name: string
  icon: string | null
  targetAmount: number
  targetDate: ISODate
  currentValueThb: number
  progressPct: number
  projectedPct: number
  verdict: string
  extraMonthlyNeeded: number
}

export type DriftStepItem = {
  portfolioId: string
  portfolioName: string
  hasTargets: boolean
  bandPct: number
  outOfBand: boolean
  maxAbsDriftPct: number
  worst: { label: string; driftPct: number } | null
  needsTrades: boolean
  totalSellThb: number
  totalBuyThb: number
}

export type HygieneStepItem = {
  portfolioId: string
  portfolioName: string
  instrumentId: string
  symbol: string
  name: string
  weightPct: number
  /** which checks flagged it (facts — the rule does not pick keep / merge / cut) */
  flagTypes: HygieneFlagType[]
  /** Claude's latest call on it (WATCH-03 — merge / cut / keep is the AI's and the user's) */
  ai: AiView | null
  reasons: LText[]
  hasThesis: boolean
}

export type TaxStep = {
  taxYear: number
  hasConfig: boolean
  boughtTotal: number
  totalRoom: number
  totalSaving: number
  savedSoFar: number
  missingToGoal: number
  rooms: { fundType: string; label: string; bought: number; room: number; planTarget: number }[]
}

export type BucketStepItem = {
  id: string
  name: string
  icon: string | null
  targetAmount: number
  balance: number
  progressPct: number
  dueDate: ISODate
  monthsLeft: number
  onTrack: boolean
  projectedShortfall: number
  contributionOverdue: boolean
  monthlyContribution: number
  glide: 'NONE' | 'NORMAL' | 'CRITICAL'
}

export type MonthlyReviewData = Base & {
  result: PeriodResult | null
  /** 'YYYY-MM' the result covers (last month when reviewing in the first week) */
  resultMonth: string
  goals: GoalStepItem[] | null
  drift: DriftStepItem[] | null
  hygiene: HygieneStepItem[] | null
  /** portfolios with too many holdings (TOO_MANY) — portfolio-level hygiene note */
  tooMany: { portfolioName: string; holdingCount: number; maxHoldings: number | null }[]
  tax: TaxStep | null
  buckets: BucketStepItem[] | null
  /** portfolios with an IPS link ("ปรับ IPS?") */
  portfolios: { id: string; name: string; type: PortfolioType }[]
  ai: AiSummaryView | null
}

export async function getMonthlyReviewData(userId: string, periodKey?: string | null): Promise<MonthlyReviewData> {
  const { valuation, ...b } = await base(userId, 'MONTHLY', periodKey)
  // the review covers the month that just ended when it is done early in the month
  const lastMonth = periodFor('MONTHLY', addDays(b.period.start, -1))
  const resultPeriod =
    b.period.periodKey === monthKey(b.today) && Number(b.today.slice(8)) <= 7 ? lastMonth : b.period
  const taxYear = Number(b.today.slice(0, 4))

  const [result, goals, drift, health, tax, buckets, ai] = await Promise.all([
    safe('month result', () => periodResult(valuation, resultPeriod)),
    safe('goals', async () => (await import('@/server/goals')).getGoalSummaries(userId, valuation)),
    safe('drift', async () => (await import('@/server/goals')).getDriftReports(userId, valuation)),
    safe('hygiene', async () => (await import('@/server/watch')).getHealthReport(userId, valuation)),
    safe('tax', async () => (await import('@/server/tax')).getTaxSummary(userId, taxYear)),
    safe('buckets', async () => (await import('@/server/buckets')).getBucketSummaries(userId)),
    safe('ai report', () => latestAiReport(userId, MONTHLY_AI_TYPES, 35)),
  ])

  let hygiene: HygieneStepItem[] | null = null
  const tooMany: MonthlyReviewData['tooMany'] = []
  if (health) {
    const rowBy = new Map(health.rows.map((r) => [`${r.portfolioId}:${r.instrumentId}`, r]))
    const items = new Map<string, HygieneStepItem>()
    for (const pf of health.hygiene) {
      for (const flag of pf.flags) {
        if (flag.type === 'TOO_MANY') {
          tooMany.push({ portfolioName: pf.portfolioName, holdingCount: pf.holdingCount, maxHoldings: pf.maxHoldings })
          continue
        }
        flag.instrumentIds.forEach((instrumentId, i) => {
          const key = `${pf.portfolioId}:${instrumentId}`
          const row = rowBy.get(key)
          let item = items.get(key)
          if (!item) {
            item = {
              portfolioId: pf.portfolioId,
              portfolioName: pf.portfolioName,
              instrumentId,
              symbol: row?.symbol ?? flag.symbols[i] ?? '?',
              name: row?.name ?? '',
              weightPct: row?.weightPct ?? 0,
              flagTypes: [],
              ai: null,
              reasons: [],
              hasThesis: !!row?.thesis,
            }
            items.set(key, item)
          }
          if (!item.flagTypes.includes(flag.type)) item.flagTypes.push(flag.type)
          item.reasons.push(flag.reason)
        })
      }
    }
    const list = [...items.values()]
    const views = await safe('ai views', async () =>
      (await import('@/server/ai')).getAiViewsFor(
        userId,
        list.map((x) => ({ instrumentId: x.instrumentId, symbol: x.symbol })),
      ),
    )
    for (const x of list) x.ai = views?.get(x.instrumentId) ?? null
    // most flags first, then the smallest weight
    hygiene = list.sort((a, b) => b.flagTypes.length - a.flagTypes.length || a.weightPct - b.weightPct)
  }

  return {
    ...b,
    result,
    resultMonth: resultPeriod.periodKey,
    goals:
      goals?.map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.icon,
        targetAmount: g.targetAmount,
        targetDate: g.targetDate,
        currentValueThb: g.currentValueThb,
        progressPct: g.progressPct,
        projectedPct: g.projectedPct,
        verdict: g.verdict,
        extraMonthlyNeeded: g.extraMonthlyNeeded,
      })) ?? null,
    drift:
      drift?.map((d) => ({
        portfolioId: d.portfolioId,
        portfolioName: d.portfolioName,
        hasTargets: d.hasTargets,
        bandPct: d.bandPct,
        outOfBand: d.outOfBand,
        maxAbsDriftPct: d.maxAbsDriftPct,
        worst: d.worst ? { label: d.worst.label, driftPct: d.worst.driftPct } : null,
        needsTrades: d.plan.needed,
        totalSellThb: d.plan.totalSellThb,
        totalBuyThb: d.plan.totalBuyThb,
      })) ?? null,
    hygiene,
    tooMany,
    tax: tax
      ? {
          taxYear: tax.taxYear,
          hasConfig: tax.hasConfig,
          boughtTotal: tax.boughtTotal,
          totalRoom: tax.totalRoom,
          totalSaving: tax.totalSaving,
          savedSoFar: tax.savedSoFar,
          missingToGoal: tax.missingToGoal,
          rooms: tax.rooms.map((r) => ({ fundType: r.fundType, label: r.label, bought: r.bought, room: r.room, planTarget: r.planTarget })),
        }
      : null,
    buckets:
      buckets
        ?.filter((x) => !x.archived)
        .map((x) => ({
          id: x.id,
          name: x.name,
          icon: x.icon,
          targetAmount: x.targetAmount,
          balance: x.balance,
          progressPct: x.progressPct,
          dueDate: x.dueDate,
          monthsLeft: x.monthsLeft,
          onTrack: x.onTrack,
          projectedShortfall: x.projectedShortfall,
          contributionOverdue: x.contributionOverdue,
          monthlyContribution: x.monthlyContribution,
          glide: x.glide.severity,
        })) ?? null,
    portfolios: valuation.portfolios
      .filter((p) => p.type !== 'SINKING_FUND')
      .map((p) => ({ id: p.id, name: p.name, type: p.type })),
    ai,
  }
}
