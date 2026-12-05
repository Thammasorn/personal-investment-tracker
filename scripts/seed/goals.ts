/**
 * Demo data for GOAL: a second IPS version for the US portfolio (GOAL-06 history with a reason),
 * the IPS default alert rules for every seeded policy (ALERT-05), and one run of the GOAL rule
 * evaluator so drift / drawdown / DCA action items exist right away (GOAL-05).
 * Idempotent: the base seed recreates portfolios (and so policies) on every run.
 */
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { investmentPolicies } from '@/db/schema'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { getPolicy, savePolicy, syncIpsAlertRules } from '@/server/goals/policy'
import { evaluate } from '@/server/goals/rules'
import type { SeedContext } from '../seed-demo'

export async function seed(ctx: SeedContext) {
  const { userId } = ctx
  for (const key of ['us', 'th', 'tax'] as const) {
    const portfolioId = ctx.portfolioId(key)
    const [row] = await db
      .select()
      .from(investmentPolicies)
      .where(and(eq(investmentPolicies.portfolioId, portfolioId), eq(investmentPolicies.isCurrent, true)))
    if (row) await syncIpsAlertRules(db, userId, portfolioId, row)
  }

  // GOAL-06: version 2 of the US plan, with the reason for the change
  const us = await getPolicy(userId, ctx.portfolioId('us'))
  if (us && us.version === 1) {
    await savePolicy(userId, us.portfolioId, {
      templateKey: us.templateKey,
      objective: us.objective,
      horizonMonths: us.horizonMonths,
      rebalanceBandPct: us.rebalanceBandPct,
      maxHoldings: us.maxHoldings,
      drawdownLimitPct: us.drawdownLimitPct,
      monthlyDca: us.monthlyDca,
      dcaDay: us.dcaDay,
      dcaFirst: true,
      targetAllocation: us.targetAllocation,
      changeReason: 'ใช้เงิน DCA เติมตัวที่ต่ำกว่าเป้าก่อน จะได้ขายน้อยลง ลดค่าธรรมเนียมและภาษี',
    })
  }

  const [valuation, settings] = await Promise.all([computeValuation(userId, { today: ctx.today }), getSettings(userId)])
  await evaluate({ userId, today: ctx.today, valuation, settings })
}
