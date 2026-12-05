/**
 * Demo seed for PORT: two draft transactions waiting for confirmation (BR-08 — one older than
 * 3 days so PENDING_TRANSACTION fires) and a saved broker column mapping for the CSV import
 * (PORT-06). Idempotent: previous demo drafts / the mapping are replaced.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { importMappings, transactions } from '@/db/schema'
import { addDays } from '@/domain/dates'
import { createTransaction, deleteTransactions } from '@/server/core/ledger-write'
import type { SeedContext } from '../seed-demo'

/** marks the rows this seed owns (meta.demoSeed) so a re-run replaces them */
const TAG = 'port-draft'

export async function seed(ctx: SeedContext): Promise<void> {
  const old = await db
    .select({ id: transactions.id, meta: transactions.meta })
    .from(transactions)
    .where(and(eq(transactions.userId, ctx.userId), inArray(transactions.status, ['PENDING_CONFIRM', 'CANCELLED'])))
  const mine = old.filter((r) => (r.meta as Record<string, unknown> | null)?.demoSeed === TAG).map((r) => r.id)
  if (mine.length) await deleteTransactions(ctx.userId, mine)

  const th = ctx.portfolioId('th')
  const us = ctx.portfolioId('us')
  const fiveDaysAgo = addDays(ctx.today, -5)
  const older = await createTransaction(ctx.userId, {
    portfolioId: th,
    instrumentId: ctx.instrumentId('PTT'),
    type: 'BUY',
    tradeDate: fiveDaysAgo,
    quantity: 300,
    price: ctx.price('PTT', fiveDaysAgo),
    fee: 25,
    status: 'PENDING_CONFIRM',
    source: 'AI_DRAFT',
    note: 'ซื้อเพิ่มตามแผน rebalance',
    meta: { demoSeed: TAG },
  })
  // make the draft look 5 days old so the "waiting too long" rule has something to show
  await db.update(transactions).set({ createdAt: new Date(Date.now() - 5 * 86_400_000) }).where(eq(transactions.id, older.id))

  await createTransaction(ctx.userId, {
    portfolioId: us,
    instrumentId: ctx.instrumentId('VOO'),
    type: 'BUY',
    tradeDate: ctx.today,
    quantity: 2,
    price: ctx.price('VOO', ctx.today),
    status: 'PENDING_CONFIRM',
    source: 'AI_DRAFT',
    note: 'DCA รายเดือน',
    meta: { demoSeed: TAG },
  })

  await db.delete(importMappings).where(and(eq(importMappings.userId, ctx.userId), eq(importMappings.name, 'InnovestX')))
  await db.insert(importMappings).values({
    userId: ctx.userId,
    name: 'InnovestX',
    mapping: {
      columns: { date: 'วันที่', type: 'ประเภท', symbol: 'หุ้น', quantity: 'จำนวนหุ้น', price: 'ราคา', fee: 'ค่าคอม', note: 'หมายเหตุ' },
      dateFormat: 'DMY',
      typeMap: { 'Buy-Market': 'BUY', 'Sell-Market': 'SELL' },
    },
  })
}
