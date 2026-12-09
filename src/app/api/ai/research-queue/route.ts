import { withApiToken } from '@/server/ai/http'
import { goalIdOfRequest, isGoalRequest, listPendingRequests } from '@/server/ai/followups'
import { countUrgentQuestions } from '@/server/ai/questions'
import { buildResearchQueue } from '@/server/ai/research'

export const dynamic = 'force-dynamic'

/**
 * AI-15 (proposed): what the daily research run should look at today (scope ai:read) — every
 * researchable holding / buy-plan instrument with depth NEWS or FULL, the user's frameworks and
 * per-instrument instructions, and the follow-ups that are due.
 *
 * AI-17 (proposed), for the on-demand runner:
 *   ?pending=1        only how many "ขอให้ AI วิเคราะห์" requests and urgent questions (AI-18) wait (cheap —
 *                     polled every few minutes), and `next`: which run goes first — GOAL_PLAN_REVIEW (GOAL-10,
 *                     with `goal_id`) when a goal review is waiting, else DAILY_ASSET_RESEARCH for instrument
 *                     requests, else QUESTION_ANSWERS. Every one of these runs answers the open questions too
 *   ?only=requested   the queue cut down to those requests
 */
export const GET = withApiToken('ai:read', async (ctx) => {
  const p = new URL(ctx.req.url).searchParams
  if (p.get('pending')) {
    const [pending, questions] = await Promise.all([listPendingRequests(ctx.userId), countUrgentQuestions(ctx.userId)])
    const goal = pending.find(isGoalRequest)
    return {
      ok: true,
      pending: pending.length + questions,
      symbols: pending.map((f) => f.symbol).filter(Boolean),
      questions,
      next: goal ? 'GOAL_PLAN_REVIEW' : pending.length ? 'DAILY_ASSET_RESEARCH' : questions ? 'QUESTION_ANSWERS' : null,
      goal_id: goal ? goalIdOfRequest(goal) : null,
    }
  }
  return { ok: true, ...(await buildResearchQueue(ctx.userId, { only: p.get('only') === 'requested' ? 'requested' : undefined })) }
})
