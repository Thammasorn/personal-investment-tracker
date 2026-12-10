/**
 * AI-15 (proposed) — daily asset research: settings, the research queue Claude reads every
 * morning, storing `asset_analyses` and the read models of the instrument card / overview table.
 *
 *   GET /api/ai/research-queue → buildResearchQueue   which instruments, NEWS or FULL, frameworks,
 *                                                       per-instrument instructions, due follow-ups
 *   ingest → prepareAssetAnalyses + storeAssetAnalyses  one row per instrument per day; an action
 *                                                       change becomes a recommendation (inbox)
 *   pages  → listAssetRows / getInstrumentAnalysis / getLatestCompositions
 */
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiAssetAnalyses, aiRecommendations, instruments } from '@/db/schema'
import { safeSources } from '@/domain/ai-report'
import {
  analysisToRecommendation,
  frameworkText,
  isActionChange,
  pickResearchQueue,
  researchKindOf,
  resolveResearchSettings,
  type AssetAnalysisInput,
  type Composition,
  type ResearchSettings,
} from '@/domain/ai-research'
import type { AiRecommendationInput } from '@/domain/ai-report'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import { upcomingEarnings, type EarningsInfo } from '@/domain/company-events'
import {
  RESEARCH_FRAMEWORK_KEYS,
  type AssetAction,
  type AssetClass,
  type AssetResearchKind,
  type ResearchDepth,
  type ResearchFrameworkKey,
  type RiskLevel,
} from '@/domain/enums'
import { getSettings, updateSettings } from '@/server/core/settings'
import { computeValuation, getValuation, type Valuation } from '@/server/core/valuation'
import { portfolioRefs } from '@/domain/ai-report'
import { isGoalRequest, isNowRequest, listFollowUps, type FollowUpView } from './followups'
import { getAiStatus } from './status'

/* ───────────────────────────── settings ───────────────────────────── */

export async function getResearchSettings(userId: string): Promise<ResearchSettings> {
  return resolveResearchSettings((await getSettings(userId)).aiResearch)
}

export async function saveResearchSettings(
  userId: string,
  patch: Partial<Omit<ResearchSettings, 'perInstrument'>>,
): Promise<ResearchSettings> {
  const cur = await getResearchSettings(userId)
  const next = resolveResearchSettings({ ...cur, ...patch, frameworks: { ...cur.frameworks, ...(patch.frameworks ?? {}) } })
  // a framework equal to the default is stored as "use the default"
  for (const k of RESEARCH_FRAMEWORK_KEYS) if (next.frameworks[k] && next.frameworks[k]!.trim() === frameworkText({ frameworks: {} }, k).trim()) delete next.frameworks[k]
  await updateSettings(userId, { aiResearch: next })
  return next
}

export async function saveInstrumentInstruction(userId: string, instrumentId: string, text: string | null): Promise<ResearchSettings> {
  const cur = await getResearchSettings(userId)
  const perInstrument = { ...cur.perInstrument }
  if (text && text.trim()) perInstrument[instrumentId] = text.trim()
  else delete perInstrument[instrumentId]
  const next = resolveResearchSettings({ ...cur, perInstrument })
  await updateSettings(userId, { aiResearch: next })
  return next
}

/* ───────────────────────────── universe ───────────────────────────── */

/** why an instrument is researched: held · buy plan / followed · the user asked about it just now */
export type ResearchSource = 'HOLDING' | 'WATCHLIST' | 'REQUEST'

type UniverseItem = {
  instrumentId: string
  symbol: string
  name: string
  market: string
  assetClass: AssetClass
  kind: AssetResearchKind
  source: ResearchSource
  portfolios: { id: string; ref: string; name: string }[]
  valueThb: number
  weightOfTotalPct: number
}

/**
 * Held instruments (researchable asset classes) + active buy-plan / followed instruments +
 * instruments the user asked about (`requestedIds`) that are in neither group.
 */
