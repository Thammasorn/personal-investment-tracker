import { withApiToken } from '@/server/ai/http'
import { buildGoalContext } from '@/server/goals'

export const dynamic = 'force-dynamic'

/**
 * GOAL-10 (proposed): what Claude reads before proposing how to reach a goal without too much
 * risk (scope ai:read) — the goal and its plan, the money behind it, the risk model, the Monte
 * Carlo now and the mix options. `?goal=<id>` for one goal; without it, every goal with an open
 * "ขอ AI ช่วยปรับพอร์ต" request. Shape: `GoalContext`.
 */
export const GET = withApiToken('ai:read', async (ctx) => {
  const goal = new URL(ctx.req.url).searchParams.get('goal')
  return { ok: true, ...(await buildGoalContext(ctx.userId, goal || null)) }
})
