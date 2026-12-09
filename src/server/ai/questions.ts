/**
 * AI-18 (proposed) — questions left for the AI ("ถาม AI เรื่องนี้").
 *
 *   askQuestion / cancelQuestion        the owner leaves a question, opinion or request on an AI screen
 *   getAskPanel / listAllThreads        read models: the threads of one place / of everything
 *   buildQuestionsForAi                 GET /api/ai/questions — the open ones with the facts of the place
 *                                       they were asked from, so a run does not re-read the whole portfolio
 *   applyQuestionAnswers                a report's `question_answers` (or the MCP tool) → ANSWERED
 *   notifyAnswers                       "AI ตอบคำถามของคุณแล้ว" with a link back to where it was asked
 *   expireQuestions                     daily: open for 14 days without an answer → EXPIRED
 *   saveAnswerAsNote                    a thread becomes a note page linked to its instrument / portfolio / goal
 *
 * Every run answers what is open (at most MAX_QUESTIONS_PER_RUN, urgent first); only NOW questions
 * start a run of their own (`countUrgentQuestions`, polled by the on-demand runner).
 */
import { and, asc, count, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { actionItems, aiQuestions, aiRecommendations, aiReports, buckets, goals, instruments, portfolios, user } from '@/db/schema'
import {
  MAX_OPEN_QUESTIONS,
  MAX_QUESTIONS_PER_RUN,
  MAX_URGENT_SERVES,
  QUESTION_EXPIRE_DAYS,
  QUESTION_MAX_CHARS,
  QUESTION_MIN_CHARS,
  THREAD_TURNS_FOR_AI,
  answerLead,
  answerNoteMarkdown,
  buildThreads,
  pickForRun,
  questionTitle,
  scopeNeedsId,
  type QuestionAnswerInput,
  type Thread,
} from '@/domain/ai-questions'
import { safeSources, scrubText, type AiSnapshot } from '@/domain/ai-report'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import type { AiQuestionScope, AiQuestionStatus, AiQuestionUrgency, NoteLinkEntity } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { notify } from '@/server/core/notify'
import type { Valuation } from '@/server/core/valuation'
import { invalid, notFound } from '../errors'
import { reportTitle } from './report-title'
import { getInstrumentAnalysis } from './research'
import { buildSnapshot } from './snapshot'
import { getAiStatus } from './status'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** the panel of one place shows this many threads; the rest are on /ai/questions */
const PANEL_THREADS = 4
const ANCHOR = '#ask-ai'

export type QuestionScopeRef = { type: AiQuestionScope; id: string | null }

export type QuestionView = {
  id: string
  parentId: string | null
  scope: QuestionScopeRef
  body: string
  urgency: AiQuestionUrgency
  status: AiQuestionStatus
  answer: string | null
  detailMarkdown: string | null
  sources: string[]
  answerReportId: string | null
  notePageId: string | null
  createdAt: string
  answeredAt: string | null
  /** the owner has seen the answer */
  seen: boolean
}

/** A scope with what the user calls it (symbol, portfolio / goal name, report title) and the page it lives on. */
export type ScopeInfo = QuestionScopeRef & { label: string | null; href: string }

export type QuestionThread = Thread<QuestionView> & { scope: ScopeInfo }

/** RUNNER = the on-this-machine runner answers within minutes · TOKEN = waits for Claude's next run · NONE = not connected */
export type AskConnection = 'RUNNER' | 'TOKEN' | 'NONE'

export type AskPanelData = {
  scope: QuestionScopeRef
  threads: QuestionThread[]
  /** older threads of this place that are not listed */
  hidden: number
  connection: AskConnection
  /** start of the Claude run in progress, if any — an open question older than this is being answered */
  runningSince: string | null
}

type Row = typeof aiQuestions.$inferSelect

function toView(r: Row): QuestionView {
  return {
    id: r.id,
    parentId: r.parentId,
    scope: { type: r.scopeType, id: r.scopeId },
    body: r.body,
    urgency: r.urgency,
    status: r.status,
    answer: r.answer,
    detailMarkdown: r.detailMarkdown,
    sources: r.sources,
    answerReportId: r.answerReportId,
    notePageId: r.notePageId,
    createdAt: r.createdAt.toISOString(),
    answeredAt: r.answeredAt?.toISOString() ?? null,
    seen: r.seenAt !== null,
  }
}

/* ───────────────────────────── scopes ───────────────────────────── */

export const scopeKey = (s: QuestionScopeRef) => `${s.type}:${s.id ?? ''}`
const keyOf = scopeKey

export function scopeHref(s: QuestionScopeRef): string {
  switch (s.type) {
    case 'INSTRUMENT':
      return s.id ? routes.instrument(s.id) + ANCHOR : routes.aiAssets()
    case 'ALLOCATION':
      return routes.aiPortfolio() + ANCHOR
    case 'PORTFOLIO':
      return routes.aiPortfolio(s.id ?? undefined) + ANCHOR
    case 'GOAL':
      return s.id ? routes.goal(s.id) + ANCHOR : routes.goals()
    case 'TAX':
      return routes.tax() + ANCHOR
    case 'BUCKET':
      return s.id ? routes.bucket(s.id) + ANCHOR : routes.buckets()
    case 'IDEAS':
      return routes.ideas() + ANCHOR
    case 'REPORT':
      return s.id ? routes.aiReport(s.id) + ANCHOR : routes.ai()
    case 'ACTION':
      return routes.inbox(s.id ?? undefined)
    case 'GENERAL':
      return routes.aiQuestions()
  }
}

/** Names of the records the scopes point at (one query per kind). A record that is gone has no label. */
export async function scopeLabels(userId: string, refs: QuestionScopeRef[]): Promise<Map<string, string>> {
  const ids = (type: AiQuestionScope) => [...new Set(refs.filter((r) => r.type === type && r.id).map((r) => r.id!))]
  const out = new Map<string, string>()
  const [ins, pfs, gs, bs, reps, acts] = await Promise.all([
    ids('INSTRUMENT').length ? db.select({ id: instruments.id, label: instruments.symbol }).from(instruments).where(inArray(instruments.id, ids('INSTRUMENT'))) : [],
    ids('PORTFOLIO').length ? db.select({ id: portfolios.id, label: portfolios.name }).from(portfolios).where(and(eq(portfolios.userId, userId), inArray(portfolios.id, ids('PORTFOLIO')))) : [],
    ids('GOAL').length ? db.select({ id: goals.id, label: goals.name }).from(goals).where(and(eq(goals.userId, userId), inArray(goals.id, ids('GOAL')))) : [],
    ids('BUCKET').length ? db.select({ id: buckets.id, label: buckets.name }).from(buckets).where(and(eq(buckets.userId, userId), inArray(buckets.id, ids('BUCKET')))) : [],
    ids('REPORT').length ? db.select().from(aiReports).where(and(eq(aiReports.userId, userId), inArray(aiReports.id, ids('REPORT')))) : [],
    ids('ACTION').length ? db.select({ id: actionItems.id, label: actionItems.title }).from(actionItems).where(and(eq(actionItems.userId, userId), inArray(actionItems.id, ids('ACTION')))) : [],
  ])
  for (const r of ins) out.set(`INSTRUMENT:${r.id}`, r.label)
  for (const r of pfs) out.set(`PORTFOLIO:${r.id}`, r.label)
  for (const r of gs) out.set(`GOAL:${r.id}`, r.label)
  for (const r of bs) out.set(`BUCKET:${r.id}`, r.label)
  for (const r of reps) out.set(`REPORT:${r.id}`, reportTitle(r.type, r.periodStart, r.periodEnd, todayBkk(r.receivedAt)))
  for (const r of acts) out.set(`ACTION:${r.id}`, r.label)
  return out
}

/** The scope must point at something of this user (instruments are shared reference data). */
async function assertScope(userId: string, scope: QuestionScopeRef): Promise<QuestionScopeRef> {
  if (!scopeNeedsId(scope.type)) return { type: scope.type, id: null }
  if (!scope.id || !UUID.test(scope.id)) throw invalid('ไม่รู้ว่าถามเรื่องอะไร — เปิดหน้านั้นใหม่แล้วลองอีกครั้ง')
  const labels = await scopeLabels(userId, [scope])
  if (!labels.has(keyOf(scope))) throw notFound('ไม่พบเรื่องที่ถามถึงแล้ว (อาจถูกลบไป)')
  return scope
}

/* ───────────────────────────── the owner's side ───────────────────────────── */

export async function askQuestion(
  userId: string,
  input: { scope: QuestionScopeRef; body: string; urgency?: AiQuestionUrgency; parentId?: string | null },
): Promise<QuestionView> {
  const body = input.body.trim()
  if (body.length < QUESTION_MIN_CHARS) throw invalid('พิมพ์สิ่งที่อยากให้ AI ช่วยดู', { body: 'พิมพ์คำถามสั้น ๆ' })
  if (body.length > QUESTION_MAX_CHARS) throw invalid(`ยาวได้ไม่เกิน ${QUESTION_MAX_CHARS} ตัวอักษร`, { body: 'ยาวเกินไป' })

  let scope = input.scope
  let rootId: string | null = null
  if (input.parentId) {
    const [parent] = await db.select().from(aiQuestions).where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.id, input.parentId)))
    if (!parent) throw notFound('ไม่พบคำถามที่จะถามต่อ')
    // a follow-up stays in the thread — and in the place — of the first question
    rootId = parent.parentId ?? parent.id
    scope = { type: parent.scopeType, id: parent.scopeId }
  } else scope = await assertScope(userId, scope)

  const open = await db
    .select({ id: aiQuestions.id, body: aiQuestions.body, scopeType: aiQuestions.scopeType, scopeId: aiQuestions.scopeId })
    .from(aiQuestions)
    .where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.status, 'OPEN')))
  // the same words sent twice from the same place (double tap) are one question
  const same = open.find((q) => q.scopeType === scope.type && q.scopeId === scope.id && q.body === body)
  if (same) {
    const [row] = await db.select().from(aiQuestions).where(eq(aiQuestions.id, same.id))
    return toView(row!)
  }
  if (open.length >= MAX_OPEN_QUESTIONS) throw invalid(`มีคำถามรอ AI อยู่ ${MAX_OPEN_QUESTIONS} ข้อแล้ว — รอคำตอบหรือยกเลิกข้อที่ไม่ต้องการก่อน`)

  const [row] = await db
    .insert(aiQuestions)
    .values({ userId, scopeType: scope.type, scopeId: scope.id, parentId: rootId, body, urgency: input.urgency ?? 'NOW' })
    .returning()
  return toView(row!)
}

