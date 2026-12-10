/**
 * Everything the daily dashboard shows (DASH-01…06) in one call. Money totals come straight
 * from the valuation service; this module only shapes them for the screen.
 */
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiReports, buckets, dividendEvents, investmentPolicies, portfolios, theses, instruments } from '@/db/schema'
import { parseUpcomingEvents } from '@/domain/ai-report'
import { upcomingEarnings } from '@/domain/company-events'
import { addDays, type ISODate } from '@/domain/dates'
import type { PortfolioStatus, PortfolioType } from '@/domain/enums'
import { D, toNum } from '@/domain/money'
import { aggregateSeries } from '@/domain/snapshots'
import { listActions } from '@/server/core/inbox'
import { getSnapshotSeries } from '@/server/core/snapshots'
import { getPortfolioStatuses } from '@/server/core/status'
import { getValuation, type PeriodView, type Valuation } from '@/server/core/valuation'
import { buildAllocationView, topMovers, type AllocationView, type Mover } from './allocation'
import { toActionView, type ActionView } from './inbox'
import { buildUpcoming, type UpcomingEvent, type UpcomingInput } from './upcoming'

export const UPCOMING_DAYS = 14

/** What to show as "the change": today's move, or the latest real move when today is flat. */
export type MoveView = { pnlThb: number; pct: number; date: ISODate | null; isToday: boolean }

export function pickMove(day: PeriodView, lastMove: PeriodView & { date: ISODate | null }, today: ISODate): MoveView {
  if (Math.abs(day.pnlThb) >= 0.005) return { pnlThb: day.pnlThb, pct: day.pct, date: today, isToday: true }
  if (lastMove.date && Math.abs(lastMove.pnlThb) >= 0.005) {
    return { pnlThb: lastMove.pnlThb, pct: lastMove.pct, date: lastMove.date, isToday: lastMove.date === today }
  }
  return { pnlThb: 0, pct: 0, date: null, isToday: true }
}

export type ChartPoint = { d: ISODate; v: number; c: number }

/** Daily points for the last ~13 months, weekly before that — plenty for a 300 px wide chart. */
export function thinSeries(points: ChartPoint[], today: ISODate): ChartPoint[] {
  const recentFrom = addDays(today, -400)
  let lastKept: ISODate | null = null
  return points.filter((p, i) => {
    if (p.d >= recentFrom || i === 0) return true
    if (!lastKept || p.d >= addDays(lastKept, 7)) {
      lastKept = p.d
      return true
    }
    return false
  })
}

export type PortfolioCardView = {
  id: string
  name: string
  type: PortfolioType
  color: string | null
  valueThb: number
  weightPct: number
  move: MoveView
  status: PortfolioStatus
  reason:
    | { kind: 'EMPTY' }
    | { kind: 'OK' }
    | { kind: 'ACTIONS'; count: number; title: string | null }
    | { kind: 'CRITICAL'; count: number; title: string | null }
    | { kind: 'DRAWDOWN'; drawdownPct: number; limitPct: number }
}

export type DashboardData = {
  today: ISODate
  hasPortfolios: boolean
  /** at least one confirmed transaction anywhere */
  hasHoldings: boolean
  total: {
    valueThb: number
    costThb: number
    unrealizedThb: number
    unrealizedPct: number
    move: MoveView
    mtd: PeriodView
    ytd: PeriodView
  }
  priceAsOf: ISODate | null
  staleSymbols: string[]
  usdThb: number
  chart: ChartPoint[]
  portfolios: PortfolioCardView[]
  actions: { top: ActionView[]; open: number; critical: number; accepted: number }
  movers: { up: Mover[]; down: Mover[] }
  upcoming: UpcomingEvent[]
  allocation: AllocationView
}

/**
 * Macro releases and earnings dates from the latest Claude report that carries `upcoming_events`
 * (stored in the raw payload, BR-N3) — a newer report replaces the older list as a whole.
 */
