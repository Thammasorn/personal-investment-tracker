/**
 * IDEAS rule evaluator (IDEA-06 proposed): keeps the single "Claude has new ideas" inbox card in
 * step with the ideas table — open while the newest report still has undecided ideas, expired
 * otherwise. It decides nothing about any stock.
 */
import type { RuleContext } from '@/server/core/rules'
import { syncIdeasInbox } from './store'

export async function evaluate(ctx: RuleContext): Promise<void> {
  await syncIdeasInbox(ctx.userId)
}