async function researchUniverse(userId: string, valuation: Valuation, includeWatchlist: boolean, requestedIds: string[] = []): Promise<UniverseItem[]> {
  const refs = portfolioRefs(valuation.portfolios)
  const by = new Map<string, UniverseItem>()
  for (const p of valuation.portfolios) {
    for (const h of p.holdings) {
      const kind = researchKindOf(h.assetClass, h.market)
      if (!kind || h.quantity <= 0) continue
      const cur = by.get(h.instrumentId)
      const pf = { id: p.id, ref: refs.get(p.id)!, name: p.name }
      if (cur) {
        cur.portfolios.push(pf)
        cur.valueThb += h.valueThb
        cur.weightOfTotalPct += h.weightOfTotalPct
      } else {
        by.set(h.instrumentId, {
          instrumentId: h.instrumentId,
          symbol: h.symbol,
          name: h.name,
          market: h.market,
          assetClass: h.assetClass,
          kind,
          source: 'HOLDING',
          portfolios: [pf],
          valueThb: h.valueThb,
          weightOfTotalPct: h.weightOfTotalPct,
        })
      }
    }
  }
  if (includeWatchlist) {
    try {
      const plans = await (await import('@/server/watch/ai-contract')).getWatchlistInstrumentsForAi(userId)
      for (const w of plans) {
        if (by.has(w.instrumentId)) continue
        const kind = researchKindOf(w.assetClass, w.market)
        if (!kind) continue
        by.set(w.instrumentId, {
          instrumentId: w.instrumentId,
          symbol: w.symbol,
          name: w.name,
          market: w.market,
          assetClass: w.assetClass as AssetClass,
          kind,
          source: 'WATCHLIST',
          portfolios: [],
          valueThb: 0,
          weightOfTotalPct: 0,
        })
      }
    } catch (e) {
      console.warn('[ai/research] watchlist unavailable', e)
    }
  }
  const extra = [...new Set(requestedIds)].filter((id) => !by.has(id))
  if (extra.length) {
    const rows = await db.select().from(instruments).where(inArray(instruments.id, extra))
    for (const r of rows) {
      const kind = researchKindOf(r.assetClass, r.market)
      if (!kind) continue
      by.set(r.id, { instrumentId: r.id, symbol: r.symbol, name: r.name, market: r.market, assetClass: r.assetClass, kind, source: 'REQUEST', portfolios: [], valueThb: 0, weightOfTotalPct: 0 })
    }
  }
  return [...by.values()].sort((a, b) => b.valueThb - a.valueThb || a.symbol.localeCompare(b.symbol))
}

/** Latest row per instrument (any depth) and latest FULL row per instrument. */
async function latestRows(userId: string, instrumentIds: string[]) {
  if (instrumentIds.length === 0) return { latest: new Map<string, AnalysisRow>(), lastFull: new Map<string, AnalysisRow>() }
  const rows = await db
    .selectDistinctOn([aiAssetAnalyses.instrumentId])
    .from(aiAssetAnalyses)
    .where(and(eq(aiAssetAnalyses.userId, userId), inArray(aiAssetAnalyses.instrumentId, instrumentIds)))
    .orderBy(aiAssetAnalyses.instrumentId, desc(aiAssetAnalyses.asOf), desc(aiAssetAnalyses.createdAt))
  const full = await db
    .selectDistinctOn([aiAssetAnalyses.instrumentId])
    .from(aiAssetAnalyses)
    .where(and(eq(aiAssetAnalyses.userId, userId), inArray(aiAssetAnalyses.instrumentId, instrumentIds), eq(aiAssetAnalyses.depth, 'FULL')))
    .orderBy(aiAssetAnalyses.instrumentId, desc(aiAssetAnalyses.asOf), desc(aiAssetAnalyses.createdAt))
  return { latest: new Map(rows.map((r) => [r.instrumentId, r])), lastFull: new Map(full.map((r) => [r.instrumentId, r])) }
}

type AnalysisRow = typeof aiAssetAnalyses.$inferSelect

