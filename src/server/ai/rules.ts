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
 */
import { eq, max, min, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiReports, apiTokens } from '@/db/schema'
import { AI_STALE_GRACE_DAYS, REPORT_TYPE_LABEL, effectivePeriodDays, resolveSchedule, staleDays } from '@/domain/ai-report'
import { todayBkk, type ISODate } from '@/domain/dates'
import { AI_REPORT_TYPES, type AiReportType } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { expireFollowUps } from './followups'

const PREFIX = 'ai:stale:'

export async function evaluate(ctx: RuleContext): Promise<void> {
  const { userId, today } = ctx
  await expireFollowUps(userId, today)
  const [tok] = await db
    .select({ first: min(apiTokens.createdAt), active: sql<number>`count(*) filter (where ${apiTokens.revokedAt} is null and (${apiTokens.expiresAt} is null or ${apiTokens.expiresAt} > now()))::int` })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
  if (!tok?.active) {
    await resolveActions(userId, PREFIX, [])
    return
  }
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
        'ตรวจที่หน้า Prompt Library (มีวิธีตั้งค่าและคำสั่งทดสอบ) และดู "การเรียกใช้ล่าสุด" ในหน้า API token — ถ้าเลิกใช้รายงานประเภทนี้แล้ว ปิดรอบที่คาดหวังได้ในหน้าเดียวกัน',
      ].join('\n'),
      ref: { href: routes.aiPrompts() },
      payload: { lastReceived: lastDate, expectedEveryDays: period, daysLate: late, graceDays: AI_STALE_GRACE_DAYS },
      dedupeKey: key,
    })
  }
  await resolveActions(userId, PREFIX, keep)
}