export async function cancelQuestion(userId: string, id: string): Promise<QuestionView> {
  const [row] = await db
    .update(aiQuestions)
    .set({ status: 'CANCELLED' })
    .where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.id, id), eq(aiQuestions.status, 'OPEN')))
    .returning()
  if (!row) throw notFound('ไม่พบคำถามที่ยังรออยู่')
  return toView(row)
}

/** The owner saw these answers (the unread markers go away). Returns how many changed. */
export async function markAnswersSeen(userId: string, ids: string[]): Promise<number> {
  const valid = ids.filter((id) => UUID.test(id))
  if (valid.length === 0) return 0
  const rows = await db
    .update(aiQuestions)
    .set({ seenAt: new Date() })
    .where(and(eq(aiQuestions.userId, userId), inArray(aiQuestions.id, valid), eq(aiQuestions.status, 'ANSWERED'), isNull(aiQuestions.seenAt)))
    .returning({ id: aiQuestions.id })
  return rows.length
}

export type QuestionCounts = { open: number; unseen: number }

/** For badges: how many wait for the AI, how many answers are unread. */
export async function countQuestions(userId: string): Promise<QuestionCounts> {
  const [row] = await db
    .select({
      open: sql<number>`count(*) filter (where ${aiQuestions.status} = 'OPEN')::int`,
      unseen: sql<number>`count(*) filter (where ${aiQuestions.status} = 'ANSWERED' and ${aiQuestions.seenAt} is null)::int`,
    })
    .from(aiQuestions)
    .where(eq(aiQuestions.userId, userId))
  return { open: row?.open ?? 0, unseen: row?.unseen ?? 0 }
}

