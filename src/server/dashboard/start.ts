/**
 * "เริ่มต้นใช้งาน" checklist on the dashboard: the few set-up steps that make the rest of the app
 * work (a portfolio, a first transaction, a goal, a target allocation) plus the optional Claude
 * connection. Everything is read from what the user already has — nothing to tick by hand.
 */
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { apiTokens, goals, investmentPolicies, portfolios, transactions } from '@/db/schema'

export type StartStepKey = 'portfolio' | 'transaction' | 'goal' | 'plan' | 'ai'

export type StartChecklist = {
  steps: { key: StartStepKey; done: boolean; optional: boolean }[]
  /** every required step is done — the card is no longer shown */
  complete: boolean
  /** where "ตั้งสัดส่วนเป้าหมาย" and "บันทึกรายการแรก" lead: the user's first portfolio */
  firstPortfolioId: string | null
}

export async function getStartChecklist(userId: string): Promise<StartChecklist> {
  const [pf, [tx], [goal], [plan], [token]] = await Promise.all([
    db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.userId, userId)).orderBy(portfolios.createdAt).limit(1),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.status, 'CONFIRMED'))),
    db.select({ n: sql<number>`count(*)::int` }).from(goals).where(eq(goals.userId, userId)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(investmentPolicies)
      .innerJoin(portfolios, eq(portfolios.id, investmentPolicies.portfolioId))
      .where(and(eq(portfolios.userId, userId), eq(investmentPolicies.isCurrent, true), sql`jsonb_array_length(${investmentPolicies.targetAllocation}) > 0`)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(apiTokens)
      .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt), or(isNull(apiTokens.expiresAt), sql`${apiTokens.expiresAt} > now()`))),
  ])
  const steps: StartChecklist['steps'] = [
    { key: 'portfolio', done: pf.length > 0, optional: false },
    { key: 'transaction', done: (tx?.n ?? 0) > 0, optional: false },
    { key: 'goal', done: (goal?.n ?? 0) > 0, optional: false },
    { key: 'plan', done: (plan?.n ?? 0) > 0, optional: false },
    { key: 'ai', done: (token?.n ?? 0) > 0, optional: true },
  ]
  return { steps, complete: steps.every((s) => s.done || s.optional), firstPortfolioId: pf[0]?.id ?? null }
}
