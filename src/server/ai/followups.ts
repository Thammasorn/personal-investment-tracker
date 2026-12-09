/**
 * AI-15 (proposed) — follow-ups: tasks Claude (or the user) schedules for a future research run,
 * e.g. "12 ม.ค. เช็คงบ Q4 ของ NVDA ว่า data center ยังโต > 50% ไหม".
 *
 *   report.follow_ups          → new OPEN rows (idempotent on `key`; ≤ 10 open per instrument)
 *   report.follow_up_results   → DONE / CANCELLED, or RESCHEDULE to a new due date
 *   research queue / snapshot  → OPEN rows; the due ones are what today's run must answer
 *   daily rules (`expireFollowUps`) → OPEN rows overdue by 14 days without an answer → EXPIRED
 */
import { and, asc, count, eq, inArray, isNull, like, lte, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiFollowUps, goals, instruments } from '@/db/schema'
import {
  FOLLOW_UP_EXPIRE_DAYS,
  MAX_OPEN_FOLLOW_UPS_PER_INSTRUMENT,
  type FollowUpInput,
  type FollowUpResultInput,
} from '@/domain/ai-research'
import { safeSources } from '@/domain/ai-report'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import type { FollowUpStatus, ResearchDepth } from '@/domain/enums'
import { invalid, notFound } from '../errors'