/** NOW questions that still start an on-demand run (see MAX_URGENT_SERVES). */
export async function countUrgentQuestions(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(aiQuestions)
    .where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.status, 'OPEN'), eq(aiQuestions.urgency, 'NOW'), sql`${aiQuestions.servedCount} < ${MAX_URGENT_SERVES}`))
  return row?.n ?? 0
}

async function connectionOf(userId: string): Promise<{ connection: AskConnection; runningSince: string | null }> {
  const status = await getAiStatus(userId)
  return {
    connection: status.runnerSeen ? 'RUNNER' : status.hasToken ? 'TOKEN' : 'NONE',
    runningSince: status.running?.startedAt ?? null,
  }
}

async function withScopes(userId: string, threads: Thread<QuestionView>[]): Promise<QuestionThread[]> {
  const labels = await scopeLabels(userId, threads.map((t) => t.items[0]!.scope))
  return threads.map((t) => {
    const scope = t.items[0]!.scope
    return { ...t, scope: { ...scope, label: labels.get(keyOf(scope)) ?? null, href: scopeHref(scope) } }
  })
}

/** The threads of one place: everything waiting or unread, then the most recent — at most PANEL_THREADS. */
export async function getAskPanel(userId: string, scope: QuestionScopeRef): Promise<AskPanelData> {
  const id = scopeNeedsId(scope.type) ? scope.id : null
  if (scopeNeedsId(scope.type) && (!id || !UUID.test(id))) return { scope, threads: [], hidden: 0, connection: 'NONE', runningSince: null }
  const [rows, conn] = await Promise.all([
    db
      .select()
      .from(aiQuestions)
      .where(
        and(
          eq(aiQuestions.userId, userId),
          eq(aiQuestions.scopeType, scope.type),
          id ? eq(aiQuestions.scopeId, id) : isNull(aiQuestions.scopeId),
          inArray(aiQuestions.status, ['OPEN', 'ANSWERED', 'EXPIRED']),
        ),
      )
      .orderBy(desc(aiQuestions.createdAt))
      .limit(200),
    connectionOf(userId),
  ])
  const all = buildThreads(rows.map(toView))
  // waiting / unread threads sort first, so they are never cut off
  const shown = all.slice(0, Math.max(PANEL_THREADS, all.filter((t) => t.open || t.unseen).length))
  return { scope: { type: scope.type, id }, threads: await withScopes(userId, shown), hidden: all.length - shown.length, ...conn }
}

