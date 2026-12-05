'use server'
/** Server actions of the buckets module (SINK-01, SINK-03, SINK-08, Flow B). */
import { revalidatePath } from 'next/cache'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import {
  archiveBucket,
  confirmContribution,
  createBucket,
  payBucket,
  resetLadder,
  restoreBucket,
  saveLadder,
  savePolicies,
  updateBucket,
} from './mutations'
import {
  bucketIdInput,
  confirmContributionInput,
  createBucketInput,
  payBucketInput,
  saveLadderInput,
  savePoliciesInput,
  updateBucketInput,
} from './schemas'

function refresh(id?: string) {
  revalidatePath(routes.buckets())
  if (id) revalidatePath(routes.bucket(id))
  revalidatePath(routes.home())
  revalidatePath(routes.inbox())
  revalidatePath(routes.portfolios())
}

export const createBucketAction = action(createBucketInput, async (input, { userId }) => {
  const bucket = await createBucket(userId, input)
  refresh(bucket.id)
  return { id: bucket.id }
})

export const updateBucketAction = action(updateBucketInput, async (input, { userId }) => {
  const bucket = await updateBucket(userId, input)
  refresh(bucket.id)
  return { id: bucket.id }
})

export const archiveBucketAction = action(bucketIdInput, async ({ id }, { userId }) => {
  const res = await archiveBucket(userId, id)
  refresh(id)
  return res
})

export const restoreBucketAction = action(bucketIdInput, async ({ id }, { userId }) => {
  await restoreBucket(userId, id)
  refresh(id)
  return { id }
})

export const saveLadderAction = action(saveLadderInput, async (input, { userId }) => {
  await saveLadder(userId, input)
  refresh(input.id)
  return { id: input.id }
})

export const resetLadderAction = action(bucketIdInput, async ({ id }, { userId }) => {
  await resetLadder(userId, id)
  refresh(id)
  return { id }
})

export const savePoliciesAction = action(savePoliciesInput, async (input, { userId }) => {
  await savePolicies(userId, input)
  refresh(input.id)
  return { id: input.id }
})

export const confirmContributionAction = action(confirmContributionInput, async (input, { userId }) => {
  const res = await confirmContribution(userId, input)
  refresh(input.id)
  return res
})

export const payBucketAction = action(payBucketInput, async (input, { userId }) => {
  const res = await payBucket(userId, input)
  refresh(input.id)
  return res
})
