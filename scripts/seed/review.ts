/**
 * Demo data for REV (+ NOTE-14): a few decision-journal entries and the previous week's and
 * month's reviews already finished (so the hub shows history and their REVIEW note pages exist),
 * while this week's / month's reviews stay due. Idempotent.
 */
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { journalEntries } from '@/db/schema'
import { addDays, addMonths } from '@/domain/dates'
import { addJournalEntry } from '@/server/core/journal'
import { finishReview } from '@/server/review/finish'
import { periodFor } from '@/server/review/periods'
import type { SeedContext } from '../seed-demo'

export async function seed(ctx: SeedContext) {
  const { userId, today } = ctx

  const entries = [
    {
      kind: 'BUY',
      note: 'ซื้อ VOO เพิ่มตามแผน DCA รายเดือน แม้ตลาดย่อลง — ถือยาว 10 ปีขึ้นไป ไม่จับจังหวะ',
      mood: 'CALM',
      ref: { instrumentId: ctx.instrumentId('VOO'), portfolioId: ctx.portfolioId('us') },
    },
    {
      kind: 'NOTE',
      note: 'อ่านงบไตรมาสของ PTT แล้ว กำไรลดลงแต่ปันผลยังตามเป้า 5% — ยังไม่ต้องทำอะไร ทบทวนอีกครั้งหลังงบปี',
      mood: 'UNSURE',
      ref: { instrumentId: ctx.instrumentId('PTT'), portfolioId: ctx.portfolioId('th') },
    },
    {
      kind: 'SELL',
      note: 'ขาย TSLA บางส่วนเพราะน้ำหนักเกินกรอบที่ตั้งไว้ ไม่ใช่เพราะข่าว — กลับมาอยู่ในแผน',
      mood: 'ANXIOUS',
      ref: { instrumentId: ctx.instrumentId('TSLA'), portfolioId: ctx.portfolioId('us') },
    },
  ]
  for (const e of entries) {
    const [exists] = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.note, e.note)))
    if (!exists) await addJournalEntry(userId, e)
  }

  // last week's and last month's reviews are done (history + REVIEW note pages)
  const lastWeek = periodFor('WEEKLY', addDays(today, -7))
  await finishReview(userId, 'WEEKLY', lastWeek.periodKey, {
    step: 4,
    note: 'ตลาดผันผวนตามข่าวดอกเบี้ย แต่พอร์ตยังอยู่ในกรอบ — ไม่ทำอะไรเพิ่ม รอ DCA รอบหน้า',
  })
  const lastMonth = periodFor('MONTHLY', addMonths(today, -1))
  await finishReview(userId, 'MONTHLY', lastMonth.periodKey, {
    step: 6,
    ipsChange: false,
    note: 'เป้าเกษียณยังตามแผน ลดหย่อนปีนี้ต้องซื้อ RMF เพิ่มก่อนสิ้นปี',
  })
}
