import { withApiToken } from '@/server/ai/http'
import { buildQuestionsForAi } from '@/server/ai/questions'

export const dynamic = 'force-dynamic'

/**
 * AI-18 (proposed): the questions, opinions and requests the owner left for the AI that still wait
 * (scope ai:read) — at most 8 per call, urgent first. Each comes with `scope` (where it was asked),
 * `thread` (earlier turns), `context` (the facts of that place) and `read_more` (what to GET when the
 * context is not enough). Answer them in `question_answers` of the report this run sends.
 */
export const GET = withApiToken('ai:read', async (ctx) => ({ ok: true, ...(await buildQuestionsForAi(ctx.userId, { count: true })) }))
