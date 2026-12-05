/**
 * REVIEW_DUE (REV-01 / REV-02): reminds the user when this week's review is not done by Sunday
 * (the due day — the AI weekly report lands on Saturday) or this month's review is not done by
 * the 3rd. One card per period (`review:weekly:2026-W49`, `review:monthly:2026-12`); cards of
 * finished or past periods expire.
 */
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { periodFor, reviewDedupeKey, shouldRemind, type WizardKind } from './periods'
import { getSession } from './sessions'

const COPY: Record<WizardKind, { title: string; body: (due: string) => string; href: () => string }> = {
  WEEKLY: {
    title: 'ถึงเวลาทบทวนประจำสัปดาห์ (5 นาที)',
    body: (due) =>
      `ยังไม่ได้ทบทวนสัปดาห์นี้ — ควรทำภายในเย็น${due}: ดูผลสัปดาห์ เคลียร์รายการที่ค้าง และอ่านสรุปจาก AI ใช้เวลาราว 5 นาที ช่วยให้ไม่พลาดเรื่องที่ต้องตัดสินใจ`,
    href: () => routes.reviewSession('weekly'),
  },
  MONTHLY: {
    title: 'ถึงเวลาทบทวนประจำเดือน (15 นาที)',
    body: (due) =>
      `ยังไม่ได้ทบทวนเดือนนี้ (ควรทำภายใน${due}): เช็กความคืบหน้าเป้าหมาย สัดส่วนพอร์ต หุ้นรายตัวที่ควรเก็บ/ลด กองลดหย่อน และแผนเงินพักรอจ่าย ใช้เวลาราว 15 นาที`,
    href: () => routes.reviewSession('monthly'),
  },
}

export async function evaluate(ctx: RuleContext): Promise<void> {
  const keep: string[] = []
  for (const kind of ['WEEKLY', 'MONTHLY'] as const) {
    const period = periodFor(kind, ctx.today)
    const session = await getSession(ctx.userId, kind, period.periodKey)
    if (!shouldRemind(period, !!session?.completedAt, ctx.today)) continue
    const key = reviewDedupeKey(kind, period.periodKey)
    const copy = COPY[kind]
    await upsertAction(ctx.userId, {
      source: 'SYSTEM',
      kind: 'REVIEW_DUE',
      severity: 'NORMAL',
      title: copy.title,
      body: copy.body(formatDate(period.dueDate, 'th', 'long')),
      ref: { href: copy.href() },
      payload: { reviewKind: kind, periodKey: period.periodKey },
      dedupeKey: key,
      dueDate: period.dueDate,
      notify: true,
    })
    keep.push(key)
  }
  await resolveActions(ctx.userId, 'review:', keep)
}