/** Every thread, for the "คำถามของฉัน" page. */
export async function listAllThreads(userId: string): Promise<{ threads: QuestionThread[]; connection: AskConnection; runningSince: string | null }> {
  const [rows, conn] = await Promise.all([
    db
      .select()
      .from(aiQuestions)
      .where(and(eq(aiQuestions.userId, userId), inArray(aiQuestions.status, ['OPEN', 'ANSWERED', 'EXPIRED'])))
      .orderBy(desc(aiQuestions.createdAt))
      .limit(400),
    connectionOf(userId),
  ])
  return { threads: await withScopes(userId, buildThreads(rows.map(toView))), ...conn }
}

/** Daily: open questions nobody answered within QUESTION_EXPIRE_DAYS → EXPIRED. */
export async function expireQuestions(userId: string, today: ISODate): Promise<number> {
  const cutoff = new Date(`${addDays(today, -QUESTION_EXPIRE_DAYS)}T00:00:00+07:00`)
  const rows = await db
    .update(aiQuestions)
    .set({ status: 'EXPIRED' })
    .where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.status, 'OPEN'), lte(aiQuestions.createdAt, cutoff)))
    .returning({ id: aiQuestions.id })
  return rows.length
}

const NOTE_ENTITY: Partial<Record<AiQuestionScope, NoteLinkEntity>> = { INSTRUMENT: 'INSTRUMENT', PORTFOLIO: 'PORTFOLIO', GOAL: 'GOAL', BUCKET: 'BUCKET', REPORT: 'AI_REPORT' }
const NOTE_DISCLAIMER = 'คำตอบจาก AI เป็นข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน'

/**
 * "เก็บเป็นโน้ต": the whole thread of a question becomes one note page in "งานวิจัยจาก Claude / ถาม-ตอบกับ AI",
 * linked to the instrument / portfolio / goal / bucket / report it is about. Saving again returns the same page.
 */
