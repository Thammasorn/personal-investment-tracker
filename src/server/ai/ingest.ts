/**
 * AI-02/03/05/12, NOTE-08, TAX-06 (AI-driven part), BR-N3/N4 — report ingest.
 *
 * One validated §11 report becomes
 *   1. an `ai_reports` row (raw payload kept as received + parsed columns), idempotent on report_id
 *   2. one `ai_recommendations` row per recommendation + one Action Inbox card per *subject* (source AI,
 *      ./subject): a newer report refreshes the open card; HOLD / info advice makes no card; a rule card on
 *      the same subject gets the AI's view attached instead of a second card (./dedupe)
 *   3. a NOTE-08 note page "งานวิจัยจาก Claude / <YYYY-MM>" linked to the instruments / portfolios
 *   4. a notification "รายงานใหม่พร้อมแล้ว: N เรื่องควรพิจารณา"
 *   5. AI-15: `asset_analyses` → ai_asset_analyses (an action change → one more recommendation),
 *      `follow_ups` / `follow_up_results` → ai_follow_ups, `allocation_review.rotation_plan`
 *      NOW → recommendations, PREPARE → follow-ups. DAILY_ASSET_RESEARCH creates no note page and
 *      notifies only when an action changed.
 *   7. AI-18: `question_answers` (any report type) → the questions the owner left are answered and
 *      announced one by one. A QUESTION_ANSWERS report makes no note page (the owner keeps an answer
 *      with "เก็บเป็นโน้ต") and is only announced as a report when it also carries something to decide.
 *   6. GOAL-10: `goal_reviews` (GOAL_PLAN_REVIEW) — each goal's open "ขอ AI ช่วยปรับพอร์ต" request is
 *      closed, the note page is linked to the goal, recommendations with `target.goal_ref` point at
 *      the goal page; the goal page reads the review back from the payload and re-simulates it.
 * Posting the same report_id again returns the stored report and creates nothing (a missing note
 * page from an earlier partial failure is repaired).
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiRecommendations, aiReports, buckets, instruments } from '@/db/schema'
import {
  REPORT_TYPE_LABEL,
  actionKindFor,
  actionableCount,
  buildReportMarkdown,
  normaliseConfidence,
  parseAiReport,
  portfolioRefs,
  primarySymbol,
  recBody,
  recSymbols,
  recTitle,
  safeSources,
  severityFor,
  type AiRecommendationInput,
  type AiReportInput,
} from '@/domain/ai-report'
import { rotationToFollowUp, rotationToRecommendation, type FollowUpInput } from '@/domain/ai-research'
import { todayBkk, type ISODate } from '@/domain/dates'
import type { NoteLinkEntity } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { resolveActions } from '@/server/core/inbox'
import { notify } from '@/server/core/notify'
import { getLatestPrices } from '@/server/core/prices'
import { computeValuation, type Valuation } from '@/server/core/valuation'
import { applyAiWatchlistSignals } from '@/server/watch/ai-contract'
import { aiViewOf, attachAiView, findRuleTwin, reconcileAiActions, upsertAiRecAction } from './dedupe'
import { applyFollowUps, type ApplyFollowUpsResult } from './followups'
import { AI_REC_PREFIX, recDedupeKey, recNeedsCard, type RecSubjectInput } from './subject'
import { applyQuestionAnswers, notifyAnswers, type ApplyAnswersResult } from './questions'
import { reportTitle } from './report-title'
import { prepareAssetAnalyses, storeAssetAnalyses, type PreparedAnalysis } from './research'

export type IngestResult = {
  status: 'created' | 'duplicate'
  /** internal id (use in /ai/<id>) */
  id: string
  reportId: string
  recommendations: number
  actionItemIds: string[]
  notePageId: string | null
  url: string
  /** AI-14: result of applying `watchlist_signals` to the buy plans */
  watchlist: { applied: number; ignored: { symbol: string; reason: string }[] }
  /** AI-15: stored per-instrument analyses, how many changed action, unknown symbols */
  assets: { stored: number; changed: number; ignored: { symbol: string; reason: string }[] }
  /** AI-15: follow-ups created / resolved */
  followUps: ApplyFollowUpsResult
  /** GOAL-10: goal reviews matched to a goal (by its id), and the ones that were not */
  goalReviews: { applied: number; ignored: { goal_ref: string; reason: string }[] }
  /** AI-18: questions this report answered, and answers that named no open question */
  questions: { answered: number; ignored: ApplyAnswersResult['ignored'] }
}