async function earningsOf(instrumentIds: string[]): Promise<Map<string, EarningsInfo>> {
  if (instrumentIds.length === 0) return new Map()
  const rows = await db.select({ id: instruments.id, meta: instruments.meta }).from(instruments).where(inArray(instruments.id, instrumentIds))
  return new Map(rows.flatMap((r) => (r.meta.earnings ? [[r.id, r.meta.earnings] as const] : [])))
}

function earningsFacts(e: EarningsInfo | undefined, today: ISODate): Pick<ResearchQueue['items'][number], 'next_earnings' | 'last_earnings'> {
  const next = upcomingEarnings(e, today)
  return {
    next_earnings: next ? { date: next.date, eps_estimated: next.epsEstimated } : null,
    last_earnings: e?.last ? { date: e.last.date, eps_actual: e.last.epsActual, eps_estimated: e.last.epsEstimated } : null,
  }
}

/* ───────────────────────────── queue (GET /api/ai/research-queue) ───────────────────────────── */

export type ResearchQueue = {
  version: 1
  as_of: ISODate
  enabled: boolean
  settings: { full_refresh_days: number; max_full_per_run: number; include_watchlist: boolean }
  frameworks: Record<ResearchFrameworkKey, string>
  items: {
    symbol: string
    market: string
    name: string
    kind: AssetResearchKind
    source: ResearchSource
    /** the user pressed "ขอให้ AI วิเคราะห์" for this one — answer it in this run */
    requested: boolean
    portfolio_refs: string[]
    weight_of_total_pct: number
    depth: ResearchDepth
    last_full_date: ISODate | null
    last_action: AssetAction | null
    last_headline: string | null
    instructions: string | null
    follow_ups_due: { id: string; due_date: ISODate; task: string; check_depth: ResearchDepth }[]
    /** MKT-05: the next scheduled results date from the market-data source (US stocks; null = unknown) */
    next_earnings: { date: ISODate; eps_estimated: number | null } | null
    /** MKT-05: the latest reported results (EPS actual vs. estimate) */
    last_earnings: { date: ISODate; eps_actual: number | null; eps_estimated: number | null } | null
  }[]
  /** due follow-ups not tied to one instrument (macro / sector / portfolio) */
  general_follow_ups_due: { id: string; due_date: ISODate; task: string; reason: string | null }[]
  /** every open follow-up (so Claude does not schedule the same thing twice) */
  open_follow_ups: { id: string; key: string | null; symbol: string | null; due_date: ISODate; task: string }[]
}

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * `only: 'requested'` (AI-17): just what the user asked for right now — the on-demand run answers
 * these and leaves the rest of the list to the morning run.
 */
