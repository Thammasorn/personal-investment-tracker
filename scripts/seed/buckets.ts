/**
 * Demo seed for SINK. The buckets themselves (ลดหย่อนปลายปี with a TISCO position due ~20 Dec,
 * ประกันชีวิต + สุขภาพ) are created in `seed-demo.ts`; this runs the bucket rule evaluator so the
 * inbox shows the real items (GLIDE_DOWN, BUCKET_DUE, …) right after seeding. Idempotent.
 */
import { evaluate } from '@/server/buckets/rules'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import type { SeedContext } from '../seed-demo'

export async function seed(ctx: SeedContext): Promise<void> {
  const { userId, today } = ctx
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  await evaluate({ userId, today, valuation, settings })
}
