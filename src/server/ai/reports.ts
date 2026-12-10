/** Read models of the AI pages (AI-04) and the dashboard card. */
import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { actionItems, aiFollowUps, aiQuestions, aiRecommendations, aiReports, instruments } from '@/db/schema'
import { actionableCount, collectSources, normaliseConfidence, parseAiReport, portfolioRefs, recTitle, safeSources, type AiReportInput, type AiTarget } from '@/domain/ai-report'
import { parseAllocationReview, rotationToFollowUp, type AllocationReviewInput } from '@/domain/ai-research'
import { todayBkk, type ISODate } from '@/domain/dates'
import type { ActionSource, ActionStatus, AiQuestionScope, AiRecommendationKind, AiReportType, AssetAction, PortfolioStatus, ResearchDepth, Severity } from '@/domain/enums'
import { getValuation } from '@/server/core/valuation'
import { notFound } from '../errors'

export type ReportListItem = {
  id: string
  reportId: string
  type: AiReportType
  periodStart: ISODate | null
  periodEnd: ISODate | null
  received: ISODate
  receivedAt: string
  summary: string[]
  recCount: number
  actionable: number
  openActions: number
  unread: boolean
  notePageId: string | null
  /** a newer report of the same type says exactly the same (identical summary) — the list shows the newer one first */
  supersededBy: string | null
}

export async function listReports(userId: string, opts: { limit?: number; type?: AiReportType } = {}): Promise<ReportListItem[]> {
  const rows = await db
    .select()
    .from(aiReports)
    .where(and(eq(aiReports.userId, userId), opts.type ? eq(aiReports.type, opts.type) : undefined))
    .orderBy(desc(aiReports.receivedAt))
    .limit(opts.limit ?? 100)
  const list = await enrich(rows)
  // rows are newest first: an older report with the same type + summary as a newer one is a repeat
  const seen = new Map<string, string>()
  for (const r of list) {
    const key = `${r.type}|${JSON.stringify(rows.find((x) => x.id === r.id)!.summary)}`
    const newer = seen.get(key)
    if (newer) r.supersededBy = newer
    else seen.set(key, r.id)
  }
  return list
}

async function enrich(rows: (typeof aiReports.$inferSelect)[]): Promise<ReportListItem[]> {
  if (rows.length === 0) return []
  const recs = await db
    .select({ reportId: aiRecommendations.aiReportId, kind: aiRecommendations.kind, status: actionItems.status })
    .from(aiRecommendations)
    .leftJoin(actionItems, eq(actionItems.id, aiRecommendations.actionItemId))
    .where(inArray(aiRecommendations.aiReportId, rows.map((r) => r.id)))
  const by = new Map<string, { kind: string; status: ActionStatus | null }[]>()
  for (const r of recs) by.set(r.reportId, [...(by.get(r.reportId) ?? []), { kind: r.kind, status: r.status }])
  return rows.map((r) => {
    const list = by.get(r.id) ?? []
    return {
      id: r.id,
      reportId: r.reportId,
      type: r.type,
      periodStart: r.periodStart,
      periodEnd: r.periodEnd,
      received: todayBkk(r.receivedAt),
      receivedAt: r.receivedAt.toISOString(),
      summary: r.summary.slice(0, 3),
      recCount: list.length,
      actionable: actionableCount(list as { kind: AiRecommendationKind }[]),
      openActions: list.filter((x) => x.status === 'OPEN' || x.status === 'SNOOZED').length,
      unread: !r.readAt,
      notePageId: r.notePageId,
      supersededBy: null,
    }
  })
}

export type RecommendationView = {
  id: string
  position: number
  kind: AiRecommendationKind
  severity: Severity
  title: string
  target: Record<string, unknown>
  rationale: string | null
  risks: string | null
  confidence: number | null
  sources: string[]
  instrumentId: string | null
  symbol: string | null
  priceAtRec: number | null
  /** the inbox card of this recommendation — shared with newer reports on the same subject, or a rule card that covers it */
  action: {
    id: string
    status: ActionStatus
    source: ActionSource
    kind: string
    decidedAt: string | null
    decisionNote: string | null
    /** the card now carries a newer report's advice on the same subject */
    newerReportId: string | null
  } | null
}