export async function buildResearchQueue(userId: string, opts: { valuation?: Valuation; only?: 'requested' } = {}): Promise<ResearchQueue> {
  const valuation = opts.valuation ?? (await computeValuation(userId))
  const today = valuation.today
  const settings = await getResearchSettings(userId)
  // GOAL-10: a goal review request is answered by its own run (GOAL_PLAN_REVIEW), not by this one
  const open = (await listFollowUps(userId, { status: ['OPEN'] })).filter((f) => !isGoalRequest(f))
  const allDue = open.filter((f) => f.dueDate <= today)
  const due = opts.only === 'requested' ? allDue.filter(isNowRequest) : allDue
  const requestedIds = new Set(allDue.filter((f) => isNowRequest(f) && f.instrumentId).map((f) => f.instrumentId!))
  const all = await researchUniverse(userId, valuation, settings.includeWatchlist, [...requestedIds])
  const universe = opts.only === 'requested' ? all.filter((u) => requestedIds.has(u.instrumentId)) : all
  const [{ latest, lastFull }, earnings] = await Promise.all([latestRows(userId, universe.map((u) => u.instrumentId)), earningsOf(universe.map((u) => u.instrumentId))])
  const dueBy = new Map<string, FollowUpView[]>()
  for (const f of due) if (f.instrumentId) dueBy.set(f.instrumentId, [...(dueBy.get(f.instrumentId) ?? []), f])

  const depth = pickResearchQueue(
    universe.map((u) => ({
      key: u.instrumentId,
      lastFullDate: lastFull.get(u.instrumentId)?.asOf ?? null,
      forceFull: (dueBy.get(u.instrumentId) ?? []).some((f) => f.checkDepth === 'FULL'),
      weightPct: u.weightOfTotalPct,
    })),
    today,
    settings,
  )

  const frameworks = Object.fromEntries(RESEARCH_FRAMEWORK_KEYS.map((k) => [k, frameworkText(settings, k)])) as Record<ResearchFrameworkKey, string>
  return {
    version: 1,
    as_of: today,
    enabled: settings.enabled,
    settings: { full_refresh_days: settings.fullRefreshDays, max_full_per_run: settings.maxFullPerRun, include_watchlist: settings.includeWatchlist },
    frameworks,
    items: universe.map((u) => {
      const l = latest.get(u.instrumentId)
      return {
        symbol: u.symbol,
        market: u.market,
        name: u.name,
        kind: u.kind,
        source: u.source,
        requested: requestedIds.has(u.instrumentId),
        portfolio_refs: u.portfolios.map((p) => p.ref),
        weight_of_total_pct: r2(u.weightOfTotalPct),
        depth: depth.get(u.instrumentId) ?? 'NEWS',
        last_full_date: lastFull.get(u.instrumentId)?.asOf ?? null,
        last_action: l?.action ?? null,
        last_headline: l?.headline ?? null,
        instructions: settings.perInstrument[u.instrumentId] ?? null,
        follow_ups_due: (dueBy.get(u.instrumentId) ?? []).map((f) => ({ id: f.id, due_date: f.dueDate, task: f.task, check_depth: f.checkDepth })),
        ...earningsFacts(earnings.get(u.instrumentId), today),
      }
    }),
    general_follow_ups_due: due.filter((f) => !f.instrumentId).map((f) => ({ id: f.id, due_date: f.dueDate, task: f.task, reason: f.reason })),
    open_follow_ups: open.map((f) => ({ id: f.id, key: f.key, symbol: f.symbol, due_date: f.dueDate, task: f.task })),
  }
}

/* ───────────────────────────── ingest ───────────────────────────── */

export type PreparedAnalysis = {
  input: AssetAnalysisInput
  instrumentId: string
  prev: AssetAction | null
  /** set when the action changed into something to do */
  rec: AiRecommendationInput | null
}

/**
 * Resolves the analyses to instruments and finds which ones changed action (→ recommendation).
 * A same-day re-run that already raised the same change does not raise it again.
 */
export async function prepareAssetAnalyses(
  userId: string,
  analyses: AssetAnalysisInput[],
  asOf: ISODate,
  instrumentOf: (symbol: string, market: string | undefined) => { id: string } | null,
): Promise<{ items: PreparedAnalysis[]; ignored: { symbol: string; reason: string }[] }> {
  const ignored: { symbol: string; reason: string }[] = []
  const seen = new Set<string>()
  const resolved: { input: AssetAnalysisInput; instrumentId: string }[] = []
  for (const a of analyses) {
    const ins = instrumentOf(a.symbol, a.market)
    if (!ins) {
      ignored.push({ symbol: a.symbol, reason: 'ไม่รู้จักสัญลักษณ์นี้ในแอป' })
      continue
    }
    if (seen.has(ins.id)) {
      ignored.push({ symbol: a.symbol, reason: 'ส่งซ้ำในรายงานเดียวกัน' })
      continue
    }
    seen.add(ins.id)
    resolved.push({ input: a, instrumentId: ins.id })
  }
  if (resolved.length === 0) return { items: [], ignored }
  const ids = resolved.map((r) => r.instrumentId)
  const before = await db
    .selectDistinctOn([aiAssetAnalyses.instrumentId], { instrumentId: aiAssetAnalyses.instrumentId, action: aiAssetAnalyses.action })
    .from(aiAssetAnalyses)
    .where(and(eq(aiAssetAnalyses.userId, userId), inArray(aiAssetAnalyses.instrumentId, ids), lt(aiAssetAnalyses.asOf, asOf)))
    .orderBy(aiAssetAnalyses.instrumentId, desc(aiAssetAnalyses.asOf))
  const sameDay = await db
    .select({ instrumentId: aiAssetAnalyses.instrumentId, action: aiAssetAnalyses.action, recommendationId: aiAssetAnalyses.recommendationId })
    .from(aiAssetAnalyses)
    .where(and(eq(aiAssetAnalyses.userId, userId), inArray(aiAssetAnalyses.instrumentId, ids), eq(aiAssetAnalyses.asOf, asOf)))
  const prevBy = new Map(before.map((r) => [r.instrumentId, r.action]))
  const todayBy = new Map(sameDay.map((r) => [r.instrumentId, r]))
  return {
    items: resolved.map(({ input, instrumentId }) => {
      const prev = prevBy.get(instrumentId) ?? null
      const already = todayBy.get(instrumentId)
      const raised = !!already && already.action === input.action && !!already.recommendationId
      const rec = !raised && isActionChange(prev, input.action) ? analysisToRecommendation(input, prev) : null
      return { input, instrumentId, prev, rec }
    }),
    ignored,
  }
}