async function loadMarketEvents(userId: string, valuation: Valuation): Promise<UpcomingInput['marketEvents']> {
  const list = sql`${aiReports.payload}->'upcoming_events'`
  const [row] = await db
    .select({ id: aiReports.id, events: sql<unknown>`${list}` })
    .from(aiReports)
    .where(and(eq(aiReports.userId, userId), sql`jsonb_typeof(${list}) = 'array'`, sql`${list} <> '[]'::jsonb`))
    .orderBy(desc(aiReports.receivedAt))
    .limit(1)
  if (!row) return null
  const events = parseUpcomingEvents(row.events)

  // earnings of a held instrument link to its page; others fall back to the report
  const held = new Map<string, { id: string; symbol: string }>()
  for (const p of valuation.portfolios) for (const h of p.holdings) held.set(h.symbol.toUpperCase(), { id: h.instrumentId, symbol: h.symbol })
  const wanted = [...new Set(events.filter((e) => e.kind === 'EARNINGS' && e.symbol).map((e) => e.symbol!.toUpperCase()))].filter((s) => !held.has(s))
  const known = wanted.length
    ? await db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(inArray(sql`upper(${instruments.symbol})`, wanted))
    : []
  const bySymbol = new Map([...known.map((i) => [i.symbol.toUpperCase(), i] as const), ...held])

  return {
    reportId: row.id,
    events: events.map((e) => {
      const earnings = e.kind === 'EARNINGS' && !!e.symbol
      const inst = earnings ? bySymbol.get(e.symbol!.toUpperCase()) : undefined
      return {
        // an earnings row without a symbol reads like any other dated event
        kind: earnings ? ('EARNINGS' as const) : ('MACRO' as const),
        date: e.date,
        time: e.time ?? null,
        name: earnings ? (inst?.symbol ?? e.symbol!.toUpperCase()) : (e.title ?? ''),
        importance: e.importance,
        note: e.note ?? null,
        instrumentId: inst?.id ?? null,
      }
    }),
  }
}

async function loadUpcoming(userId: string, valuation: Valuation): Promise<UpcomingEvent[]> {
  const today = valuation.today
  const until = addDays(today, UPCOMING_DAYS)
  const held = new Map<string, { symbol: string; quantity: number }>()
  for (const p of valuation.portfolios) {
    for (const h of p.holdings) {
      const cur = held.get(h.instrumentId)
      held.set(h.instrumentId, { symbol: h.symbol, quantity: D(cur?.quantity ?? 0).plus(h.quantity).toNumber() })
    }
  }
  const heldIds = [...held.keys()]
  const portfolioIds = valuation.portfolios.map((p) => p.id)

  const [divs, bucketRows, thesisRows, policyRows, marketEvents, followUps, earnings] = await Promise.all([
    heldIds.length
      ? db
          .select()
          .from(dividendEvents)
          .where(
            and(
              inArray(dividendEvents.instrumentId, heldIds),
              or(
                and(gte(dividendEvents.xdDate, today), lte(dividendEvents.xdDate, until)),
                and(gte(dividendEvents.payDate, today), lte(dividendEvents.payDate, until)),
              ),
            ),
          )
      : Promise.resolve([]),
    db
      .select()
      .from(buckets)
      .where(and(eq(buckets.userId, userId), isNull(buckets.archivedAt))),
    db
      .select({ instrumentId: theses.instrumentId, symbol: instruments.symbol, nextReviewDate: theses.nextReviewDate })
      .from(theses)
      .innerJoin(instruments, eq(instruments.id, theses.instrumentId))
      .where(and(eq(theses.userId, userId), gte(theses.nextReviewDate, today), lte(theses.nextReviewDate, until))),
    portfolioIds.length
      ? db
          .select({
            portfolioId: investmentPolicies.portfolioId,
            portfolioName: portfolios.name,
            monthlyDca: investmentPolicies.monthlyDca,
            dcaDay: investmentPolicies.dcaDay,
          })
          .from(investmentPolicies)
          .innerJoin(portfolios, eq(portfolios.id, investmentPolicies.portfolioId))
          .where(and(inArray(investmentPolicies.portfolioId, portfolioIds), eq(investmentPolicies.isCurrent, true)))
      : Promise.resolve([]),
    loadMarketEvents(userId, valuation),
    loadFollowUps(userId, today, until),
    loadEarnings(heldIds, today),
  ])

  return buildUpcoming({
    today,
    days: UPCOMING_DAYS,
    dividends: divs.map((d) => ({
      instrumentId: d.instrumentId,
      symbol: held.get(d.instrumentId)?.symbol ?? '',
      xdDate: d.xdDate,
      payDate: d.payDate,
      amountPerUnit: d.amountPerUnit,
      currency: d.currency,
      quantity: held.get(d.instrumentId)?.quantity ?? 0,
    })),
    buckets: bucketRows.map((b) => ({
      id: b.id,
      name: b.name,
      dueDate: b.dueDate,
      targetAmount: b.targetAmount,
      monthlyContribution: b.monthlyContribution,
      contributionDay: b.contributionDay,
    })),
    theses: thesisRows,
    policies: policyRows,
    marketEvents,
    followUps,
    earnings,
  })
}

