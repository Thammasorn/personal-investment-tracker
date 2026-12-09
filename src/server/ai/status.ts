/**
 * "Is Claude connected, and did the last run work?" — the AI status strip, the setup checklist
 * and the "ขอให้ AI วิเคราะห์" button all read this (AI-10, AI-17 proposed).
 *
 * Runs are reported by the runner itself (`scripts/claude-research.sh` → POST /api/ai/runs) and
 * kept in `job_runs` as `ai:<TYPE>` with the owner in `stats.userId`, so a failed run is visible
 * in the app instead of only in a log file on the server.
 */
import { and, desc, eq, gte, like, max, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiAuditLogs, aiQuestions, aiReports, apiTokens, jobRuns } from '@/db/schema'
import { todayBkk, type ISODate } from '@/domain/dates'
import { notFound } from '../errors'
import { listPendingRequests } from './followups'

const JOB_PREFIX = 'ai:'
/** a run that started and never reported back is treated as failed after this long */
const RUN_TIMEOUT_MS = 2 * 60 * 60 * 1000
/** the cron runner counts as "set up" while it has reported within this many days */
const RUNNER_SEEN_DAYS = 3

export type AiRunStatus = 'RUNNING' | 'OK' | 'FAILED'

export type AiRunView = {
  id: string
  /** report type, or ON_DEMAND */
  type: string
  status: AiRunStatus
  startedAt: string
  finishedAt: string | null
  message: string | null
}

type RunRow = typeof jobRuns.$inferSelect

function toRunView(r: RunRow, now = Date.now()): AiRunView {
  const timedOut = r.ok === null && now - r.startedAt.getTime() > RUN_TIMEOUT_MS
  return {
    id: r.id,
    type: r.job.slice(JOB_PREFIX.length),
    status: r.ok === true ? 'OK' : r.ok === false || timedOut ? 'FAILED' : 'RUNNING',
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    message: timedOut ? 'เริ่มรันแล้วแต่ไม่ได้รายงานผลกลับมา' : r.message,
  }
}

const ownedBy = (userId: string) => sql`${jobRuns.stats}->>'userId' = ${userId}`

/** The runner says a run started. Returns the id it must send back when the run ends. */
export async function startAiRun(userId: string, type: string): Promise<string> {
  const [row] = await db
    .insert(jobRuns)
    .values({ job: `${JOB_PREFIX}${type}`, stats: { userId } })
    .returning({ id: jobRuns.id })
  return row!.id
}

/** The runner says how the run ended. */
export async function finishAiRun(userId: string, runId: string, result: { ok: boolean; message?: string | null }): Promise<void> {
  const rows = await db
    .update(jobRuns)
    .set({ finishedAt: new Date(), ok: result.ok, message: result.message?.slice(0, 500) ?? null })
    .where(and(eq(jobRuns.id, runId), like(jobRuns.job, `${JOB_PREFIX}%`), ownedBy(userId)))
    .returning({ id: jobRuns.id })
  if (rows.length === 0) throw notFound('ไม่พบรอบการรันนี้')
}

/** Latest runs, newest first. */
export async function listAiRuns(userId: string, limit = 10): Promise<AiRunView[]> {
  const rows = await db
    .select()
    .from(jobRuns)
    .where(and(like(jobRuns.job, `${JOB_PREFIX}%`), ownedBy(userId)))
    .orderBy(desc(jobRuns.startedAt))
    .limit(limit)
  return rows.map((r) => toRunView(r))
}

/**
 * Where the connection stands, in the order a new user goes through it:
 *   NO_TOKEN → WAITING_CALL (token made, Claude has not called yet) → WAITING_REPORT → OK,
 *   or FAILED when the latest run reported a failure.
 */
export type AiStage = 'NO_TOKEN' | 'WAITING_CALL' | 'WAITING_REPORT' | 'OK' | 'FAILED'

export type AiStatus = {
  stage: AiStage
  hasToken: boolean
  /** latest successful call of the AI API / MCP endpoint */
  lastCallAt: string | null
  lastReportAt: string | null
  lastRun: AiRunView | null
  /** a run is in progress right now */
  running: AiRunView | null
  /** the on-this-machine runner has reported recently, so "ask now" requests get picked up */
  runnerSeen: boolean
  /** "ขอให้ AI วิเคราะห์" requests still waiting */
  pendingRequests: { id: string; instrumentId: string | null; symbol: string | null; task: string; createdAt: string }[]
  /** AI-18: questions left for the AI that wait for an answer */
  openQuestions: number
  /** AI-18: answers the owner has not read yet */
  unseenAnswers: number
}

export async function getAiStatus(userId: string, today: ISODate = todayBkk()): Promise<AiStatus> {
  const since = new Date(Date.now() - RUNNER_SEEN_DAYS * 86_400_000)
  const [[tok], [call], [report], runs, [seen], pending, [questions]] = await Promise.all([
    db
      .select({ active: sql<number>`count(*) filter (where ${apiTokens.revokedAt} is null and (${apiTokens.expiresAt} is null or ${apiTokens.expiresAt} > now()))::int` })
      .from(apiTokens)
      .where(eq(apiTokens.userId, userId)),
    db
      .select({ last: max(aiAuditLogs.createdAt) })
      .from(aiAuditLogs)
      .where(and(eq(aiAuditLogs.userId, userId), sql`${aiAuditLogs.status} < 400`)),
    db.select({ last: max(aiReports.receivedAt) }).from(aiReports).where(eq(aiReports.userId, userId)),
    listAiRuns(userId, 5),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(jobRuns)
      .where(and(like(jobRuns.job, `${JOB_PREFIX}%`), ownedBy(userId), gte(jobRuns.startedAt, since))),
    listPendingRequests(userId, today),
    db
      .select({
        open: sql<number>`count(*) filter (where ${aiQuestions.status} = 'OPEN')::int`,
        unseen: sql<number>`count(*) filter (where ${aiQuestions.status} = 'ANSWERED' and ${aiQuestions.seenAt} is null)::int`,
      })
      .from(aiQuestions)
      .where(eq(aiQuestions.userId, userId)),
  ])
  const hasToken = (tok?.active ?? 0) > 0
  const lastRun = runs[0] ?? null
  const stage: AiStage = !hasToken ? 'NO_TOKEN' : lastRun?.status === 'FAILED' ? 'FAILED' : report?.last ? 'OK' : call?.last ? 'WAITING_REPORT' : 'WAITING_CALL'
  return {
    stage,
    hasToken,
    lastCallAt: call?.last?.toISOString() ?? null,
    lastReportAt: report?.last?.toISOString() ?? null,
    lastRun,
    running: runs.find((r) => r.status === 'RUNNING') ?? null,
    runnerSeen: (seen?.n ?? 0) > 0,
    pendingRequests: pending.map((f) => ({ id: f.id, instrumentId: f.instrumentId, symbol: f.symbol, task: f.task, createdAt: f.createdAt })),
    openQuestions: questions?.open ?? 0,
    unseenAnswers: questions?.unseen ?? 0,
  }
}