export async function storeAssetAnalyses(
  userId: string,
  reportUuid: string,
  asOf: ISODate,
  items: (PreparedAnalysis & { recommendationId: string | null })[],
): Promise<number> {
  for (const x of items) {
    const a = x.input
    const values = {
      userId,
      instrumentId: x.instrumentId,
      aiReportId: reportUuid,
      asOf,
      kind: a.kind ?? null,
      depth: a.depth ?? 'NEWS',
      action: a.action,
      prevAction: x.prev,
      conviction: a.conviction === undefined ? null : String(Math.round(a.conviction * 10) / 10),
      headline: a.headline,
      riskLevel: a.risk_level ?? null,
      payload: a as Record<string, unknown>,
      sources: safeSources([...(a.sources ?? []), ...(a.news ?? []).map((n) => n.url ?? '')]),
    }
    await db
      .insert(aiAssetAnalyses)
      .values({ ...values, recommendationId: x.recommendationId })
      .onConflictDoUpdate({
        target: [aiAssetAnalyses.userId, aiAssetAnalyses.instrumentId, aiAssetAnalyses.asOf],
        set: { ...values, ...(x.recommendationId ? { recommendationId: x.recommendationId } : {}) },
      })
  }
  return items.length
}

/* ───────────────────────────── read models ───────────────────────────── */

export type AnalysisView = {
  id: string
  asOf: ISODate
  depth: ResearchDepth
  kind: AssetResearchKind | null
  action: AssetAction
  prevAction: AssetAction | null
  conviction: number | null
  headline: string
  riskLevel: RiskLevel | null
  news: NonNullable<AssetAnalysisInput['news']>
  topDown: AssetAnalysisInput['top_down'] | null
  fund: AssetAnalysisInput['fund'] | null
  composition: Composition | null
  risks: NonNullable<AssetAnalysisInput['risks']>
  thesisCheck: string | null
  rationale: string | null
  sources: string[]
  reportId: string
  recommendationId: string | null
}

function toAnalysisView(r: AnalysisRow): AnalysisView {
  const p = r.payload as AssetAnalysisInput
  return {
    id: r.id,
    asOf: r.asOf,
    depth: r.depth,
    kind: r.kind,
    action: r.action,
    prevAction: r.prevAction,
    conviction: r.conviction === null ? null : Number(r.conviction),
    headline: r.headline,
    riskLevel: r.riskLevel,
    news: p.news ?? [],
    topDown: p.top_down ?? null,
    fund: p.fund ?? null,
    composition: p.composition ?? null,
    risks: p.risks ?? [],
    thesisCheck: p.thesis_check ?? null,
    rationale: p.rationale ?? null,
    sources: r.sources,
    reportId: r.aiReportId,
    recommendationId: r.recommendationId,
  }
}