export type ReportDetail = ReportListItem & {
  generatedAt: string | null
  marketContext: string | null
  bodyMarkdown: string | null
  disclaimer: string | null
  /** `label` is null when the portfolio no longer exists (the screen says so — never the raw ref / UUID) */
  portfolioFindings: { ref: string | null; portfolioId: string | null; label: string | null; status: PortfolioStatus | null; finding: string; metrics: Record<string, unknown> }[]
  holdingFindings: { symbol: string; market: string | null; signal: string | null; finding: string; sources: string[]; instrumentId: string | null }[]
  recommendations: RecommendationView[]
  /** AI-14: Claude's verdicts on buy-plan AI_CHECK conditions */
  watchlistSignals: { symbol: string; market: string | null; met: boolean | null; value: string | null; note: string | null; sources: string[]; instrumentId: string | null }[]
  /** AI-15: per-instrument analyses of this report */
  assetAnalyses: { symbol: string; instrumentId: string | null; action: AssetAction; depth: ResearchDepth | null; headline: string }[]
  /** AI-15: level-by-level review */
  allocationReview: AllocationReviewInput | null
  /** AI-15: follow-ups this report scheduled */
  followUps: { symbol: string | null; dueDate: ISODate; task: string }[]
  /** AI-18: the owner's questions this report answered — the thread itself lives where it was asked (`href`) */
  questionAnswers: { id: string; scopeType: AiQuestionScope; scopeLabel: string | null; href: string; question: string; answer: string }[]
  sources: string[]
}