type InstrumentRow = Pick<typeof instruments.$inferSelect, 'id' | 'symbol' | 'market' | 'currency' | 'fundType' | 'taxEligible'>

export { reportTitle }

/** Resolves symbols / portfolio refs / bucket refs used in a report to the user's records. */
async function buildResolver(userId: string, report: AiReportInput, valuation: Valuation) {
  const refs = portfolioRefs(valuation.portfolios)
  const byRef = new Map<string, string>()
  for (const p of valuation.portfolios) {
    byRef.set(p.id, p.id)
    byRef.set(refs.get(p.id)!, p.id)
  }
  const portfolioName = new Map(valuation.portfolios.map((p) => [p.id, p.name]))

  // symbols mentioned anywhere in the report
  const wanted = new Set<string>()
  for (const r of report.recommendations ?? []) for (const s of recSymbols(r)) wanted.add(s.toUpperCase())
  for (const h of report.holding_findings ?? []) wanted.add(h.symbol.toUpperCase())
  for (const a of report.asset_analyses ?? []) {
    wanted.add(a.symbol.toUpperCase())
    if (a.switch_to) wanted.add(a.switch_to.toUpperCase())
  }
  for (const f of report.follow_ups ?? []) if (f.symbol) wanted.add(f.symbol.toUpperCase())
  for (const r of report.allocation_review?.rotation_plan ?? []) {
    if (r.from?.symbol) wanted.add(r.from.symbol.toUpperCase())
    if (r.to?.symbol) wanted.add(r.to.symbol.toUpperCase())
  }

  const held = new Map<string, InstrumentRow>()
  for (const p of valuation.portfolios) {
    for (const h of p.holdings) {
      held.set(h.symbol.toUpperCase(), {
        id: h.instrumentId,
        symbol: h.symbol,
        market: h.market,
        currency: h.currency,
        fundType: h.fundType,
        taxEligible: h.taxEligible,
      })
    }
  }
  const missing = [...wanted].filter((s) => !held.has(s))
  const found = missing.length
    ? await db
        .select({
          id: instruments.id,
          symbol: instruments.symbol,
          market: instruments.market,
          currency: instruments.currency,
          fundType: instruments.fundType,
          taxEligible: instruments.taxEligible,
        })
        .from(instruments)
        .where(inArray(sql`upper(${instruments.symbol})`, missing))
    : []
  const other = new Map<string, InstrumentRow[]>()
  for (const f of found) {
    const k = f.symbol.toUpperCase()
    other.set(k, [...(other.get(k) ?? []), f])
  }

  const instrument = (symbol: string | null | undefined, market?: string | null): InstrumentRow | null => {
    if (!symbol) return null
    const k = symbol.trim().toUpperCase()
    const h = held.get(k)
    if (h && (!market || h.market === market.toUpperCase())) return h
    const list = other.get(k) ?? []
    return list.find((x) => !market || x.market === market.toUpperCase()) ?? h ?? list[0] ?? null
  }

  /** the portfolio holding most of an instrument */
  const holderOf = (instrumentId: string): string | null => {
    let best: { id: string; v: number } | null = null
    for (const p of valuation.portfolios) {
      for (const h of p.holdings) if (h.instrumentId === instrumentId && (!best || h.valueThb > best.v)) best = { id: p.id, v: h.valueThb }
    }
    return best?.id ?? null
  }

  const bucketRows = await db
    .select({ id: buckets.id, name: buckets.name, portfolioId: buckets.portfolioId })
    .from(buckets)
    .where(and(eq(buckets.userId, userId), sql`${buckets.archivedAt} is null`))
    .orderBy(asc(buckets.dueDate))
  let bucketOrder: string[] = []
  try {
    const mod = await import('@/server/buckets')
    bucketOrder = (await mod.getBucketSummaries(userId)).filter((b) => !b.archived).map((b) => b.id)
  } catch {
    bucketOrder = bucketRows.map((b) => b.id)
  }
  const bucket = (ref: string | null | undefined) => {
    if (!ref) return null
    const m = /^bucket-(\d+)$/i.exec(ref.trim())
    const id = m ? bucketOrder[Number(m[1]) - 1] : ref.trim()
    return bucketRows.find((b) => b.id === id) ?? bucketRows.find((b) => b.name === ref.trim()) ?? null
  }

  return {
    portfolio: (ref: string | null | undefined) => (ref ? (byRef.get(ref.trim()) ?? null) : null),
    portfolioName: (id: string | null) => (id ? (portfolioName.get(id) ?? null) : null),
    instrument,
    holderOf,
    bucket,
    bucketByPortfolio: (portfolioId: string) => bucketRows.find((b) => b.portfolioId === portfolioId) ?? null,
  }
}