export type AssetRow = {
  instrumentId: string
  symbol: string
  name: string
  market: string
  kind: AssetResearchKind
  source: ResearchSource
  portfolios: { id: string; name: string }[]
  valueThb: number
  weightOfTotalPct: number
  latest: AnalysisView | null
  /** the latest FULL analysis (top-down / valuation) — may be older than `latest` */
  lastFull: AnalysisView | null
  /** the action changed in the latest analysis */
  changed: boolean
  openFollowUps: number
  /** "ขอให้ AI วิเคราะห์" is waiting for a run */
  requested: boolean
}

/** Rows of the /ai/assets table: every researchable holding / buy-plan instrument, analysed or not. */
export async function listAssetRows(userId: string): Promise<{ rows: AssetRow[]; asOf: ISODate | null; settings: ResearchSettings }> {
  const valuation = await getValuation(userId)
  const settings = await getResearchSettings(userId)
  const open = await listFollowUps(userId, { status: ['OPEN'] })
  const requestedIds = new Set(open.filter((f) => isNowRequest(f) && f.instrumentId).map((f) => f.instrumentId!))
  const universe = await researchUniverse(userId, valuation, settings.includeWatchlist, [...requestedIds])
  const ids = universe.map((u) => u.instrumentId)
  const { latest, lastFull } = await latestRows(userId, ids)
  const openBy = new Map<string, number>()
  for (const f of open) if (f.instrumentId) openBy.set(f.instrumentId, (openBy.get(f.instrumentId) ?? 0) + 1)
  const asOf = [...latest.values()].reduce<ISODate | null>((a, r) => (!a || r.asOf > a ? r.asOf : a), null)
  const rows = universe.map((u) => {
    const l = latest.get(u.instrumentId)
    const f = lastFull.get(u.instrumentId)
    return {
      instrumentId: u.instrumentId,
      symbol: u.symbol,
      name: u.name,
      market: u.market,
      kind: u.kind,
      source: u.source,
      portfolios: u.portfolios.map((p) => ({ id: p.id, name: p.name })),
      valueThb: r2(u.valueThb),
      weightOfTotalPct: r2(u.weightOfTotalPct),
      latest: l ? toAnalysisView(l) : null,
      lastFull: f ? toAnalysisView(f) : null,
      changed: !!l && l.prevAction !== null && l.prevAction !== l.action,
      openFollowUps: openBy.get(u.instrumentId) ?? 0,
      requested: requestedIds.has(u.instrumentId),
    }
  })
  return { rows, asOf, settings }
}

export type InstrumentAnalysis = {
  latest: AnalysisView | null
  /** inbox item of the recommendation the latest analysis raised — for the "decide" deep link */
  latestActionItemId: string | null
  lastFull: AnalysisView | null
  history: { asOf: ISODate; action: AssetAction; depth: ResearchDepth; headline: string }[]
  followUps: FollowUpView[]
  instruction: string | null
  ask: AskState
}

/**
 * AI-17: what the "ขอให้ AI วิเคราะห์" button should say.
 *   connection RUNNER = the on-this-machine runner reports in, so a request is picked up in minutes ·
 *   TOKEN = Claude is connected some other way, the request waits for its next run · NONE = not connected
 */
export type AskState = {
  /** stocks, ETFs and funds can be researched; cash-like instruments cannot */
  researchable: boolean
  state: 'IDLE' | 'QUEUED' | 'RUNNING'
  requestedAt: string | null
  connection: 'RUNNER' | 'TOKEN' | 'NONE'
}