export async function saveAnswerAsNote(userId: string, questionId: string): Promise<{ notePageId: string }> {
  const [q] = await db.select().from(aiQuestions).where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.id, questionId)))
  if (!q) throw notFound('ไม่พบคำถามนี้')
  const rootId = q.parentId ?? q.id
  const rows = await db
    .select()
    .from(aiQuestions)
    .where(and(eq(aiQuestions.userId, userId), or(eq(aiQuestions.id, rootId), eq(aiQuestions.parentId, rootId))))
    .orderBy(asc(aiQuestions.createdAt))
  const turns = rows.filter((r) => r.status === 'ANSWERED')
  if (turns.length === 0) throw invalid('ยังไม่มีคำตอบให้เก็บ')
  const saved = rows.find((r) => r.notePageId)?.notePageId
  if (saved) return { notePageId: saved }

  const root = rows.find((r) => r.id === rootId) ?? rows[0]!
  const scope: QuestionScopeRef = { type: root.scopeType, id: root.scopeId }
  const label = (await scopeLabels(userId, [scope])).get(keyOf(scope)) ?? null
  const notes = await import('@/server/notes')
  const aiRoot = await notes.ensureSystemFolder(userId, 'AI_ROOT', { title: 'งานวิจัยจาก Claude', icon: '🤖' })
  const folder = await notes.ensureSystemFolder(userId, 'AI_QA', { title: 'ถาม-ตอบกับ AI', icon: '💬', parentId: aiRoot })
  const entity = NOTE_ENTITY[scope.type]
  const page = await notes.createNotePage(userId, {
    parentId: folder,
    type: 'AI_RESEARCH',
    title: `${label ? `${label}: ` : ''}${questionTitle(root.body, 70)}`,
    icon: '💬',
    markdown: answerNoteMarkdown(
      turns.map((t) => ({ body: t.body, answer: t.answer, detailMarkdown: t.detailMarkdown, sources: t.sources, createdAt: todayBkk(t.createdAt), answeredAt: t.answeredAt ? todayBkk(t.answeredAt) : null })),
      { scopeLabel: label, disclaimer: NOTE_DISCLAIMER },
    ),
    links: entity && scope.id && label ? [{ entityType: entity, entityId: scope.id }] : [],
    lastEditedBy: 'AI',
  })
  await db.update(aiQuestions).set({ notePageId: page.id }).where(and(eq(aiQuestions.userId, userId), inArray(aiQuestions.id, rows.map((r) => r.id))))
  return { notePageId: page.id }
}

/* ───────────────────────────── Claude's side ───────────────────────────── */

export type QuestionForAi = {
  id: string
  asked_at: string
  urgency: AiQuestionUrgency
  /** where it was asked: `about` says it in words, the other keys are the refs used elsewhere in the API */
  scope: { type: AiQuestionScope; about: string } & Record<string, unknown>
  question: string
  /** earlier turns of the same thread, oldest first (a follow-up builds on them) */
  thread: { question: string; answer: string | null; answered_at: string | null }[]
  /** facts of the place it was asked from — start here */
  context: Record<string, unknown> | null
  /** GET these (same token) only when `context` is not enough */
  read_more: string[]
}

export type QuestionsForAi = {
  version: 1
  as_of: ISODate
  questions: QuestionForAi[]
  /** open questions left for a later run (this one got the first MAX_QUESTIONS_PER_RUN) */
  remaining: number
}

const SNAPSHOT_URL = '/api/ai/snapshot'

/**
 * The open questions a run should answer, each with the facts of its place. `count: true` (the
 * REST route and the MCP tool) marks them as handed out, which is what stops an unanswerable
 * urgent question from waking the runner forever.
 */
export async function buildQuestionsForAi(
  userId: string,
  opts: { limit?: number; count?: boolean; valuation?: Valuation } = {},
): Promise<QuestionsForAi> {
  const open = await db
    .select()
    .from(aiQuestions)
    .where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.status, 'OPEN')))
    .orderBy(asc(aiQuestions.createdAt))
  const today = todayBkk()
  if (open.length === 0) return { version: 1, as_of: today, questions: [], remaining: 0 }
  const picked = pickForRun(open, opts.limit ?? MAX_QUESTIONS_PER_RUN)

  const [owner] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId))
  const names = [owner?.name ?? '', ...(owner?.name ?? '').split(/\s+/).filter((p) => p.length >= 3)]
  const scrub = (s: string | null | undefined) => scrubText(s, names) ?? ''

  // earlier turns of the threads that continue
  const rootIds = [...new Set(picked.map((q) => q.parentId).filter((v): v is string => !!v))]
  const earlier = rootIds.length
    ? await db
        .select()
        .from(aiQuestions)
        .where(and(eq(aiQuestions.userId, userId), or(inArray(aiQuestions.id, rootIds), inArray(aiQuestions.parentId, rootIds)), eq(aiQuestions.status, 'ANSWERED')))
        .orderBy(asc(aiQuestions.createdAt))
    : []

  let snapshot: Promise<AiSnapshot> | null = null
  const snap = () => (snapshot ??= buildSnapshot(userId, { valuation: opts.valuation }))
  const cache = new Map<string, Promise<Omit<QuestionForAi, 'id' | 'asked_at' | 'urgency' | 'question' | 'thread'>>>()
  const placeOf = (scope: QuestionScopeRef) => {
    const k = keyOf(scope)
    if (!cache.has(k)) cache.set(k, describeScope(userId, scope, snap, scrub))
    return cache.get(k)!
  }

  const questions: QuestionForAi[] = []
  for (const q of picked) {
    const place = await placeOf({ type: q.scopeType, id: q.scopeId })
    const rootId = q.parentId
    questions.push({
      id: q.id,
      asked_at: q.createdAt.toISOString(),
      urgency: q.urgency,
      scope: place.scope,
      question: scrub(q.body),
      thread: rootId
        ? earlier
            .filter((e) => (e.id === rootId || e.parentId === rootId) && e.createdAt < q.createdAt)
            .slice(-THREAD_TURNS_FOR_AI)
            .map((e) => ({ question: scrub(e.body), answer: e.answer, answered_at: e.answeredAt?.toISOString() ?? null }))
        : [],
      context: place.context,
      read_more: place.read_more,
    })
  }

  if (opts.count) {
    await db
      .update(aiQuestions)
      .set({ servedCount: sql`${aiQuestions.servedCount} + 1` })
      .where(inArray(aiQuestions.id, picked.map((q) => q.id)))
  }
  return { version: 1, as_of: today, questions, remaining: open.length - picked.length }
}