export type FollowUpView = {
  id: string
  instrumentId: string | null
  symbol: string | null
  key: string | null
  dueDate: ISODate
  task: string
  reason: string | null
  checkDepth: ResearchDepth
  status: FollowUpStatus
  createdBy: 'AI' | 'USER'
  result: string | null
  sources: string[]
  createdAt: string
  resolvedAt: string | null
  createdReportId: string | null
  resolvedReportId: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function toView(r: typeof aiFollowUps.$inferSelect, symbol: string | null): FollowUpView {
  return {
    id: r.id,
    instrumentId: r.instrumentId,
    symbol,
    key: r.key,
    dueDate: r.dueDate,
    task: r.task,
    reason: r.reason,
    checkDepth: r.checkDepth,
    status: r.status,
    createdBy: r.createdBy,
    result: r.result,
    sources: r.sources,
    createdAt: r.createdAt.toISOString(),
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    createdReportId: r.createdReportId,
    resolvedReportId: r.resolvedReportId,
  }
}

export async function listFollowUps(
  userId: string,
  opts: { status?: FollowUpStatus[]; instrumentId?: string; dueBy?: ISODate; limit?: number } = {},
): Promise<FollowUpView[]> {
  const rows = await db
    .select({ f: aiFollowUps, symbol: instruments.symbol })
    .from(aiFollowUps)
    .leftJoin(instruments, eq(instruments.id, aiFollowUps.instrumentId))
    .where(
      and(
        eq(aiFollowUps.userId, userId),
        opts.status ? inArray(aiFollowUps.status, opts.status) : undefined,
        opts.instrumentId ? eq(aiFollowUps.instrumentId, opts.instrumentId) : undefined,
        opts.dueBy ? lte(aiFollowUps.dueDate, opts.dueBy) : undefined,
      ),
    )
    .orderBy(asc(aiFollowUps.dueDate), asc(aiFollowUps.createdAt))
    .limit(opts.limit ?? 200)
  return rows.map((r) => toView(r.f, r.symbol))
}

export type ApplyFollowUpsResult = {
  created: number
  resolved: number
  ignored: { task: string; reason: string }[]
  /** AI-17: "ขอให้ AI วิเคราะห์" requests this report answered — the user is told right away */
  answered?: { instrumentId: string | null; result: string | null }[]
}

/**
 * Applies a report's `follow_ups` / `follow_up_results`. `instrumentOf` resolves a symbol to the
 * user's instrument (same resolver as the rest of the ingest).
 */
export async function applyFollowUps(
  userId: string,
  reportUuid: string | null,
  input: { followUps?: FollowUpInput[]; results?: FollowUpResultInput[]; createdBy?: 'AI' | 'USER' },
  instrumentOf: (symbol: string | undefined, market: string | undefined) => { id: string } | null,
  today: ISODate = todayBkk(),
): Promise<ApplyFollowUpsResult> {
  const out: ApplyFollowUpsResult = { created: 0, resolved: 0, ignored: [] }

  for (const r of input.results ?? []) {
    const where = UUID.test(r.id) ? or(eq(aiFollowUps.id, r.id), eq(aiFollowUps.key, r.id)) : eq(aiFollowUps.key, r.id)
    const patch =
      r.status === 'RESCHEDULE'
        ? { dueDate: r.new_due_date && r.new_due_date > today ? r.new_due_date : addDays(today, 7), result: r.result ?? null }
        : { status: (r.status === 'DONE' ? 'DONE' : 'CANCELLED') as FollowUpStatus, result: r.result ?? null, resolvedAt: new Date(), resolvedReportId: reportUuid }
    const rows = await db
      .update(aiFollowUps)
      .set(patch)
      .where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.status, 'OPEN'), where))
      .returning({ id: aiFollowUps.id, key: aiFollowUps.key, instrumentId: aiFollowUps.instrumentId, result: aiFollowUps.result })
    // a goal review request is announced by the ingest of its goal_reviews (with the goal's link)
    if (r.status === 'DONE') for (const row of rows) if (isNowRequest(row) && !isGoalRequest(row)) (out.answered ??= []).push({ instrumentId: row.instrumentId, result: row.result })
    if (rows.length) out.resolved += rows.length
    else out.ignored.push({ task: r.id, reason: 'ไม่พบ follow-up ที่ยังเปิดอยู่ด้วย id/key นี้' })
  }

  for (const f of input.followUps ?? []) {
    if (f.due_date < today) {
      out.ignored.push({ task: f.task, reason: 'due_date อยู่ในอดีต' })
      continue
    }
    const ins = f.symbol ? instrumentOf(f.symbol, f.market) : null
    if (f.symbol && !ins) {
      out.ignored.push({ task: f.task, reason: `ไม่รู้จักสัญลักษณ์ ${f.symbol}` })
      continue
    }
    const [{ n } = { n: 0 }] = await db
      .select({ n: count() })
      .from(aiFollowUps)
      .where(
        and(
          eq(aiFollowUps.userId, userId),
          eq(aiFollowUps.status, 'OPEN'),
          ins ? eq(aiFollowUps.instrumentId, ins.id) : isNull(aiFollowUps.instrumentId),
        ),
      )
    if (n >= MAX_OPEN_FOLLOW_UPS_PER_INSTRUMENT) {
      out.ignored.push({ task: f.task, reason: `มี follow-up ที่ยังเปิดอยู่ครบ ${MAX_OPEN_FOLLOW_UPS_PER_INSTRUMENT} รายการแล้ว` })
      continue
    }
    const values = {
      userId,
      instrumentId: ins?.id ?? null,
      key: f.key ?? null,
      dueDate: f.due_date,
      task: f.task,
      reason: f.reason ?? null,
      checkDepth: f.check_depth ?? 'NEWS',
      createdBy: input.createdBy ?? 'AI',
      createdReportId: reportUuid,
      sources: safeSources(f.sources),
    }
    if (f.key) {
      // same key again: refresh an open one, never resurrect a closed one
      const [existing] = await db.select().from(aiFollowUps).where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.key, f.key)))
      if (existing) {
        if (existing.status === 'OPEN') {
          await db
            .update(aiFollowUps)
            .set({ dueDate: values.dueDate, task: values.task, reason: values.reason, checkDepth: values.checkDepth, sources: values.sources })
            .where(eq(aiFollowUps.id, existing.id))
        } else out.ignored.push({ task: f.task, reason: `key "${f.key}" ถูกปิดไปแล้ว` })
        continue
      }
    }
    await db.insert(aiFollowUps).values(values).onConflictDoNothing()
    out.created++
  }
  return out
}

/** The user adds a follow-up by hand (instrument page / follow-up list). */
export async function addUserFollowUp(
  userId: string,
  input: { instrumentId: string | null; dueDate: ISODate; task: string; checkDepth: ResearchDepth },
): Promise<FollowUpView> {
  if (input.instrumentId) {
    const [ins] = await db.select({ id: instruments.id }).from(instruments).where(eq(instruments.id, input.instrumentId))
    if (!ins) throw notFound('ไม่พบหลักทรัพย์นี้')
  }
  const [row] = await db
    .insert(aiFollowUps)
    .values({ userId, instrumentId: input.instrumentId, dueDate: input.dueDate, task: input.task, checkDepth: input.checkDepth, createdBy: 'USER' })
    .returning()
  return toView(row!, null)
}

