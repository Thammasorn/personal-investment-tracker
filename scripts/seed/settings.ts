/**
 * Demo seed for ACC+SET: a short risk-assessment history (ACC-03) that matches the demo
 * owner's level 4, so /settings/risk shows a result and a history. Idempotent.
 */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { riskAssessments, userSettings } from '@/db/schema'
import { scoreRisk, type RiskQuestionId } from '@/modules/settings/riskProfile'
import type { SeedContext } from '../seed-demo'

const EARLIER: Record<RiskQuestionId, number> = { age: 4, horizon: 3, income: 3, emergency: 2, share: 2, experience: 3, goal: 3, drop20: 2, maxLoss: 2, tradeoff: 3 }
const LATEST: Record<RiskQuestionId, number> = { age: 4, horizon: 4, income: 3, emergency: 3, share: 3, experience: 4, goal: 3, drop20: 3, maxLoss: 3, tradeoff: 3 }

export async function seed(ctx: SeedContext): Promise<void> {
  await db.delete(riskAssessments).where(eq(riskAssessments.userId, ctx.userId))
  const now = Date.now()
  const rows = [
    { answers: EARLIER, createdAt: new Date(now - 200 * 86_400_000) },
    { answers: LATEST, createdAt: new Date(now - 12 * 86_400_000) },
  ].map((r) => ({ userId: ctx.userId, ...r, ...scoreRisk(r.answers) }))
  await db.insert(riskAssessments).values(rows)
  await db.update(userSettings).set({ riskLevel: rows.at(-1)!.level }).where(eq(userSettings.userId, ctx.userId))
}