/** What a place is, in words and refs, plus the facts Claude needs to talk about it. */
async function describeScope(
  userId: string,
  scope: QuestionScopeRef,
  snap: () => Promise<AiSnapshot>,
  scrub: (s: string | null | undefined) => string,
): Promise<Pick<QuestionForAi, 'scope' | 'context' | 'read_more'>> {
  const gone = (about: string) => ({ scope: { type: scope.type, about: `${about} (ไม่พบในแอปแล้ว — ตอบจากภาพรวมพอร์ต)` }, context: null, read_more: [SNAPSHOT_URL] })
  switch (scope.type) {
    case 'GENERAL': {
      const s = await snap()
      return {
        scope: { type: scope.type, about: 'คำถามทั่วไปเกี่ยวกับการลงทุนของผู้ใช้ (ไม่ได้ผูกกับหน้าใด)' },
        context: { risk_level: s.risk_level, totals: s.totals, portfolios: portfolioBriefs(s) },
        read_more: [SNAPSHOT_URL],
      }
    }
    case 'INSTRUMENT': {
      const [ins] = scope.id ? await db.select().from(instruments).where(eq(instruments.id, scope.id)) : []
      if (!ins) return gone('หลักทรัพย์รายตัว')
      const [s, analysis] = await Promise.all([snap(), getInstrumentAnalysis(userId, ins.id)])
      const same = (h: { symbol: string; market: string }) => h.symbol === ins.symbol && h.market === ins.market
      const latest = analysis.latest
      const full = analysis.lastFull
      return {
        scope: { type: scope.type, about: `หลักทรัพย์ ${ins.symbol} (${ins.market}) — ${ins.name}`, symbol: ins.symbol, market: ins.market },
        context: {
          instrument: { symbol: ins.symbol, market: ins.market, name: ins.name, asset_class: ins.assetClass, sector: ins.sector, fund_type: ins.fundType, currency: ins.currency },
          positions: s.portfolios.flatMap((p) => p.holdings.filter(same).map((h) => ({ portfolio_ref: p.ref, portfolio_type: p.type, ...h }))),
          buy_plan: s.watchlist.find(same) ?? null,
          latest_ai_analysis: latest
            ? { as_of: latest.asOf, depth: latest.depth, action: latest.action, headline: latest.headline, rationale: latest.rationale, thesis_check: latest.thesisCheck, risk_level: latest.riskLevel }
            : null,
          last_full_analysis:
            full && full.id !== latest?.id ? { as_of: full.asOf, action: full.action, headline: full.headline, rationale: full.rationale, top_down: full.topDown, fund: full.fund } : null,
          user_instruction: analysis.instruction,
        },
        read_more: [`/api/ai/instrument?symbol=${encodeURIComponent(ins.symbol)}&market=${ins.market}`, SNAPSHOT_URL],
      }
    }
    case 'ALLOCATION': {
      const s = await snap()
      const total = s.exposures?.levels.find((l) => l.level === 'TOTAL') ?? null
      return {
        scope: { type: scope.type, about: 'ภาพรวมทุกพอร์ตรวมกัน (การกระจายและการกระจุกตัว)' },
        context: {
          risk_level: s.risk_level,
          totals: s.totals,
          portfolios: portfolioBriefs(s),
          thresholds: s.exposures?.thresholds ?? null,
          exposure_total: total ? { effective_holdings: total.effective_holdings, top5_pct: total.top5_pct, flags: total.flags, dimensions: topSlices(total.dimensions) } : null,
        },
        read_more: [SNAPSHOT_URL],
      }
    }
    case 'PORTFOLIO': {
      const s = await snap()
      const p = s.portfolios.find((x) => x.id === scope.id)
      if (!p) return gone('พอร์ตหนึ่งพอร์ต')
      const level = s.exposures?.levels.find((l) => l.level === 'PORTFOLIO' && l.portfolio_ref === p.ref) ?? null
      return {
        scope: { type: scope.type, about: `พอร์ต "${p.label}" (${p.type})`, portfolio_ref: p.ref },
        context: { risk_level: s.risk_level, portfolio: p, exposure_flags: level?.flags ?? [], thresholds: s.exposures?.thresholds ?? null },
        read_more: [SNAPSHOT_URL],
      }
    }
    case 'GOAL': {
      const s = await snap()
      const g = s.goals.find((x) => x.id === scope.id)
      if (!g) return gone('เป้าหมายหนึ่งเป้าหมาย')
      return {
        scope: { type: scope.type, about: `เป้าหมาย "${g.label}"`, goal_id: g.id, goal_ref: g.ref },
        // a goal question is often about which vehicle to use, so the tax position rides along
        context: { risk_level: s.risk_level, goal: g, tax: taxBrief(s) },
        read_more: [`/api/ai/goal-context?goal=${g.id}`, SNAPSHOT_URL],
      }
    }
    case 'TAX': {
      const s = await snap()
      // the lots (one row per purchase) stay in the snapshot: most tax questions do not need them
      const tax = s.tax ? { ...s.tax, lots: undefined, lots_count: s.tax.lots.length, locked_lots: s.tax.lots.filter((l) => l.status === 'LOCKED').length } : null
      return { scope: { type: scope.type, about: 'การวางแผนลดหย่อนภาษีและกองทุนลดหย่อน' }, context: { risk_level: s.risk_level, tax }, read_more: [SNAPSHOT_URL] }
    }
    case 'BUCKET': {
      const s = await snap()
      const b = s.buckets.find((x) => x.id === scope.id)
      if (!b) return gone('เงินเก็บรอจ่ายหนึ่งก้อน')
      return { scope: { type: scope.type, about: `เงินเก็บรอจ่าย "${b.label}"`, bucket_ref: b.ref }, context: { bucket: b }, read_more: [SNAPSHOT_URL] }
    }
    case 'IDEAS':
      return {
        scope: { type: scope.type, about: 'หน้าไอเดียหุ้น (แนวการเลือกหุ้นและไอเดียที่ AI เสนอ)' },
        context: null,
        read_more: ['/api/ai/ideas-context', SNAPSHOT_URL],
      }
    case 'REPORT': {
      const [r] = scope.id ? await db.select().from(aiReports).where(and(eq(aiReports.userId, userId), eq(aiReports.id, scope.id))) : []
      if (!r) return gone('รายงานของ AI ฉบับหนึ่ง')
      const recs = await db
        .select({ kind: aiRecommendations.kind, target: aiRecommendations.target, rationale: aiRecommendations.rationale, risks: aiRecommendations.risks })
        .from(aiRecommendations)
        .where(eq(aiRecommendations.aiReportId, r.id))
        .orderBy(asc(aiRecommendations.position))
      return {
        scope: { type: scope.type, about: `รายงานของคุณเอง: ${reportTitle(r.type, r.periodStart, r.periodEnd, todayBkk(r.receivedAt))}`, report_id: r.reportId },
        context: {
          report: { report_id: r.reportId, type: r.type, received: todayBkk(r.receivedAt), summary: r.summary, market_context: r.marketContext, recommendations: recs, body_excerpt: r.bodyMarkdown?.slice(0, 4000) ?? null },
        },
        read_more: [SNAPSHOT_URL],
      }
    }
    case 'ACTION': {
      const [a] = scope.id ? await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.id, scope.id))) : []
      if (!a) return gone('งานหนึ่งรายการในกล่องงาน')
      const p = a.payload
      const [ins] = a.ref.instrumentId ? await db.select({ symbol: instruments.symbol, market: instruments.market }).from(instruments).where(eq(instruments.id, a.ref.instrumentId)) : []
      return {
        scope: { type: scope.type, about: `รายการในกล่องงาน: ${scrub(a.title)}`, ...(ins ? { symbol: ins.symbol, market: ins.market } : {}) },
        context: {
          action_item: {
            source: a.source,
            kind: a.kind,
            severity: a.severity,
            status: a.status,
            created: todayBkk(a.createdAt),
            title: scrub(a.title),
            body: scrub(a.body),
            target: p.target ?? null,
            rationale: p.rationale ?? null,
            risks: p.risks ?? null,
            confidence: p.confidence ?? null,
            trades: p.trades ?? null,
          },
        },
        read_more: [...(ins ? [`/api/ai/instrument?symbol=${encodeURIComponent(ins.symbol)}&market=${ins.market}`] : []), SNAPSHOT_URL],
      }
    }
  }
}