type Resolver = Awaited<ReturnType<typeof buildResolver>>

type ResolvedRec = {
  rec: AiRecommendationInput
  instrument: InstrumentRow | null
  from: InstrumentRow | null
  to: InstrumentRow | null
  portfolioId: string | null
  bucket: { id: string; name: string; portfolioId: string | null } | null
  sameFundType: boolean | null
}

function resolveRec(rec: AiRecommendationInput, rs: Resolver): ResolvedRec {
  const t = rec.target ?? {}
  const market = t.market ?? null
  const from = rec.kind === 'SWITCH_FUND' ? rs.instrument(t.from ?? t.symbol, market) : null
  const to = rec.kind === 'SWITCH_FUND' ? rs.instrument(t.to, market) : null
  const instrument = from ?? rs.instrument(primarySymbol(rec), market)
  let bucket = rs.bucket(t.bucket_ref)
  let portfolioId = rs.portfolio(t.portfolio_ref)
  if (!bucket && rec.kind === 'MOVE_BUCKET_TO_SAFE' && portfolioId) bucket = rs.bucketByPortfolio(portfolioId)
  if (bucket && !portfolioId) portfolioId = bucket.portfolioId
  if (!portfolioId && instrument) portfolioId = rs.holderOf(instrument.id)
  const sameFundType =
    from && to ? !!(from.taxEligible && to.taxEligible && from.fundType && from.fundType === to.fundType) : null
  return { rec, instrument, from, to, portfolioId, bucket, sameFundType }
}

/** A NOW rotation between two tax funds of the same type is a switch (keeps the tax lots), not a sell + buy. */
function upgradeRotation(rec: AiRecommendationInput, rs: Resolver): AiRecommendationInput {
  const legs = rec.target?.trades ?? []
  if (rec.kind !== 'REBALANCE' || legs.length !== 2) return rec
  const a = rs.instrument(legs[0]!.symbol)
  const b = rs.instrument(legs[1]!.symbol)
  if (!a || !b || !a.taxEligible || !b.taxEligible || !a.fundType || a.fundType !== b.fundType) return rec
  return { ...rec, kind: 'SWITCH_FUND', target: { from: a.symbol, to: b.symbol, market: a.market, amount_thb: rec.target?.amount_thb, portfolio_ref: rec.target?.portfolio_ref } }
}

function payloadFor(x: ResolvedRec, recId: string, reportUuid: string): Record<string, unknown> {
  const { rec } = x
  const t = rec.target ?? {}
  const payload: Record<string, unknown> = {
    recommendationId: recId,
    reportUuid,
    rationale: rec.rationale ?? null,
    risks: rec.risks ?? null,
    confidence: normaliseConfidence(rec.confidence),
    sources: safeSources(rec.sources),
    target: t,
  }
  if (t.amount_thb !== undefined) payload.amountThb = t.amount_thb
  if (rec.kind === 'SWITCH_FUND') {
    payload.fromSymbol = x.from?.symbol ?? t.from ?? null
    payload.toSymbol = x.to?.symbol ?? t.to ?? null
    payload.fundType = x.from?.fundType ?? null
    payload.sameFundType = x.sameFundType
    payload.trades = [
      { side: 'SWITCH_OUT', symbol: payload.fromSymbol, amountThb: t.amount_thb ?? null },
      { side: 'SWITCH_IN', symbol: payload.toSymbol, amountThb: t.amount_thb ?? null },
    ]
  } else if (t.trades?.length) {
    payload.trades = t.trades.map((l) => ({ side: l.side ?? null, symbol: l.symbol, amountThb: l.amount_thb ?? null, units: l.units ?? null }))
  }
  if (x.bucket) payload.bucketName = x.bucket.name
  return payload
}

