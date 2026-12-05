/**
 * PORT rule evaluator (G3 exception-based):
 *  - PENDING_TRANSACTION  draft transactions (BR-08) that have been waiting > 3 days for the
 *                         user to confirm or cancel them
 *  - DATA_STALE           holdings whose market price is stale (MKT-07) — values on screen may be off
 * Both resolve themselves as soon as the condition is no longer true.
 */
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, portfolios, transactions } from '@/db/schema'
import { addDays, diffDays, todayBkk } from '@/domain/dates'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'

export const PENDING_GRACE_DAYS = 3
const PENDING_PREFIX = 'pending-tx:'
/** re-raised each month if the user dismissed it but prices are still stale */
const STALE_PREFIX = 'data-stale:prices'

const TYPE_TH: Record<string, string> = {
  BUY: 'ซื้อ',
  SELL: 'ขาย',
  SWITCH_OUT: 'สับเปลี่ยนออก',
  SWITCH_IN: 'สับเปลี่ยนเข้า',
  DIVIDEND: 'ปันผล',
  DEPOSIT: 'ฝากเงิน',
  WITHDRAW: 'ถอนเงิน',
}

async function evaluatePending(ctx: RuleContext): Promise<void> {
  const drafts = await db
    .select({ tx: transactions, portfolioName: portfolios.name, symbol: instruments.symbol })
    .from(transactions)
    .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(and(eq(transactions.userId, ctx.userId), eq(transactions.status, 'PENDING_CONFIRM')))

  // one action per draft; the two legs of a fund switch share one
  const groups = new Map<string, typeof drafts>()
  for (const d of drafts) {
    const key = d.tx.linkGroupId ?? d.tx.id
    groups.set(key, [...(groups.get(key) ?? []), d])
  }

  const keep: string[] = []
  for (const [groupKey, legs] of groups) {
    const createdDay = todayBkk(legs.reduce((min, l) => (l.tx.createdAt < min ? l.tx.createdAt : min), legs[0]!.tx.createdAt))
    const waiting = diffDays(createdDay, ctx.today)
    if (waiting <= PENDING_GRACE_DAYS) continue
    const first = legs.find((l) => l.tx.type === 'SWITCH_OUT') ?? legs[0]!
    const what =
      legs.length > 1
        ? `สับเปลี่ยน ${legs.map((l) => l.symbol).filter(Boolean).join(' → ')}`
        : `${TYPE_TH[first.tx.type] ?? first.tx.type}${first.symbol ? ` ${first.symbol}` : ''}`
    const dedupeKey = `${PENDING_PREFIX}${groupKey}`
    keep.push(dedupeKey)
    await upsertAction(ctx.userId, {
      source: 'RULE',
      kind: 'PENDING_TRANSACTION',
      severity: 'NORMAL',
      title: `รายการ "${what}" รอยืนยันมา ${waiting} วันแล้ว`,
      body:
        `รายการร่างในพอร์ต ${first.portfolioName} ยังไม่ถูกนับในพอร์ตจนกว่าคุณจะยืนยัน ` +
        `ถ้าทำรายการที่โบรกเกอร์/บลจ. แล้ว กดยืนยันพร้อมใส่วันที่ จำนวน และราคาจริง — ถ้าเปลี่ยนใจไม่ทำ กดยกเลิกได้เลย`,
      ref: {
        portfolioId: first.tx.portfolioId,
        instrumentId: first.tx.instrumentId ?? undefined,
        href: routes.transactions({ status: 'PENDING_CONFIRM' }),
      },
      payload: { transactionIds: legs.map((l) => l.tx.id), waitingDays: waiting },
      dedupeKey,
      dueDate: addDays(createdDay, PENDING_GRACE_DAYS),
    })
  }
  await resolveActions(ctx.userId, PENDING_PREFIX, keep)
}

async function evaluateStale(ctx: RuleContext): Promise<void> {
  // the same instrument can be held in several portfolios — report it once
  const stale = [...new Map(ctx.valuation.staleHoldings.map((s) => [s.instrumentId, s])).values()]
  if (stale.length === 0) {
    await resolveActions(ctx.userId, STALE_PREFIX, [])
    return
  }
  const dedupeKey = `${STALE_PREFIX}:${ctx.today.slice(0, 7)}`
  const names = stale.slice(0, 5).map((s) => s.symbol).join(', ') + (stale.length > 5 ? ` และอีก ${stale.length - 5} ตัว` : '')
  const oldest = stale.map((s) => s.priceDate).filter((d): d is string => !!d).sort()[0]
  await upsertAction(ctx.userId, {
    source: 'SYSTEM',
    kind: 'DATA_STALE',
    severity: 'NORMAL',
    title: stale.length === 1 ? `ราคา ${stale[0]!.symbol} ไม่อัปเดตมาหลายวัน` : `ราคา ${stale.length} หลักทรัพย์ไม่อัปเดตมาหลายวัน`,
    body:
      `${names} ${oldest ? `ใช้ราคาล่าสุดเมื่อ ${formatDate(oldest, 'th')}` : 'ยังไม่มีราคาเลย (ตีมูลค่าตามต้นทุน)'} ` +
      `มูลค่าพอร์ตที่เห็นจึงอาจคลาดเคลื่อน ลองดึงราคาใหม่ในหน้าตั้งค่าระบบ หรือเปิดหน้าหลักทรัพย์เพื่อตรวจชื่อย่อ/กรอกราคาเอง`,
    ref: {
      instrumentId: stale.length === 1 ? stale[0]!.instrumentId : undefined,
      href: stale.length === 1 ? routes.instrument(stale[0]!.instrumentId) : routes.settingsSystem(),
    },
    payload: { instruments: stale },
    dedupeKey,
  })
  await resolveActions(ctx.userId, STALE_PREFIX, [dedupeKey])
}

export async function evaluate(ctx: RuleContext): Promise<void> {
  await evaluatePending(ctx)
  await evaluateStale(ctx)
}