/** MKT-05: next earnings release of held companies, as the market-data source last reported it. */
async function loadEarnings(heldIds: string[], today: ISODate): Promise<NonNullable<UpcomingInput['earnings']>> {
  if (heldIds.length === 0) return []
  const rows = await db
    .select({ id: instruments.id, symbol: instruments.symbol, meta: instruments.meta })
    .from(instruments)
    .where(and(inArray(instruments.id, heldIds), sql`${instruments.meta} ? 'earnings'`))
  return rows.flatMap((r) => {
    const next = upcomingEarnings(r.meta.earnings, today)
    return next ? [{ instrumentId: r.id, symbol: r.symbol, date: next.date }] : []
  })
}

/** AI-15: open follow-ups due in the window (AI module contract; empty when unavailable). */
async function loadFollowUps(userId: string, today: ISODate, until: ISODate): Promise<NonNullable<UpcomingInput['followUps']>> {
  try {
    const list = await (await import('@/server/ai/followups')).listFollowUps(userId, { status: ['OPEN'], dueBy: until })
    return list.filter((f) => f.dueDate >= today).map((f) => ({ id: f.id, dueDate: f.dueDate, task: f.task, symbol: f.symbol, instrumentId: f.instrumentId }))
  } catch (e) {
    console.warn('[dashboard] follow-ups unavailable', e)
    return []
  }
}

export async function getDashboard(userId: string): Promise<DashboardData> {
  const valuation = await getValuation(userId)
  const today = valuation.today
  const portfolioIds = valuation.portfolios.map((p) => p.id)

  const [statuses, openActions, accepted, stored, upcoming] = await Promise.all([
    getPortfolioStatuses(userId, valuation),
    listActions(userId, { status: ['OPEN'] }),
    listActions(userId, { status: ['ACCEPTED'] }),
    getSnapshotSeries(portfolioIds),
    loadUpcoming(userId, valuation),
  ])

  const history: ChartPoint[] = aggregateSeries([...stored.values()])
    .filter((p) => p.date < today)
    .map((p) => ({ d: p.date, v: toNum(p.valueThb, 0), c: toNum(p.costThb, 0) }))
  const hasHoldings = valuation.portfolios.some((p) => p.hasTransactions)
  const chart = hasHoldings
    ? thinSeries([...history, { d: today, v: toNum(valuation.total.valueThb, 0), c: toNum(valuation.total.costThb, 0) }], today)
    : []

  const cards: PortfolioCardView[] = valuation.portfolios.map((p) => {
    const s = statuses.get(p.id)
    const mine = openActions.filter((a) => a.ref?.portfolioId === p.id && a.severity !== 'INFO')
    const critical = mine.filter((a) => a.severity === 'CRITICAL')
    let reason: PortfolioCardView['reason']
    if (!p.hasTransactions) reason = { kind: 'EMPTY' }
    else if (critical.length > 0) reason = { kind: 'CRITICAL', count: critical.length, title: critical[0]!.title }
    else if (s?.drawdownBreached && s.drawdownLimitPct !== null) reason = { kind: 'DRAWDOWN', drawdownPct: p.drawdownPct, limitPct: s.drawdownLimitPct }
    else if (mine.length > 0) reason = { kind: 'ACTIONS', count: mine.length, title: mine[0]!.title }
    else reason = { kind: 'OK' }
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      color: p.color,
      valueThb: p.valueThb,
      weightPct: p.weightOfTotalPct,
      move: pickMove(p.day, p.lastMove, today),
      status: s?.status ?? 'GREEN',
      reason,
    }
  })

  return {
    today,
    hasPortfolios: valuation.portfolios.length > 0,
    hasHoldings,
    total: {
      valueThb: valuation.total.valueThb,
      costThb: valuation.total.costThb,
      unrealizedThb: valuation.total.unrealizedThb,
      unrealizedPct: valuation.total.unrealizedPct,
      move: pickMove(valuation.total.day, valuation.total.lastMove, today),
      mtd: valuation.total.mtd,
      ytd: valuation.total.ytd,
    },
    priceAsOf: valuation.dataAsOf,
    staleSymbols: [...new Set(valuation.staleHoldings.map((h) => h.symbol))],
    usdThb: valuation.usdThb,
    chart,
    portfolios: cards,
    actions: {
      // INFO items are FYIs, not to-dos: they stay in the inbox but not in "สิ่งที่ต้องทำวันนี้"
      top: openActions.filter((a) => a.severity !== 'INFO').slice(0, 4).map((a) => toActionView(a)),
      open: openActions.filter((a) => a.severity !== 'INFO').length,
      critical: openActions.filter((a) => a.severity === 'CRITICAL').length,
      accepted: accepted.length,
    },
    movers: topMovers(valuation),
    upcoming,
    allocation: buildAllocationView(valuation, ['assetClass', 'market', 'currency']),
  }
}