async function createNote(
  userId: string,
  row: typeof aiReports.$inferSelect,
  report: AiReportInput,
  resolved: { instrumentIds: string[]; portfolioIds: string[]; goalIds?: string[]; recTitles: string[]; portfolioLabel: (ref: string) => string | null },
): Promise<string | null> {
  try {
    const notes = await import('@/server/notes')
    const month = (row.periodEnd ?? todayBkk(row.receivedAt)).slice(0, 7)
    const root = await notes.ensureSystemFolder(userId, 'AI_ROOT', { title: 'งานวิจัยจาก Claude', icon: '🤖' })
    const folder = await notes.ensureSystemFolder(userId, `AI_MONTH:${month}`, { title: month, icon: '🗓️', parentId: root })
    const links: { entityType: NoteLinkEntity; entityId: string }[] = [
      { entityType: 'AI_REPORT', entityId: row.id },
      ...resolved.instrumentIds.map((id) => ({ entityType: 'INSTRUMENT' as const, entityId: id })),
      ...resolved.portfolioIds.map((id) => ({ entityType: 'PORTFOLIO' as const, entityId: id })),
      ...(resolved.goalIds ?? []).map((id) => ({ entityType: 'GOAL' as const, entityId: id })),
    ]
    const page = await notes.createNotePage(userId, {
      parentId: folder,
      type: 'AI_RESEARCH',
      title: reportTitle(row.type, row.periodStart, row.periodEnd, todayBkk(row.receivedAt)),
      icon: '🤖',
      markdown: buildReportMarkdown(report, {
        reportHref: routes.aiReport(row.id),
        portfolioLabel: resolved.portfolioLabel,
        recTitles: resolved.recTitles,
      }),
      links,
      aiReportId: row.id,
      lastEditedBy: 'AI',
    })
    await db.update(aiReports).set({ notePageId: page.id }).where(eq(aiReports.id, row.id))
    return page.id
  } catch (e) {
    console.error('[ai/ingest] note page failed', e)
    return null
  }
}

