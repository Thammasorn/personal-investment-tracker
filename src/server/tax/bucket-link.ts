/**
 * TAX-03 ↔ SINK-08: the tax plan is the source of truth for a bucket saved for it. The plan says
 * how much is still to buy and by when; `syncBucketToTaxPlan` copies that onto the bucket so the
 * bucket page and the tax page report the same shortfall.
 */
import type { ISODate } from '@/domain/dates'
import { updateBucket } from '@/server/buckets/mutations'
import { computeValuation, getValuation } from '@/server/core/valuation'
import { invalid, notFound } from '@/server/errors'
import { getTaxFacts } from './facts'
import { buildTaxPlanner } from './planner'

export type TaxBucketSync = { bucketId: string; targetAmount: number; dueDate: ISODate }

export async function syncBucketToTaxPlan(userId: string, taxYear: number, bucketId: string, opts: { today?: ISODate } = {}): Promise<TaxBucketSync> {
  const [valuation, facts] = await Promise.all([opts.today ? computeValuation(userId, { today: opts.today }) : getValuation(userId), getTaxFacts(userId)])
  const view = await buildTaxPlanner(userId, taxYear, { valuation, facts, today: opts.today })
  const plan = view.plan
  if (!plan || !plan.bucket || plan.bucket.id !== bucketId) throw notFound('เงินพักนี้ไม่ได้ผูกกับแผนลดหย่อนปีนี้')
  if (!(plan.remaining > 0)) throw invalid('แผนปีนี้ซื้อครบแล้ว ไม่มียอดที่ต้องพักเงินเพิ่ม')
  const dueDate = plan.bucket.dueDate > plan.endDate ? plan.endDate : plan.bucket.dueDate
  await updateBucket(userId, { id: bucketId, targetAmount: plan.remaining, dueDate })
  return { bucketId, targetAmount: plan.remaining, dueDate }
}
