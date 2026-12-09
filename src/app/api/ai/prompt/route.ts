import { AI_REPORT_TYPES, type AiReportType } from '@/domain/enums'
import { buildPrompt } from '@/modules/ai/prompts'
import { reply, withApiToken } from '@/server/ai/http'

export const dynamic = 'force-dynamic'

/**
 * AI-07 / AI-13: the Prompt Library prompt of one report type as plain JSON (scope ai:read), used by
 * `scripts/claude-research.sh`. `?type=WEEKLY_PORTFOLIO_REVIEW&app_url=http://localhost:3210&token=$PORTRACKER_TOKEN`
 * — the token placeholder defaults to the literal `$PORTRACKER_TOKEN` so a headless run expands it from the environment.
 */
export const GET = withApiToken('ai:read', async (ctx) => {
  const p = new URL(ctx.req.url).searchParams
  const type = (p.get('type') ?? 'WEEKLY_PORTFOLIO_REVIEW').toUpperCase() as AiReportType
  if (!AI_REPORT_TYPES.includes(type)) return reply(422, { ok: false, code: 'INVALID_TYPE', error: `type ต้องเป็นหนึ่งใน ${AI_REPORT_TYPES.join(', ')}` })
  const appUrl = p.get('app_url') || new URL(ctx.req.url).origin
  const token = p.get('token') || '$PORTRACKER_TOKEN'
  // AI-17: the on-demand run uses the daily-research prompt cut down to what the user just asked for
  const onDemand = type === 'DAILY_ASSET_RESEARCH' && p.get('only') === 'requested'
  // GOAL-10: a goal review is about one goal (`goal=<id>`), or every goal with an open request
  const goalId = type === 'GOAL_PLAN_REVIEW' ? p.get('goal') : null
  return { ok: true, type, prompt: buildPrompt(type, { appUrl, token, onDemand, goalId }) }
})
