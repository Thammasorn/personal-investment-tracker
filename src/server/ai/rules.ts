/**
 * AI rule evaluator (AI-10). AI_STALE: a report type that is enabled in Settings → `aiSchedule`
 * has not arrived within its period + grace days, so the Claude scheduled task may have stopped.
 * Only evaluated while the user has an active API token (the integration is set up); until the
 * first report arrives the period counts from the first token's creation.
 *
 * Dedupe key: `ai:stale:<type>:<date of last report | none>` — a new report changes the key and
 * the old warning expires.
 *
 * AI-15: open follow-ups overdue by FOLLOW_UP_EXPIRE_DAYS without an answer are expired here too.
 * AI-18: so are questions left for the AI that nobody answered within QUESTION_EXPIRE_DAYS.
 *
 * A run the runner itself reported as failed (POST /api/ai/runs) is raised right away as
 * `ai:run-failed:<type>:<date>` — no need to wait for the grace period, and the user sees the
 * reason in the app instead of in a log file. It clears once a later run of that type succeeds.
 */
import { eq, max, min, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiReports, apiTokens } from '@/db/schema'
import { AI_STALE_GRACE_DAYS, REPORT_TYPE_LABEL, effectivePeriodDays, resolveSchedule, staleDays } from '@/domain/ai-report'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import { AI_REPORT_TYPES, type AiReportType } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { reconcileAiActions } from './dedupe'
import { expireFollowUps } from './followups'
import { expireQuestions } from './questions'
import { listAiRuns } from './status'

const PREFIX = 'ai:stale:'
const FAILED_PREFIX = 'ai:run-failed:'
/** a failed run older than this is no longer worth a card — the stale check covers it */
const FAILED_RUN_DAYS = 3

export async function evaluate(ctx: RuleContext): Promise<void> {
  const { userId, today } = ctx
  await expireFollowUps(userId, today)
  await expireQuestions(userId, today)
  // one open card per AI subject; rule cards (evaluated before this module) absorb AI duplicates
  await reconcileAiActions(userId, { valuation: ctx.valuation })
  const [tok] = await db
    .select({ first: min(apiTokens.createdAt), active: sql<number>`count(*) filter (where ${apiTokens.revokedAt} is null and (${apiTokens.expiresAt} is null or ${apiTokens.expiresAt} > now()))::int` })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
  if (!tok?.active) {
    await resolveActions(userId, PREFIX, [])
    await resolveActions(userId, FAILED_PREFIX, [])
    return
  }
  await evaluateFailedRuns(userId, today)
  const since: ISODate | null = tok.first ? todayBkk(tok.first) : null
  const schedule = resolveSchedule(ctx.settings.aiSchedule)
  const lastRows = await db
    .select({ type: aiReports.type, last: max(aiReports.receivedAt) })
    .from(aiReports)
    .where(eq(aiReports.userId, userId))
    .groupBy(aiReports.type)
  const last = new Map<AiReportType, ISODate>(lastRows.filter((r) => r.last).map((r) => [r.type, todayBkk(r.last!)]))

  const keep: string[] = []
  for (const type of AI_REPORT_TYPES) {
    const entry = schedule[type]
    const lastDate = last.get(type) ?? null
    const late = staleDays({ type, entry, last: lastDate, since, today })
    if (late === null) continue
    const key = `${PREFIX}${type}:${lastDate ?? 'none'}`
    keep.push(key)
    const label = REPORT_TYPE_LABEL[type].th
    const period = effectivePeriodDays(type, entry.everyDays, today)
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'AI_STALE',
      severity: 'NORMAL',
      title: `ยังไม่ได้รับ${label}จาก Claude — งานตั้งเวลาอาจหยุดทำงาน`,
      body: [
        lastDate
          ? `${label}ฉบับล่าสุดมาถึงเมื่อ ${lastDate} ปกติควรได้ทุก ${period} วัน ตอนนี้ช้าไป ${late} วันแล้ว`
          : `ตั้งค่าไว้ว่าจะได้${label}ทุก ${period} วัน แต่ยังไม่เคยได้รับเลย`,
        'สาเหตุที่พบบ่อย: token หมดอายุหรือถูกยกเลิก, งานตั้งเวลาใน Claude ถูกปิด, เครื่องที่รันสคริปต์ปิดอยู่ หรือ URL ของแอปเปลี่ยน',
        'ดูสถานะและขั้นตอนตรวจที่หน้า "เชื่อมต่อ & ตั้งค่า" ของงานวิจัย AI — ถ้าเลิกใช้รายงานประเภทนี้แล้ว ปิดรอบที่คาดหวังได้ในหน้าเดียวกัน',
      ].join('\n'),
      ref: { href: routes.aiPrompts() },
      payload: { lastReceived: lastDate, expectedEveryDays: period, daysLate: late, graceDays: AI_STALE_GRACE_DAYS },
      dedupeKey: key,
    })
  }
  await resolveActions(userId, PREFIX, keep)
}

async function evaluateFailedRuns(userId: string, today: ISODate): Promise<void> {
  const latest = new Map<string, Awaited<ReturnType<typeof listAiRuns>>[number]>()
  for (const r of await listAiRuns(userId, 30)) if (!latest.has(r.type)) latest.set(r.type, r)
  const keep: string[] = []
  for (const run of latest.values()) {
    const date = todayBkk(new Date(run.startedAt))
    if (run.status !== 'FAILED' || date < addDays(today, -FAILED_RUN_DAYS)) continue
    const key = `${FAILED_PREFIX}${run.type}:${date}`
    keep.push(key)
    const label = run.type === 'ON_DEMAND' ? 'การวิเคราะห์ตามคำขอ' : (REPORT_TYPE_LABEL[run.type as AiReportType]?.th ?? run.type)
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'AI_STALE',
      severity: 'NORMAL',
      title: `Claude รัน${label}ไม่สำเร็จ`,
      body: [
        `รอบวันที่ ${date} จบด้วยข้อผิดพลาด${run.message ? `: ${run.message}` : ''}`,
        'สาเหตุที่พบบ่อย: รหัสเชื่อมต่อ (token) หมดอายุหรือถูกยกเลิก, Claude Code บนเครื่องหลุดจากการล็อกอิน, หรือรายงานที่ส่งมาไม่ตรงรูปแบบ',
        'เปิดหน้า "เชื่อมต่อ & ตั้งค่า" เพื่อดูสถานะและขั้นตอนตรวจ — รอบถัดไปที่สำเร็จจะปิดเรื่องนี้ให้เอง',
      ].join('\n'),
      ref: { href: routes.aiPrompts() },
      dedupeKey: key,
    })
  }
  await resolveActions(userId, FAILED_PREFIX, keep)
}
