/**
 * Demo data for DASH + ALERT: upcoming dividend dates and a handful of the user's alert rules.
 * Inbox items come from the real module rule evaluators, run once by seed-demo after every
 * module seed (`finishDemo` in scripts/seed-demo.ts). Idempotent: rules / events are replaced.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { alertRules, dividendEvents } from '@/db/schema'
import { addDays } from '@/domain/dates'
import type { SeedContext } from '../seed-demo'

export async function seed(ctx: SeedContext) {
  const { userId, today } = ctx
  const id = ctx.instrumentId

  /* ── dividend calendar (DASH-05, DIVIDEND_XD rules) ── */
  const divs: { symbol: string; xd: number; pay: number | null; amount: string; currency: 'THB' | 'USD' }[] = [
    { symbol: 'PTT', xd: 3, pay: 19, amount: '0.90', currency: 'THB' },
    { symbol: 'KO', xd: 6, pay: 12, amount: '0.485', currency: 'USD' },
    { symbol: 'KBANK', xd: 10, pay: 26, amount: '2.50', currency: 'THB' },
    { symbol: 'ADVANC', xd: -9, pay: 5, amount: '6.90', currency: 'THB' },
    { symbol: 'VOO', xd: 16, pay: 21, amount: '1.74', currency: 'USD' },
  ]
  await db.delete(dividendEvents).where(
    and(
      eq(dividendEvents.source, 'demo'),
      inArray(
        dividendEvents.instrumentId,
        divs.map((d) => id(d.symbol)),
      ),
    ),
  )
  await db
    .insert(dividendEvents)
    .values(
      divs.map((d) => ({
        instrumentId: id(d.symbol),
        xdDate: addDays(today, d.xd),
        payDate: d.pay === null ? null : addDays(today, d.pay),
        amountPerUnit: d.amount,
        currency: d.currency,
        source: 'demo',
      })),
    )
    .onConflictDoNothing()

  /* ── the user's own alert rules (ALERT-01) ── */
  await db.delete(alertRules).where(and(eq(alertRules.userId, userId), eq(alertRules.origin, 'USER')))
  const round = (n: number) => Number(n.toFixed(n < 50 ? 1 : 0))
  await db.insert(alertRules).values([
    { userId, type: 'PRICE_BELOW', instrumentId: id('NVDA'), params: { price: round(ctx.price('NVDA', today) * 0.9) } },
    { userId, type: 'PRICE_ABOVE', instrumentId: id('AAPL'), params: { price: round(ctx.price('AAPL', today) * 1.08) } },
    { userId, type: 'PRICE_BELOW', instrumentId: id('CPALL'), params: { price: round(ctx.price('CPALL', today) * 1.02) } },
    { userId, type: 'DRAWDOWN_PCT', instrumentId: id('TSLA'), params: { pct: 25 } },
    { userId, type: 'DAILY_CHANGE_PCT', params: { pct: 6 } },
    { userId, type: 'DIVIDEND_XD', params: { daysBefore: 7 } },
  ])
}