export async function getReportDetail(userId: string, id: string): Promise<ReportDetail> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound('ไม่พบรายงานนี้')
  const [row] = await db.select().from(aiReports).where(and(eq(aiReports.userId, userId), eq(aiReports.id, id)))
  if (!row) throw notFound('ไม่พบรายงานนี้')
  const [base] = await enrich([row])
  const recRows = await db
    .select({ rec: aiRecommendations, symbol: instruments.symbol, action: actionItems })
    .from(aiRecommendations)
    .leftJoin(instruments, eq(instruments.id, aiRecommendations.instrumentId))
    .leftJoin(actionItems, eq(actionItems.id, aiRecommendations.actionItemId))
    .where(eq(aiRecommendations.aiReportId, row.id))
    .orderBy(asc(aiRecommendations.position))

  const parsed = parseAiReport(row.payload)
  const report: AiReportInput | null = parsed.ok ? parsed.data : null

  // AI-18: questions answered by this report (loaded lazily: ./questions reads the snapshot, which reads this file)
  const answered = await db
    .select()
    .from(aiQuestions)
    .where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.answerReportId, row.id)))
    .orderBy(asc(aiQuestions.createdAt))
  const q = answered.length ? await import('./questions') : null
  const scopeNames = q ? await q.scopeLabels(userId, answered.map((a) => ({ type: a.scopeType, id: a.scopeId }))) : new Map<string, string>()

  // portfolio refs → the user's portfolios (same refs as the snapshot)
  const valuation = await getValuation(userId)
  const refs = portfolioRefs(valuation.portfolios)
  const byRef = new Map<string, { id: string; name: string }>()
  for (const p of valuation.portfolios) {
    byRef.set(p.id, { id: p.id, name: p.name })
    byRef.set(refs.get(p.id)!, { id: p.id, name: p.name })
  }
  const symbols = [...new Set([...(report?.holding_findings ?? []), ...(report?.watchlist_signals ?? []), ...(report?.asset_analyses ?? [])].map((h) => h.symbol.toUpperCase()))]
  const insts = symbols.length
    ? await db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(inArray(sql`upper(${instruments.symbol})`, symbols))
    : []
  const heldIds = new Map(valuation.portfolios.flatMap((p) => p.holdings).map((h) => [h.symbol.toUpperCase(), h.instrumentId]))
  const instBy = new Map(insts.map((i) => [i.symbol.toUpperCase(), i.id]))

  return {
    ...base!,
    summary: row.summary,
    generatedAt: row.generatedAt?.toISOString() ?? null,
    marketContext: row.marketContext,
    bodyMarkdown: row.bodyMarkdown,
    disclaimer: report?.disclaimer ?? null,
    portfolioFindings: (report?.portfolio_findings ?? []).map((f) => {
      const p = f.portfolio_ref ? byRef.get(f.portfolio_ref) : undefined
      return { ref: f.portfolio_ref ?? null, portfolioId: p?.id ?? null, label: p?.name ?? null, status: f.status ?? null, finding: f.finding, metrics: f.metrics ?? {} }
    }),
    holdingFindings: (report?.holding_findings ?? []).map((h) => ({
      symbol: h.symbol,
      market: h.market ?? null,
      signal: h.signal ?? null,
      finding: h.finding,
      sources: safeSources(h.sources),
      instrumentId: heldIds.get(h.symbol.toUpperCase()) ?? instBy.get(h.symbol.toUpperCase()) ?? null,
    })),
    recommendations: recRows.map(({ rec, symbol, action }) => ({
      id: rec.id,
      position: rec.position,
      kind: rec.kind as AiRecommendationKind,
      severity: rec.severity,
      title: action && action.source === 'AI' ? action.title : recTitle({ kind: rec.kind as AiRecommendationKind, target: rec.target as AiTarget }, { symbol }),
      target: rec.target,
      rationale: rec.rationale,
      risks: rec.risks,
      confidence: normaliseConfidence(rec.confidence === null ? null : Number(rec.confidence)),
      sources: rec.sources,
      instrumentId: rec.instrumentId,
      symbol,
      priceAtRec: rec.priceAtRec === null ? null : Number(rec.priceAtRec),
      action: action
        ? {
            id: action.id,
            status: action.status,
            source: action.source,
            kind: action.kind,
            decidedAt: action.decidedAt?.toISOString() ?? null,
            decisionNote: action.decisionNote,
            newerReportId: action.source === 'AI' && action.ref.aiReportId && action.ref.aiReportId !== row.id ? action.ref.aiReportId : null,
          }
        : null,
    })),
    watchlistSignals: (report?.watchlist_signals ?? []).map((w) => ({
      symbol: w.symbol,
      market: w.market ?? null,
      met: w.met,
      value: w.value ?? null,
      note: w.note ?? null,
      sources: safeSources(w.sources),
      instrumentId: heldIds.get(w.symbol.toUpperCase()) ?? instBy.get(w.symbol.toUpperCase()) ?? null,
    })),
    assetAnalyses: (report?.asset_analyses ?? []).map((a) => ({
      symbol: a.symbol,
      instrumentId: heldIds.get(a.symbol.toUpperCase()) ?? instBy.get(a.symbol.toUpperCase()) ?? null,
      action: a.action,
      depth: a.depth ?? null,
      headline: a.headline,
    })),
    allocationReview: report?.allocation_review ? parseAllocationReview(report.allocation_review) : null,
    followUps: (report?.follow_ups ?? []).map((f) => ({ symbol: f.symbol ?? null, dueDate: f.due_date, task: f.task })),
    questionAnswers: answered.map((a) => {
      const scope = { type: a.scopeType, id: a.scopeId }
      return { id: a.id, scopeType: a.scopeType, scopeLabel: scopeNames.get(q!.scopeKey(scope)) ?? null, href: q!.scopeHref(scope), question: a.body, answer: a.answer ?? '' }
    }),
    sources: report ? collectSources(report) : [],
  }
}

export async function markReportRead(userId: string, id: string): Promise<void> {
  await db
    .update(aiReports)
    .set({ readAt: new Date() })
    .where(and(eq(aiReports.userId, userId), eq(aiReports.id, id), isNull(aiReports.readAt)))
}

export type AiOverview = {
  latest: ReportListItem | null
  unread: number
  openAiActions: number
  totalReports: number
}