/** Stores a validated report. `raw` is the body exactly as received (BR-N3). */
export async function ingestReport(
  userId: string,
  report: AiReportInput,
  raw: Record<string, unknown>,
  opts: { valuation?: Valuation; notify?: boolean } = {},
): Promise<IngestResult> {
  const [inserted] = await db
    .insert(aiReports)
    .values({
      userId,
      reportId: report.report_id,
      type: report.type,
      periodStart: report.period?.start ?? null,
      periodEnd: report.period?.end ?? null,
      generatedAt: parseTimestamp(report.generated_at),
      summary: report.summary,
      marketContext: report.market_context ?? null,
      bodyMarkdown: report.body_markdown ?? null,
      payload: raw,
    })
    .onConflictDoNothing()
    .returning()

  if (!inserted) return duplicate(userId, report)

  const valuation = opts.valuation ?? (await computeValuation(userId))
  const rs = await buildResolver(userId, report, valuation)
  const asOf: ISODate = report.period?.end ?? todayBkk()
  const isDaily = report.type === 'DAILY_ASSET_RESEARCH'
  const isAnswers = report.type === 'QUESTION_ANSWERS'

  // AI-15: analyses whose action changed add a recommendation; NOW rotations too
  const recInputs: AiRecommendationInput[] = [...(report.recommendations ?? [])]
  let assets: { items: PreparedAnalysis[]; ignored: { symbol: string; reason: string }[] } = { items: [], ignored: [] }
  if (report.asset_analyses?.length) {
    assets = await prepareAssetAnalyses(userId, report.asset_analyses, asOf, (sym, market) => rs.instrument(sym, market))
  }
  const recIndexOfAsset = new Map<number, number>()
  assets.items.forEach((a, i) => {
    if (!a.rec) return
    recIndexOfAsset.set(i, recInputs.length)
    recInputs.push(a.rec)
  })
  const prepareFollowUps: FollowUpInput[] = []
  for (const [i, r] of (report.allocation_review?.rotation_plan ?? []).entries()) {
    if (r.priority === 'NOW') {
      const rec = rotationToRecommendation(r)
      // rotation_index links the inbox item back to its plan row (/ai/portfolio)
      if (rec) {
        const up = upgradeRotation(rec, rs)
        recInputs.push({ ...up, target: { ...up.target, rotation_index: i } })
      }
    } else prepareFollowUps.push(rotationToFollowUp(r, todayBkk()))
  }
  const recs = recInputs.map((r) => resolveRec(r, rs))

  // GOAL-10: which goals the report is about
  const goalRefs = [...(report.goal_reviews ?? []).map((r) => r.goal_ref), ...recInputs.map((r) => r.target?.goal_ref).filter((v): v is string => !!v)]
  const goalIdOf = goalRefs.length ? await (await import('@/server/goals')).resolveGoalRefs(userId, [...new Set(goalRefs)], valuation) : new Map<string, string>()
  const goalReviews: IngestResult['goalReviews'] = { applied: 0, ignored: [] }
  const reviewedGoals: { goalId: string; summary: string }[] = []
  for (const r of report.goal_reviews ?? []) {
    const id = goalIdOf.get(r.goal_ref)
    if (id && id === r.goal_ref) {
      goalReviews.applied++
      reviewedGoals.push({ goalId: id, summary: r.summary })
    } else goalReviews.ignored.push({ goal_ref: r.goal_ref, reason: id ? 'ใช้ goal.id (uuid) จาก goal-context เป็น goal_ref' : 'ไม่พบเป้าหมายนี้' })
  }

  const instrumentIds = [...new Set(recs.flatMap((x) => [x.instrument?.id, x.to?.id]).filter((v): v is string => !!v))]
  const prices = await getLatestPrices(instrumentIds)

  const actionItemIds: string[] = []
  const recIds: string[] = []
  const recTitles: string[] = []
  for (let i = 0; i < recs.length; i++) {
    const x = recs[i]!
    const { rec } = x
    const conf = normaliseConfidence(rec.confidence)
    const price = x.instrument ? prices.get(x.instrument.id) : undefined
    const [recRow] = await db
      .insert(aiRecommendations)
      .values({
        aiReportId: inserted.id,
        position: i,
        kind: rec.kind,
        severity: severityFor(rec),
        target: { ...(rec.target ?? {}), ...(rec.target?.goal_ref && goalIdOf.get(rec.target.goal_ref) ? { goal_id: goalIdOf.get(rec.target.goal_ref) } : {}) } as Record<string, unknown>,
        rationale: rec.rationale ?? null,
        risks: rec.risks ?? null,
        confidence: conf === null ? null : String(conf),
        sources: safeSources(rec.sources),
        instrumentId: x.instrument?.id ?? null,
        priceAtRec: price ? price.close.toFixed(6) : null,
      })
      .returning({ id: aiRecommendations.id })
    recIds.push(recRow!.id)

    const title = recTitle(rec, {
      symbol: x.instrument?.symbol,
      from: x.from?.symbol,
      to: x.to?.symbol,
      portfolio: rs.portfolioName(x.portfolioId),
      bucket: x.bucket?.name,
    })
    recTitles.push(title)
    const goalId = rec.target?.goal_ref ? goalIdOf.get(rec.target.goal_ref) : undefined
    const href = goalId ? `${routes.goal(goalId)}#ai` : isDaily && x.instrument ? routes.instrument(x.instrument.id) : `${routes.aiReport(inserted.id)}#rec-${i + 1}`
    const subject: RecSubjectInput = {
      kind: rec.kind,
      instrumentId: x.instrument?.id ?? null,
      symbol: primarySymbol(rec),
      fromSymbol: x.from?.symbol ?? rec.target?.from ?? null,
      toSymbol: x.to?.symbol ?? rec.target?.to ?? null,
      portfolioId: x.portfolioId,
      bucketId: x.bucket?.id ?? null,
      goalId: goalId ?? null,
    }

    // HOLD / information only: stays in the report, no to-do card. A newer "hold" retires an
    // older open "trim / add" card on the same instrument.
    if (!recNeedsCard(rec.kind, severityFor(rec))) {
      if (rec.kind === 'HOLD' && x.instrument) await resolveActions(userId, `${AI_REC_PREFIX}trade:${x.instrument.id}`, [])
      continue
    }

    // a rule card already covers this subject → attach the AI's view to it instead of a second card
    const twin = await findRuleTwin(userId, subject)
    if (twin) {
      await attachAiView(userId, twin.id, aiViewOf({ id: recRow!.id, kind: rec.kind, rationale: rec.rationale ?? null }, title, inserted.id, href))
      await db.update(aiRecommendations).set({ actionItemId: twin.id }).where(eq(aiRecommendations.id, recRow!.id))
      actionItemIds.push(twin.id)
      continue
    }

    // one card per subject: a newer report refreshes the open card (history stays in the reports)
    const action = await upsertAiRecAction(userId, {
      source: 'AI',
      kind: actionKindFor(rec.kind),
      severity: severityFor(rec),
      title,
      body: recBody(rec, { sameFundType: x.sameFundType, fundType: x.from?.fundType }),
      ref: {
        aiReportId: inserted.id,
        recommendationId: recRow!.id,
        instrumentId: x.instrument?.id,
        portfolioId: x.portfolioId ?? undefined,
        bucketId: x.bucket?.id,
        goalId,
        href,
      },
      payload: payloadFor(x, recRow!.id, inserted.id),
      dedupeKey: recDedupeKey(subject, recRow!.id),
      notify: false,
    })
    await db.update(aiRecommendations).set({ actionItemId: action.id }).where(eq(aiRecommendations.id, recRow!.id))
    actionItemIds.push(action.id)
  }
  // clean up duplicates left by earlier versions (idempotent)
  await reconcileAiActions(userId, { valuation })

  if (assets.items.length) {
    await storeAssetAnalyses(
      userId,
      inserted.id,
      asOf,
      assets.items.map((a, i) => ({ ...a, recommendationId: recIndexOfAsset.has(i) ? (recIds[recIndexOfAsset.get(i)!] ?? null) : null })),
    )
  }

  // GOAL-10: the review answers the user's request for that goal (before follow_up_results, which may name it too)
  for (const g of reviewedGoals) {
    const closed = await (await import('./followups')).closeGoalRequests(userId, g.goalId, inserted.id, g.summary)
    if (closed > 0 && opts.notify !== false) {
      await notify(userId, {
        kind: 'AI_REPORT_NEW',
        severity: 'NORMAL',
        title: 'AI เสนอแผนปรับพอร์ตให้ถึงเป้าหมายแล้ว',
        body: g.summary.slice(0, 300),
        href: `${routes.goal(g.goalId)}#ai`,
      })
    }
  }

  let followUps: ApplyFollowUpsResult = { created: 0, resolved: 0, ignored: [] }
  if (report.follow_ups?.length || report.follow_up_results?.length || prepareFollowUps.length) {
    followUps = await applyFollowUps(
      userId,
      inserted.id,
      { followUps: [...(report.follow_ups ?? []), ...prepareFollowUps], results: report.follow_up_results },
      (sym, market) => (sym ? rs.instrument(sym, market) : null),
    )
  }

  // AI-17: the user asked for these just now — say that the answer is in
  for (const a of followUps.answered ?? []) {
    await notify(userId, {
      kind: 'AI_REPORT_NEW',
      severity: 'NORMAL',
      title: 'AI วิเคราะห์ตามที่คุณขอเสร็จแล้ว',
      body: a.result?.slice(0, 300) ?? '',
      href: a.instrumentId ? routes.instrument(a.instrumentId) : routes.aiReport(inserted.id),
    })
  }

  // AI-18: answers to the questions the owner left — each one is announced where it was asked
  let questions: IngestResult['questions'] = { answered: 0, ignored: [] }
  if (report.question_answers?.length) {
    const applied = await applyQuestionAnswers(userId, inserted.id, report.question_answers)
    questions = { answered: applied.answered.length, ignored: applied.ignored }
    if (opts.notify !== false) await notifyAnswers(userId, applied.answered)
  }

  // NOTE-08 page — linked to every instrument / portfolio the report mentions (not for the daily run: one page a day is noise;
  // not for answers either: they live in their threads)
  const noteInstruments = new Set(instrumentIds)
  for (const h of report.holding_findings ?? []) {
    const ins = rs.instrument(h.symbol, h.market)
    if (ins) noteInstruments.add(ins.id)
  }
  const notePortfolios = new Set(recs.map((x) => x.portfolioId).filter((v): v is string => !!v))
  for (const f of report.portfolio_findings ?? []) {
    const id = rs.portfolio(f.portfolio_ref)
    if (id) notePortfolios.add(id)
  }
  const notePageId = isDaily || isAnswers
    ? null
    : await createNote(userId, inserted, report, {
        instrumentIds: [...noteInstruments],
        portfolioIds: [...notePortfolios],
        goalIds: [...new Set([...reviewedGoals.map((g) => g.goalId), ...goalIdOf.values()])],
        recTitles,
        portfolioLabel: (ref) => rs.portfolioName(rs.portfolio(ref)),
      })

  // AI-14 / WATCH-10: Claude's verdicts on buy-plan AI_CHECK conditions (WATCH module contract)
  let watchlist: IngestResult['watchlist'] = { applied: 0, ignored: [] }
  if (report.watchlist_signals?.length) {
    try {
      watchlist = await applyAiWatchlistSignals(
        userId,
        inserted.id,
        report.watchlist_signals.map((w) => ({
          symbol: w.symbol,
          market: w.market,
          condition_id: w.condition_id ?? null,
          met: w.met,
          value: w.value ?? null,
          note: w.note ?? null,
          sources: safeSources(w.sources),
        })),
      )
    } catch (e) {
      console.error('[ai/ingest] watchlist signals failed', e)
      watchlist = { applied: 0, ignored: report.watchlist_signals.map((w) => ({ symbol: w.symbol, reason: 'watchlist unavailable' })) }
    }
  }

  const changed = recIndexOfAsset.size
  if (opts.notify !== false && isDaily) {
    if (changed > 0) {
      await notify(userId, {
        kind: 'AI_REPORT_NEW',
        severity: 'NORMAL',
        title: `AI ไล่ดูวันนี้: ${changed} ตัวเปลี่ยนคำแนะนำ`,
        body: report.summary[0]?.slice(0, 300) ?? '',
        href: routes.aiAssets(),
      })
    }
  } else if (opts.notify !== false && !(isAnswers && actionableCount(recInputs) === 0)) {
    const n = actionableCount(recInputs)
    await notify(userId, {
      kind: 'AI_REPORT_NEW',
      severity: 'NORMAL',
      title: n > 0 ? `รายงานใหม่พร้อมแล้ว: ${n} เรื่องควรพิจารณา` : 'รายงานใหม่พร้อมแล้ว',
      body: `${REPORT_TYPE_LABEL[report.type].th} — ${report.summary[0] ?? ''}`.slice(0, 300),
      href: routes.aiReport(inserted.id),
    })
  }

  return {
    status: 'created',
    id: inserted.id,
    reportId: inserted.reportId,
    recommendations: recs.length,
    actionItemIds,
    notePageId,
    url: routes.aiReport(inserted.id),
    watchlist,
    assets: { stored: assets.items.length, changed, ignored: assets.ignored },
    followUps,
    goalReviews,
    questions,
  }
}