/* ───────────────────────────── "ask AI now" (AI-17 proposed) ───────────────────────────── */

/**
 * A request is a follow-up the user made that is due today with a `now:` key — nothing new to
 * store, and the answer comes back the usual way (`follow_up_results` of the next report). The
 * on-demand runner (`scripts/claude-research.sh ON_DEMAND`) polls for these every few minutes.
 */
export const NOW_KEY_PREFIX = 'now:'
export const isNowRequest = (f: { key: string | null }) => !!f.key?.startsWith(NOW_KEY_PREFIX)

/**
 * GOAL-10 (proposed): "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า" — a request about one goal, key
 * `now:goal:<goalId>:<date>`. It is answered by a GOAL_PLAN_REVIEW report (its `goal_reviews`
 * close it), never by the daily asset research or the scheduled reviews.
 */
export const GOAL_REQUEST_PREFIX = `${NOW_KEY_PREFIX}goal:`
export const isGoalRequest = (f: { key: string | null }) => !!f.key?.startsWith(GOAL_REQUEST_PREFIX)
export const goalIdOfRequest = (f: { key: string | null }) => (isGoalRequest(f) ? (f.key!.slice(GOAL_REQUEST_PREFIX.length).split(':')[0] ?? null) : null)

const GOAL_REQUEST_TASK = 'ช่วยดูว่าจะปรับพอร์ตอย่างไรให้ถึงเป้าหมายนี้ โดยไม่เสี่ยงเกินกรอบ (กดขอจากหน้าเป้าหมาย)'

/** One request per goal per day: asking again while it waits returns the same request. */
export async function requestGoalReview(userId: string, goalId: string, question?: string | null, today: ISODate = todayBkk()): Promise<FollowUpView> {
  const [g] = await db.select({ id: goals.id }).from(goals).where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
  if (!g) throw notFound('ไม่พบเป้าหมายนี้')
  const key = `${GOAL_REQUEST_PREFIX}${g.id}:${today}`
  const task = question?.trim() ? `${GOAL_REQUEST_TASK} และตอบคำถาม: ${question.trim()}` : GOAL_REQUEST_TASK
  const [existing] = await db.select().from(aiFollowUps).where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.key, key)))
  if (existing?.status === 'OPEN') return toView(existing, null)
  if (existing) {
    const [row] = await db
      .update(aiFollowUps)
      .set({ status: 'OPEN', task, result: null, resolvedAt: null, resolvedReportId: null, createdAt: new Date() })
      .where(eq(aiFollowUps.id, existing.id))
      .returning()
    return toView(row!, null)
  }
  const [row] = await db.insert(aiFollowUps).values({ userId, instrumentId: null, key, dueDate: today, task, checkDepth: 'FULL', createdBy: 'USER' }).returning()
  return toView(row!, null)
}

/** The goal requests still waiting, oldest first (optionally for one goal). */
export async function listGoalRequests(userId: string, opts: { goalId?: string; today?: ISODate } = {}): Promise<FollowUpView[]> {
  const prefix = opts.goalId ? `${GOAL_REQUEST_PREFIX}${opts.goalId}:` : GOAL_REQUEST_PREFIX
  const rows = await db
    .select()
    .from(aiFollowUps)
    .where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.status, 'OPEN'), like(aiFollowUps.key, `${prefix}%`), lte(aiFollowUps.dueDate, opts.today ?? todayBkk())))
    .orderBy(asc(aiFollowUps.createdAt))
  return rows.map((r) => toView(r, null))
}

/** Closes the open requests of a goal once a review of it has arrived. Returns how many. */
export async function closeGoalRequests(userId: string, goalId: string, reportUuid: string, result: string): Promise<number> {
  const rows = await db
    .update(aiFollowUps)
    .set({ status: 'DONE', result: result.slice(0, 2000), resolvedAt: new Date(), resolvedReportId: reportUuid })
    .where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.status, 'OPEN'), like(aiFollowUps.key, `${GOAL_REQUEST_PREFIX}${goalId}:%`)))
    .returning({ id: aiFollowUps.id })
  return rows.length
}