const portfolioBriefs = (s: AiSnapshot) =>
  s.portfolios.map((p) => ({ ref: p.ref, type: p.type, label: p.label, value_thb: p.value_thb, weight_of_total_pct: p.weight_of_total_pct, unrealized_pct: p.unrealized_pct, holdings: p.holdings.length }))

const taxBrief = (s: AiSnapshot) =>
  s.tax ? { tax_year: s.tax.tax_year, marginal_rate_pct: s.tax.marginal_rate_pct, total_room_thb: s.tax.total_room_thb, rooms: s.tax.rooms, cutoff_date: s.tax.cutoff_date } : null

/** the five largest slices of every dimension — enough to talk about concentration */
const topSlices = <T extends { weight_pct: number }>(dims: Record<string, T[]>) =>
  Object.fromEntries(Object.entries(dims).map(([k, list]) => [k, [...list].sort((a, b) => b.weight_pct - a.weight_pct).slice(0, 5)]))

export type AnsweredQuestion = { id: string; scope: QuestionScopeRef; body: string; answer: string }

export type ApplyAnswersResult = {
  answered: AnsweredQuestion[]
  ignored: { id: string; reason: string }[]
}

/** Stores answers on the open questions they name. An unknown / closed id is reported back, never an error. */
export async function applyQuestionAnswers(userId: string, reportUuid: string | null, answers: QuestionAnswerInput[]): Promise<ApplyAnswersResult> {
  const out: ApplyAnswersResult = { answered: [], ignored: [] }
  for (const a of answers) {
    if (!UUID.test(a.id)) {
      out.ignored.push({ id: a.id, reason: 'ใช้ id ของคำถามจาก GET /api/ai/questions' })
      continue
    }
    const [row] = await db
      .update(aiQuestions)
      .set({
        status: 'ANSWERED',
        answer: a.answer,
        detailMarkdown: a.detail_markdown?.trim() ? a.detail_markdown : null,
        sources: safeSources(a.sources),
        answerReportId: reportUuid,
        answeredAt: new Date(),
        seenAt: null,
      })
      .where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.id, a.id), eq(aiQuestions.status, 'OPEN')))
      .returning()
    if (row) {
      out.answered.push({ id: row.id, scope: { type: row.scopeType, id: row.scopeId }, body: row.body, answer: a.answer })
      continue
    }
    const [known] = await db.select({ status: aiQuestions.status }).from(aiQuestions).where(and(eq(aiQuestions.userId, userId), eq(aiQuestions.id, a.id)))
    out.ignored.push({ id: a.id, reason: known ? `คำถามนี้ปิดไปแล้ว (${known.status})` : 'ไม่พบคำถามนี้' })
  }
  return out
}

/** One notification per answer (a batch of more than three becomes one), linking to where the question was asked. */
export async function notifyAnswers(userId: string, answered: AnsweredQuestion[]): Promise<void> {
  if (answered.length === 0) return
  if (answered.length > 3) {
    await notify(userId, {
      kind: 'AI_REPORT_NEW',
      severity: 'NORMAL',
      title: `AI ตอบคำถามที่คุณฝากไว้แล้ว ${answered.length} ข้อ`,
      body: answered.map((a) => `• ${questionTitle(a.body, 60)}`).join('\n').slice(0, 300),
      href: routes.aiQuestions(),
    })
    return
  }
  for (const a of answered) {
    await notify(userId, {
      kind: 'AI_REPORT_NEW',
      severity: 'NORMAL',
      title: `AI ตอบแล้ว: ${questionTitle(a.body, 70)}`,
      body: answerLead(a.answer, 280),
      href: scopeHref(a.scope),
    })
  }
}
