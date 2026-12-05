/**
 * SINK — public server contract of the sinking-fund module.
 *
 *   getBucketSummaries(userId)   balance, target, due date, months left, ladder rung, projected
 *                                shortfall, volatile share, idle cash — dashboard / AI snapshot / tax plan
 *   getBucketDetail(userId, id)  everything the bucket page shows
 *
 * A bucket owns one SINKING_FUND portfolio (trackCash = true); buying / selling inside it is an
 * ordinary transaction on that portfolio.
 */
export { getBucketSummaries, loadBucketStates, toSummary, planFor, type BucketState, type StateOptions } from './state'
export { getBucketDetail, getBucketsOverview } from './detail'
export {
  archiveBucket,
  confirmContribution,
  createBucket,
  payBucket,
  resetLadder,
  restoreBucket,
  saveLadder,
  savePolicies,
  updateBucket,
  type ContributionResult,
  type PayResult,
} from './mutations'
export { evaluate, draftsFor, syncBucketActions, bucketKeys } from './rules'
export type * from './types'
