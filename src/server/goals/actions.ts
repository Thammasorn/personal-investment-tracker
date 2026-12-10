'use server'
/** Server actions of the GOAL module (GOAL-01…06). */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { isValidISODate, todayBkk } from '@/domain/dates'
import { ASSET_CLASSES } from '@/domain/enums'
import { GOAL_EVENT_KINDS } from '@/domain/goal-plan'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import { decideAction, listActions } from '@/server/core/inbox'
import {
  createGoal,
  deleteGoal,
  deleteGoalEvent,
  draftRebalance,
  evaluateGoalEvents,
  linkBucketToGoal,
  linkPortfolioToGoal,
  runGoalRules,
  saveGoalEvent,
  savePolicy,
  setPortfolioSplit,
  unlinkPortfolioFromGoal,
  updateGoal,
  updateGoalAssumptions,
} from './index'

const isoDate = z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง')
const nullableNumber = z.number().finite().nullable().optional()

const goalInput = z.object({
  name: z.string().trim().min(1, 'กรุณาตั้งชื่อเป้าหมาย').max(120),
  category: z.string().max(40).optional(),
  icon: z.string().max(8).nullable().optional(),
  targetAmount: z.number().positive('ยอดเป้าหมายต้องมากกว่า 0'),
  targetDate: isoDate,
  priority: z.number().int().min(1).max(3).optional(),
  expectedReturnPct: z.number().min(-50).max(50).optional(),
  monthlyContribution: z.number().min(0).optional(),
  note: z.string().max(2000).nullable().optional(),
})

function refreshGoalPages(goalId?: string) {
  revalidatePath(routes.goals())
  if (goalId) revalidatePath(routes.goal(goalId))
  revalidatePath(routes.home())
}

/**
 * GOAL-01 + GOAL-02/08: create a goal and, optionally, link the money for it in the same step —
 * a portfolio gets the share no other goal owns yet, a bucket moves to this goal. A link that
 * cannot be made (e.g. the portfolio is already split 100 %) is skipped and counted.
 */
export const createGoalAction = action(
  goalInput.extend({
    links: z
      .array(z.object({ kind: z.enum(['PORTFOLIO', 'BUCKET']), id: z.uuid() }))
      .max(30)
      .optional(),
  }),
  async ({ links, ...input }, { userId }) => {
    const row = await createGoal(userId, input)
    let linkFailed = 0
    for (const l of links ?? []) {
      try {
        if (l.kind === 'BUCKET') await linkBucketToGoal(userId, l.id, row.id)
        else await linkPortfolioToGoal(userId, l.id, row.id)
      } catch {
        linkFailed++
      }
    }
    refreshGoalPages()
    if (links?.length) refreshSplitPages()
    return { id: row.id, linkFailed }
  },
)

export const updateGoalAction = action(
  goalInput.extend({ id: z.uuid() }),
  async ({ id, ...input }, { userId }) => {
    await updateGoal(userId, id, input)
    refreshGoalPages(id)
    return { id }
  },
)

export const updateGoalAssumptionsAction = action(
  z.object({
    id: z.uuid(),
    expectedReturnPct: z.number().min(-50).max(50),
    monthlyContribution: z.number().min(0),
    contributionGrowthPct: z.number().min(-20).max(30).optional(),
    inflationPct: z.number().min(0).max(20).optional(),
  }),
  async ({ id, ...a }, { userId }) => {
    await updateGoalAssumptions(userId, id, a)
    refreshGoalPages(id)
    return { id }
  },
)

const goalEventInput = z.object({
  goalId: z.uuid(),
  id: z.uuid().optional(),
  name: z.string().trim().min(1, 'กรุณาตั้งชื่อเหตุการณ์').max(80),
  kind: z.enum(GOAL_EVENT_KINDS),
  date: isoDate,
  lumpSum: z.number().finite().optional(),
  monthly: z.number().finite().optional(),
  monthlyFrom: isoDate.nullable().optional(),
  monthlyCount: z.number().int().min(1, 'ต้องตั้งแต่ 1 งวดขึ้นไป').max(600).nullable().optional(),
})

/** The reminders follow the plan at once; a failure there must not undo the save. */
async function refreshGoalEvents(userId: string, goalId: string) {
  try {
    await evaluateGoalEvents(userId, todayBkk())
  } catch (err) {
    console.error('[goals] event reminders refresh failed', err)
  }
  refreshGoalPages(goalId)
  revalidatePath(routes.inbox())
}

/** GOAL-07: add / edit one planned event of a goal. */
export const saveGoalEventAction = action(
  goalEventInput,
  async ({ goalId, ...input }, { userId }) => {
    const event = await saveGoalEvent(userId, goalId, input)
    await refreshGoalEvents(userId, goalId)
    return { id: event.id }
  },
)

export const deleteGoalEventAction = action(
  z.object({ goalId: z.uuid(), id: z.uuid() }),
  async ({ goalId, id }, { userId }) => {
    await deleteGoalEvent(userId, goalId, id)
    await refreshGoalEvents(userId, goalId)
    return { id }
  },
)