/** Instrument page card: latest view, the FULL behind it, 30-day action history, follow-ups. */
export async function getInstrumentAnalysis(userId: string, instrumentId: string): Promise<InstrumentAnalysis> {
  const today = todayBkk()
  const [{ latest, lastFull }, history, followUps, settings, status, [ins]] = await Promise.all([
    latestRows(userId, [instrumentId]),
    db
      .select({ asOf: aiAssetAnalyses.asOf, action: aiAssetAnalyses.action, depth: aiAssetAnalyses.depth, headline: aiAssetAnalyses.headline })
      .from(aiAssetAnalyses)
      .where(and(eq(aiAssetAnalyses.userId, userId), eq(aiAssetAnalyses.instrumentId, instrumentId), gte(aiAssetAnalyses.asOf, addDays(today, -30))))
      .orderBy(desc(aiAssetAnalyses.asOf))
      .limit(31),
    listFollowUps(userId, { instrumentId, limit: 30 }),
    getResearchSettings(userId),
    getAiStatus(userId, today),
    db.select({ assetClass: instruments.assetClass, market: instruments.market }).from(instruments).where(eq(instruments.id, instrumentId)),
  ])
  const request = followUps.find((f) => f.status === 'OPEN' && isNowRequest(f)) ?? null
  const ask: AskState = {
    researchable: !!ins && researchKindOf(ins.assetClass, ins.market) !== null,
    state: !request ? 'IDLE' : status.running && status.running.startedAt >= request.createdAt ? 'RUNNING' : 'QUEUED',
    requestedAt: request?.createdAt ?? null,
    connection: status.runnerSeen ? 'RUNNER' : status.hasToken ? 'TOKEN' : 'NONE',
  }
  const l = latest.get(instrumentId)
  const f = lastFull.get(instrumentId)
  const [rec] = l?.recommendationId
    ? await db.select({ actionItemId: aiRecommendations.actionItemId }).from(aiRecommendations).where(eq(aiRecommendations.id, l.recommendationId))
    : []
  return {
    latest: l ? toAnalysisView(l) : null,
    latestActionItemId: rec?.actionItemId ?? null,
    lastFull: f ? toAnalysisView(f) : null,
    history,
    followUps: followUps.filter((x) => x.status === 'OPEN' || (x.resolvedAt && x.resolvedAt >= new Date(Date.now() - 30 * 86_400_000).toISOString())),
    instruction: settings.perInstrument[instrumentId] ?? null,
    ask,
  }
}

/** Latest analysis per instrument: action and date only (AI view chips, ./views). */
export async function getLatestAnalyses(userId: string, instrumentIds: string[]): Promise<Map<string, { action: AssetAction; asOf: ISODate }>> {
  const { latest } = await latestRows(userId, instrumentIds)
  return new Map([...latest].map(([id, r]) => [id, { action: r.action, asOf: r.asOf }]))
}

/** Latest action per instrument (chips in the holdings table). */
export async function getLatestActions(userId: string, instrumentIds: string[]): Promise<Map<string, { action: AssetAction; asOf: ISODate; changed: boolean }>> {
  const { latest } = await latestRows(userId, instrumentIds)
  return new Map([...latest].map(([id, r]) => [id, { action: r.action, asOf: r.asOf, changed: r.prevAction !== null && r.prevAction !== r.action }]))
}

/** ETF / fund look-through data: the newest composition Claude reported per instrument. */
export async function getLatestCompositions(userId: string, instrumentIds?: string[]): Promise<Map<string, Composition>> {
  const rows = await db
    .selectDistinctOn([aiAssetAnalyses.instrumentId], { instrumentId: aiAssetAnalyses.instrumentId, composition: sql<Composition>`${aiAssetAnalyses.payload} -> 'composition'` })
    .from(aiAssetAnalyses)
    .where(
      and(
        eq(aiAssetAnalyses.userId, userId),
        sql`jsonb_typeof(${aiAssetAnalyses.payload} -> 'composition') = 'object'`,
        instrumentIds?.length ? inArray(aiAssetAnalyses.instrumentId, instrumentIds) : undefined,
      ),
    )
    .orderBy(aiAssetAnalyses.instrumentId, desc(aiAssetAnalyses.asOf))
  return new Map(rows.filter((r) => r.composition).map((r) => [r.instrumentId, r.composition]))
}