/** Dashboard card data. */
export async function getAiOverview(userId: string): Promise<AiOverview> {
  const [latest, counts, open] = await Promise.all([
    listReports(userId, { limit: 1 }),
    db
      .select({ total: count(), unread: sql<number>`count(*) filter (where ${aiReports.readAt} is null)::int` })
      .from(aiReports)
      .where(eq(aiReports.userId, userId)),
    db
      .select({ n: count() })
      .from(actionItems)
      .where(and(eq(actionItems.userId, userId), eq(actionItems.source, 'AI'), eq(actionItems.status, 'OPEN'))),
  ])
  return {
    latest: latest[0] ?? null,
    unread: counts[0]?.unread ?? 0,
    totalReports: counts[0]?.total ?? 0,
    openAiActions: open[0]?.n ?? 0,
  }
}

/** Date of the latest report per type (Prompt Library schedule card). */
export async function lastReceivedByType(userId: string): Promise<Partial<Record<AiReportType, ISODate>>> {
  const rows = await db
    .select({ type: aiReports.type, last: sql<Date>`max(${aiReports.receivedAt})` })
    .from(aiReports)
    .where(eq(aiReports.userId, userId))
    .groupBy(aiReports.type)
  return Object.fromEntries(rows.filter((r) => r.last).map((r) => [r.type, todayBkk(new Date(r.last))]))
}

export type AllocationReviewView = {
  reportId: string
  reportType: AiReportType
  received: ISODate
  review: AllocationReviewInput
  /** per rotation_plan row: the inbox item (NOW) or the follow-up (PREPARE) it became */
  rotationStatus: ({ kind: 'ACTION'; actionId: string; status: ActionStatus } | { kind: 'FOLLOW_UP'; status: string } | null)[]
}

/** AI-15: the latest report carrying an `allocation_review` (weekly / monthly), with what each rotation became. */
export async function getLatestAllocationReview(userId: string): Promise<AllocationReviewView | null> {
  const [row] = await db
    .select({ id: aiReports.id, type: aiReports.type, receivedAt: aiReports.receivedAt, review: sql<unknown>`${aiReports.payload} -> 'allocation_review'` })
    .from(aiReports)
    .where(and(eq(aiReports.userId, userId), sql`jsonb_typeof(${aiReports.payload} -> 'allocation_review') = 'object'`))
    .orderBy(desc(aiReports.receivedAt))
    .limit(1)
  if (!row) return null
  const review = parseAllocationReview(row.review)
  if (!review) return null
  const recs = await db
    .select({ target: aiRecommendations.target, actionId: actionItems.id, status: actionItems.status })
    .from(aiRecommendations)
    .innerJoin(actionItems, eq(actionItems.id, aiRecommendations.actionItemId))
    .where(eq(aiRecommendations.aiReportId, row.id))
  const byIndex = new Map(recs.filter((r) => typeof r.target.rotation_index === 'number').map((r) => [r.target.rotation_index as number, r]))
  const received = todayBkk(row.receivedAt)
  const keys = (review.rotation_plan ?? []).map((r) => (r.priority === 'NOW' ? null : rotationToFollowUp(r, received).key ?? null))
  const wanted = keys.filter((k): k is string => !!k)
  const fus = wanted.length
    ? await db.select({ key: aiFollowUps.key, status: aiFollowUps.status }).from(aiFollowUps).where(and(eq(aiFollowUps.userId, userId), inArray(aiFollowUps.key, wanted)))
    : []
  const fuBy = new Map(fus.map((f) => [f.key, f.status]))
  return {
    reportId: row.id,
    reportType: row.type,
    received,
    review,
    rotationStatus: (review.rotation_plan ?? []).map((r, i) => {
      if (r.priority === 'NOW') {
        const rec = byIndex.get(i)
        return rec ? { kind: 'ACTION' as const, actionId: rec.actionId, status: rec.status } : null
      }
      const st = keys[i] ? fuBy.get(keys[i]!) : undefined
      return st ? { kind: 'FOLLOW_UP' as const, status: st } : null
    }),
  }
}