export const deleteGoalAction = action(z.object({ id: z.uuid() }), async ({ id }, { userId }) => {
  await deleteGoal(userId, id)
  refreshGoalPages(id)
  return { id }
})

/** A split changes goal totals, the portfolio page and the portfolio list. */
function refreshSplitPages(portfolioId?: string) {
  revalidatePath(routes.goals(), 'layout')
  revalidatePath(routes.portfolios())
  if (portfolioId) revalidatePath(routes.portfolio(portfolioId))
  revalidatePath(routes.home())
}

/**
 * GOAL-02/08: link or unlink a portfolio or a bucket. Linking a portfolio gives the goal whatever
 * no other goal owns yet; unlinking takes only this goal's share out.
 */
export const linkToGoalAction = action(
  z.object({
    kind: z.enum(['PORTFOLIO', 'BUCKET']),
    id: z.uuid(),
    goalId: z.uuid(),
    linked: z.boolean(),
  }),
  async ({ kind, id, goalId, linked }, { userId }) => {
    if (kind === 'BUCKET') await linkBucketToGoal(userId, id, linked ? goalId : null)
    else if (linked) await linkPortfolioToGoal(userId, id, goalId)
    else await unlinkPortfolioFromGoal(userId, id, goalId)
    refreshSplitPages(kind === 'PORTFOLIO' ? id : undefined)
    return { id }
  },
)

/** GOAL-08: replaces the split of a portfolio between goals (the complete list of shares). */
export const setPortfolioSplitAction = action(
  z.object({
    portfolioId: z.uuid(),
    shares: z
      .array(
        z.object({ goalId: z.uuid(), sharePct: z.number().positive('สัดส่วนต้องมากกว่า 0').max(100) }),
      )
      .max(30),
  }),
  async ({ portfolioId, shares }, { userId }) => {
    const res = await setPortfolioSplit(userId, portfolioId, shares)
    refreshSplitPages(portfolioId)
    return res
  },
)

const policyInput = z.object({
  portfolioId: z.uuid(),
  templateKey: z.string().max(60).nullable().optional(),
  objective: z.string().max(2000).nullable().optional(),
  horizonMonths: nullableNumber,
  rebalanceBandPct: nullableNumber,
  maxHoldings: nullableNumber,
  drawdownLimitPct: nullableNumber,
  monthlyDca: nullableNumber,
  dcaDay: nullableNumber,
  dcaFirst: z.boolean().optional(),
  targetAllocation: z
    .array(
      z.object({
        kind: z.enum(['INSTRUMENT', 'ASSET_CLASS']),
        key: z.string().min(1),
        label: z.string().max(80).optional(),
        targetPct: z.number().min(0, 'สัดส่วนต้องไม่ติดลบ').max(100),
      }),
    )
    .max(60)
    .refine(
      (list) =>
        list.every(
          (t) => t.kind !== 'ASSET_CLASS' || (ASSET_CLASSES as readonly string[]).includes(t.key),
        ),
      'ประเภทสินทรัพย์ไม่ถูกต้อง',
    )
    .refine(
      (list) => list.reduce((a, t) => a + t.targetPct, 0) <= 100.0001,
      'สัดส่วนเป้าหมายรวมกันต้องไม่เกิน 100%',
    ),
  changeReason: z.string().max(500).nullable().optional(),
})

/** GOAL-03/06 + ALERT-05: saves a new IPS version, syncs default alerts and re-checks drift at once. */
export const savePolicyAction = action(
  policyInput,
  async ({ portfolioId, ...input }, { userId }) => {
    const policy = await savePolicy(userId, portfolioId, input)
    try {
      await runGoalRules(userId)
    } catch (err) {
      console.error('[goals] rule refresh after IPS save failed', err)
    }
    revalidatePath(routes.strategy(portfolioId))
    revalidatePath(routes.portfolio(portfolioId))
    revalidatePath(routes.goals())
    revalidatePath(routes.inbox())
    revalidatePath(routes.home())
    return { id: policy.id, version: policy.version }
  },
)

/**
 * GOAL-05 / BR-08: "ร่างรายการตามแผนนี้" on the strategy page — the plan's instrument rows become
 * drafts to confirm after trading. Tied to the portfolio's REBALANCE action item when there is
 * one, so confirming the drafts also finishes that item.
 */
export const draftRebalanceAction = action(
  z.object({
    portfolioId: z.uuid(),
    dcaFirst: z.boolean().optional(),
    mode: z.enum(['BAND', 'TARGET']).optional(),
  }),
  async ({ portfolioId, dcaFirst, mode }, { userId }) => {
    const [item] = await listActions(userId, {
      status: ['OPEN', 'SNOOZED', 'ACCEPTED'],
      kinds: ['REBALANCE'],
      portfolioId,
      limit: 1,
    })
    const res = await draftRebalance(userId, portfolioId, {
      actionItemId: item?.id,
      dcaFirst,
      mode,
    })
    if (item && item.status !== 'ACCEPTED' && res.draftTransactionIds.length)
      await decideAction(userId, item.id, 'ACCEPT')
    // drafts show on the transactions / portfolio pages and the inbox badge changes
    revalidatePath('/', 'layout')
    return { drafts: res.draftTransactionIds.length, skipped: res.skipped }
  },
)