const DEFAULT_REQUEST_TASK = 'วิเคราะห์ตัวนี้ใหม่ทั้งตัวตอนนี้ (กดขอจากแอป)'

/**
 * Queues an instrument for a FULL analysis (or, without an instrument, a free question) now.
 * One request per instrument per day: asking again while it waits returns the same request.
 */
export async function requestResearchNow(
  userId: string,
  input: { instrumentId: string | null; question?: string | null },
  today: ISODate = todayBkk(),
): Promise<FollowUpView> {
  const question = input.question?.trim() || null
  if (!input.instrumentId) {
    if (!question) throw invalid('พิมพ์สิ่งที่อยากให้ AI ช่วยดู', { question: 'พิมพ์คำถามสั้น ๆ' })
    const [row] = await db
      .insert(aiFollowUps)
      .values({ userId, instrumentId: null, key: `${NOW_KEY_PREFIX}q:${Date.now().toString(36)}`, dueDate: today, task: question, checkDepth: 'FULL', createdBy: 'USER' })
      .returning()
    return toView(row!, null)
  }
  const [ins] = await db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(eq(instruments.id, input.instrumentId))
  if (!ins) throw notFound('ไม่พบหลักทรัพย์นี้')
  const key = `${NOW_KEY_PREFIX}${ins.id}:${today}`
  const [existing] = await db.select().from(aiFollowUps).where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.key, key)))
  if (existing?.status === 'OPEN') return toView(existing, ins.symbol)
  const task = question ? `${DEFAULT_REQUEST_TASK} และตอบคำถาม: ${question}` : DEFAULT_REQUEST_TASK
  if (existing) {
    // already answered (or cancelled) today — asking again opens the same request with the new question
    const [row] = await db
      .update(aiFollowUps)
      .set({ status: 'OPEN', task, result: null, resolvedAt: null, resolvedReportId: null, createdAt: new Date() })
      .where(eq(aiFollowUps.id, existing.id))
      .returning()
    return toView(row!, ins.symbol)
  }
  const [row] = await db
    .insert(aiFollowUps)
    .values({ userId, instrumentId: ins.id, key, dueDate: today, task, checkDepth: 'FULL', createdBy: 'USER' })
    .returning()
  return toView(row!, ins.symbol)
}

/** Requests still waiting for a run (oldest first). */
export async function listPendingRequests(userId: string, today: ISODate = todayBkk()): Promise<FollowUpView[]> {
  const rows = await db
    .select({ f: aiFollowUps, symbol: instruments.symbol })
    .from(aiFollowUps)
    .leftJoin(instruments, eq(instruments.id, aiFollowUps.instrumentId))
    .where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.status, 'OPEN'), like(aiFollowUps.key, `${NOW_KEY_PREFIX}%`), lte(aiFollowUps.dueDate, today)))
    .orderBy(asc(aiFollowUps.createdAt))
  return rows.map((r) => toView(r.f, r.symbol))
}

export async function cancelFollowUp(userId: string, id: string): Promise<void> {
  const rows = await db
    .update(aiFollowUps)
    .set({ status: 'CANCELLED', resolvedAt: new Date(), result: 'ยกเลิกโดยผู้ใช้' })
    .where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.id, id), eq(aiFollowUps.status, 'OPEN')))
    .returning({ id: aiFollowUps.id })
  if (!rows.length) throw notFound('ไม่พบนัดที่ยังเปิดอยู่')
}

/** Daily: OPEN follow-ups overdue by more than FOLLOW_UP_EXPIRE_DAYS → EXPIRED. */
export async function expireFollowUps(userId: string, today: ISODate): Promise<number> {
  const rows = await db
    .update(aiFollowUps)
    .set({ status: 'EXPIRED', resolvedAt: new Date(), result: sql`coalesce(${aiFollowUps.result}, 'ไม่ได้รับผลการเช็คภายในเวลา')` })
    .where(and(eq(aiFollowUps.userId, userId), eq(aiFollowUps.status, 'OPEN'), lte(aiFollowUps.dueDate, addDays(today, -FOLLOW_UP_EXPIRE_DAYS))))
    .returning({ id: aiFollowUps.id })
  return rows.length
}
