/**
 * Rule engine orchestrator (G3 "exception-based"). Each module owns
 * `src/server/<module>/rules.ts` exporting `evaluate(ctx)`, which inspects the current state
 * and calls `upsertAction` / `resolveActions` (see ./inbox). Evaluators must be idempotent
 * and must not throw for "nothing to do".
 */
import { todayBkk, type ISODate } from '@/domain/dates'
import { wakeSnoozed } from './inbox'
import { getSettings, type Settings } from './settings'
import { computeValuation, type Valuation } from './valuation'

export type RuleContext = {
  userId: string
  today: ISODate
  valuation: Valuation
  settings: Settings
}

export type RuleEvaluator = (ctx: RuleContext) => Promise<void>

const MODULES: { name: string; load: () => Promise<{ evaluate: RuleEvaluator }> }[] = [
  { name: 'portfolio', load: () => import('@/server/portfolio/rules') },
  { name: 'goals', load: () => import('@/server/goals/rules') },
  { name: 'watch', load: () => import('@/server/watch/rules') },
  { name: 'tax', load: () => import('@/server/tax/rules') },
  { name: 'buckets', load: () => import('@/server/buckets/rules') },
  { name: 'alerts', load: () => import('@/server/alerts/rules') },
  { name: 'ai', load: () => import('@/server/ai/rules') },
  { name: 'review', load: () => import('@/server/review/rules') },
  { name: 'ideas', load: () => import('@/server/ideas/rules') },
]

export type RuleRunResult = { module: string; ok: boolean; error?: string }[]

export async function runRules(userId: string, opts: { today?: ISODate } = {}): Promise<RuleRunResult> {
  const today = opts.today ?? todayBkk()
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  const ctx: RuleContext = { userId, today, valuation, settings }
  await wakeSnoozed(userId, today)
  const results: RuleRunResult = []
  for (const m of MODULES) {
    try {
      const mod = await m.load()
      await mod.evaluate(ctx)
      results.push({ module: m.name, ok: true })
    } catch (err) {
      console.error(`[rules] ${m.name} failed`, err)
      results.push({ module: m.name, ok: false, error: err instanceof Error ? err.message : String(err) })
    }
  }
  return results
}