async function duplicate(userId: string, report: AiReportInput): Promise<IngestResult> {
  const [row] = await db
    .select()
    .from(aiReports)
    .where(and(eq(aiReports.userId, userId), eq(aiReports.reportId, report.report_id)))
  if (!row) throw new Error('report vanished during ingest')
  const recs = await db
    .select({ actionItemId: aiRecommendations.actionItemId })
    .from(aiRecommendations)
    .where(eq(aiRecommendations.aiReportId, row.id))
    .orderBy(asc(aiRecommendations.position))
  let notePageId = row.notePageId
  if (!notePageId && row.type !== 'DAILY_ASSET_RESEARCH' && row.type !== 'QUESTION_ANSWERS') {
    // repair a page that failed to be created the first time (createNotePage is idempotent per report)
    const stored = row.payload
    const parsed = parseAiReport(stored)
    if (parsed.ok) notePageId = await createNote(userId, row, parsed.data, { instrumentIds: [], portfolioIds: [], recTitles: [], portfolioLabel: () => null })
  }
  return {
    status: 'duplicate',
    id: row.id,
    reportId: row.reportId,
    recommendations: recs.length,
    actionItemIds: recs.map((r) => r.actionItemId).filter((v): v is string => !!v),
    notePageId,
    url: routes.aiReport(row.id),
    watchlist: { applied: 0, ignored: [] },
    assets: { stored: 0, changed: 0, ignored: [] },
    followUps: { created: 0, resolved: 0, ignored: [] },
    goalReviews: { applied: 0, ignored: [] },
    questions: { answered: 0, ignored: [] },
  }
}

function parseTimestamp(s: string | undefined): Date | null {
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}
