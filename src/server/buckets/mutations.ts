/**
 * Write side of the buckets module (SINK-01, SINK-03, SINK-08, Flow B). Money only ever moves
 * through `@/server/core/ledger-write` — a contribution is a DEPOSIT, the payment a WITHDRAW.
 */
import { and, eq, isNull, max } from 'drizzle-orm'
import { db } from '@/db'
import { bucketLadderRules, buckets, goals, portfolios } from '@/db/schema'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import { DEFAULT_LADDER } from '@/domain/defaults'
import { D, toDb, toNum } from '@/domain/money'
import { rollCycle, validateLadder, type LadderIssue, type RungInput } from '@/domain/sinking'
import { decideAction, listActions } from '@/server/core/inbox'
import { createTransaction } from '@/server/core/ledger-write'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { AppError, invalid, notFound } from '@/server/errors'
import { clearPortfolioSplit, handOverBucketPortfolio } from '@/server/goals'
import { bucketKeys, syncBucketActions } from './rules'
import {
  confirmContributionInput,
  createBucketInput,
  payBucketInput,
  saveLadderInput,
  savePoliciesInput,
  updateBucketInput,
  type ConfirmContributionInput,
  type CreateBucketInput,
  type PayBucketInput,
  type SaveLadderInput,
  type SavePoliciesInput,
  type UpdateBucketInput,
} from './schemas'
import { loadBucketStates, planFor, toSummary, type BucketRow } from './state'
import type { BucketSummary, PlanView } from './types'

const PORTFOLIO_PREFIX = 'เงินพัก: '
const blank = (v: string | null | undefined) => {
  const s = v?.trim()
  return s ? s : null
}

const LADDER_ISSUE_TEXT: Record<LadderIssue, string> = {
  EMPTY: 'ต้องมีอย่างน้อย 1 ช่วง',
  START_NOT_ZERO: 'ช่วงแรกต้องเริ่มที่ 0 เดือน (ใกล้วันจ่ายที่สุด)',
  BAD_RANGE: 'เดือนสิ้นสุดของแต่ละช่วงต้องมากกว่าเดือนเริ่มต้น',
  NOT_CONTIGUOUS: 'แต่ละช่วงต้องต่อเนื่องกัน ไม่มีช่องว่างหรือทับซ้อน',
  LAST_NOT_OPEN: 'ช่วงสุดท้ายต้องไม่กำหนดเดือนสิ้นสุด (… เดือนขึ้นไป)',
  NO_ASSET_CLASS: 'ทุกช่วงต้องเลือกประเภทสินทรัพย์อย่างน้อย 1 อย่าง',
  PCT_RANGE: 'เปอร์เซ็นต์ต้องอยู่ระหว่าง 0–100',
  MIN_RUNG_VOLATILE: 'ช่วงที่ใกล้วันจ่ายที่สุดห้ามมีสินทรัพย์ที่ราคาผันผวน (เงินฝาก/ตลาดเงินเท่านั้น)',
}

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string; path: PropertyKey[] }[] } } }, raw: unknown): T {
  const r = schema.safeParse(raw)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw invalid(issue?.message ?? 'ข้อมูลไม่ถูกต้อง', { [issue?.path.map(String).join('.') ?? 'form']: issue?.message ?? '' })
  }
  return r.data
}

async function getBucketRow(userId: string, id: string): Promise<BucketRow> {
  const [row] = await db.select().from(buckets).where(and(eq(buckets.userId, userId), eq(buckets.id, id)))
  if (!row) throw notFound('ไม่พบ bucket นี้')
  return row
}

async function assertGoal(userId: string, goalId: string | null | undefined) {
  if (!goalId) return
  const [g] = await db.select({ id: goals.id }).from(goals).where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
  if (!g) throw invalid('ไม่พบเป้าหมายที่เลือก', { linkedGoalId: 'ไม่พบเป้าหมายนี้' })
}

const ladderValues = (bucketId: string, rungs: RungInput[]) =>
  [...rungs]
    .sort((a, b) => a.minMonths - b.minMonths)
    .map((r, position) => ({
      bucketId,
      position,
      minMonths: r.minMonths,
      maxMonths: r.maxMonths,
      allowedAssetClasses: r.allowedAssetClasses,
      maxRiskyPct: toDb(r.maxRiskyPct),
      expectedSafeYieldPct: toDb(r.expectedSafeYieldPct),
      expectedRiskyYieldPct: toDb(r.expectedRiskyYieldPct),
    }))

/** Re-runs the bucket rules so the inbox reflects the change immediately. */
async function refreshActions(userId: string, today?: ISODate) {
  const settings = await getSettings(userId)
  const states = await loadBucketStates(userId, { today: today ?? todayBkk(), settings })
  await syncBucketActions(userId, states, settings)
  return states
}

/**
 * SINK-01: creates the bucket together with its own SINKING_FUND portfolio (cash tracked, D-09)
 * and the default time-to-need ladder (SINK-03). An opening balance becomes a DEPOSIT dated the
 * day before the cycle starts, so the schedule treats it as money carried in.
 */
export async function createBucket(userId: string, raw: CreateBucketInput, opts: { today?: ISODate } = {}): Promise<BucketRow> {
  const input = parse(createBucketInput, raw)
  const today = opts.today ?? todayBkk()
  const startDate = input.startDate ?? today
  if (startDate > today) throw invalid('วันเริ่มรอบต้องไม่อยู่ในอนาคต', { startDate: 'ต้องไม่เกินวันนี้' })
  if (input.dueDate <= startDate) throw invalid('วันครบกำหนดต้องอยู่หลังวันเริ่มรอบ', { dueDate: 'ต้องอยู่หลังวันเริ่มรอบ' })
  await assertGoal(userId, input.linkedGoalId)

  const bucket = await db.transaction(async (tx) => {
    const [pos] = await tx.select({ m: max(portfolios.position) }).from(portfolios).where(eq(portfolios.userId, userId))
    const [pf] = await tx
      .insert(portfolios)
      .values({
        userId,
        type: 'SINKING_FUND',
        name: `${PORTFOLIO_PREFIX}${input.name}`,
        institution: blank(input.accountName),
        currency: 'THB',
        trackCash: true,
        position: (pos?.m ?? -1) + 1,
      })
      .returning()
    const [row] = await tx
      .insert(buckets)
      .values({
        userId,
        portfolioId: pf!.id,
        name: input.name,
        icon: blank(input.icon),
        purpose: input.purpose,
        targetAmount: toDb(input.targetAmount),
        dueDate: input.dueDate,
        recurrence: input.recurrence,
        monthlyContribution: toDb(input.monthlyContribution),
        contributionDay: input.contributionDay,
        startDate,
        accountName: blank(input.accountName),
        baselineRatePct: toDb(input.baselineRatePct),
        linkedGoalId: input.linkedGoalId ?? null,
        linkedTaxYear: input.linkedTaxYear ?? null,
      })
      .returning()
    await tx.insert(bucketLadderRules).values(ladderValues(row!.id, DEFAULT_LADDER))
    return row!
  })

  if (input.openingBalance && input.openingBalance > 0) {
    await createTransaction(userId, {
      portfolioId: bucket.portfolioId!,
      type: 'DEPOSIT',
      tradeDate: addDays(startDate, -1),
      amount: input.openingBalance,
      source: 'SYSTEM',
      note: `ยอดยกมา — ${bucket.name}`,
      meta: { bucketId: bucket.id, kind: 'OPENING' },
    })
  }
  return bucket
}

export async function updateBucket(userId: string, raw: UpdateBucketInput): Promise<BucketRow> {
  const { id, ...input } = parse(updateBucketInput, raw)
  const existing = await getBucketRow(userId, id)
  if (input.linkedGoalId !== undefined) await assertGoal(userId, input.linkedGoalId)
  const startDate = input.startDate === undefined ? existing.startDate : input.startDate
  const dueDate = input.dueDate ?? existing.dueDate
  if (startDate && dueDate <= startDate) throw invalid('วันครบกำหนดต้องอยู่หลังวันเริ่มรอบ', { dueDate: 'ต้องอยู่หลังวันเริ่มรอบ' })

  const patch: Partial<typeof buckets.$inferInsert> = {}
  if (input.name !== undefined) patch.name = input.name
  if (input.icon !== undefined) patch.icon = blank(input.icon)
  if (input.purpose !== undefined) patch.purpose = input.purpose
  if (input.targetAmount !== undefined) patch.targetAmount = toDb(input.targetAmount)
  if (input.dueDate !== undefined) patch.dueDate = input.dueDate
  if (input.recurrence !== undefined) patch.recurrence = input.recurrence
  if (input.monthlyContribution !== undefined) patch.monthlyContribution = toDb(input.monthlyContribution)
  if (input.contributionDay !== undefined) patch.contributionDay = input.contributionDay
  if (input.startDate !== undefined) patch.startDate = input.startDate
  if (input.accountName !== undefined) patch.accountName = blank(input.accountName)
  if (input.baselineRatePct !== undefined) patch.baselineRatePct = toDb(input.baselineRatePct)
  if (input.linkedGoalId !== undefined) patch.linkedGoalId = input.linkedGoalId ?? null
  if (input.linkedTaxYear !== undefined) patch.linkedTaxYear = input.linkedTaxYear ?? null

  const [row] = Object.keys(patch).length
    ? await db
        .update(buckets)
        .set(patch)
        .where(and(eq(buckets.userId, userId), eq(buckets.id, id)))
        .returning()
    : [existing]

  // keep the bucket's own portfolio in step (only the fields the bucket created)
  if (existing.portfolioId) {
    const [pf] = await db.select().from(portfolios).where(and(eq(portfolios.userId, userId), eq(portfolios.id, existing.portfolioId)))
    if (pf) {
      const pfPatch: Partial<typeof portfolios.$inferInsert> = {}
      if (patch.name && pf.name === `${PORTFOLIO_PREFIX}${existing.name}`) pfPatch.name = `${PORTFOLIO_PREFIX}${patch.name}`
      if (patch.accountName !== undefined && (pf.institution ?? null) === (existing.accountName ?? null)) pfPatch.institution = patch.accountName
      if (Object.keys(pfPatch).length) await db.update(portfolios).set(pfPatch).where(eq(portfolios.id, pf.id))
    }
  }
  await refreshActions(userId)
  return row!
}

/**
 * Hides the bucket. Its portfolio is archived too when it is empty; money left in it stays visible
 * under portfolios — as an ordinary portfolio that keeps serving the bucket's goal (GOAL-08).
 */
export async function archiveBucket(userId: string, id: string): Promise<{ portfolioKept: boolean }> {
  const existing = await getBucketRow(userId, id)
  const [state] = await loadBucketStates(userId, { ids: [id], includeArchived: true, today: todayBkk() })
  const empty = !state || state.split.total.lt(1)
  await db.update(buckets).set({ archivedAt: new Date() }).where(eq(buckets.id, existing.id))
  if (empty && existing.portfolioId) {
    await db
      .update(portfolios)
      .set({ archivedAt: new Date() })
      .where(and(eq(portfolios.userId, userId), eq(portfolios.id, existing.portfolioId)))
  }
  if (!existing.archivedAt && existing.portfolioId) await handOverBucketPortfolio(userId, existing.portfolioId, existing.linkedGoalId)
  await refreshActions(userId)
  return { portfolioKept: !empty && !!existing.portfolioId }
}

export async function restoreBucket(userId: string, id: string): Promise<void> {
  const existing = await getBucketRow(userId, id)
  await db.update(buckets).set({ archivedAt: null }).where(eq(buckets.id, existing.id))
  if (existing.portfolioId) {
    await db
      .update(portfolios)
      .set({ archivedAt: null })
      .where(and(eq(portfolios.userId, userId), eq(portfolios.id, existing.portfolioId)))
    // the bucket's own goal link is the only one again
    await clearPortfolioSplit(userId, existing.portfolioId)
  }
  await refreshActions(userId)
}

/** SINK-03: replaces the bucket's ladder. The minimum rung can never allow volatile assets (BR-06). */
export async function saveLadder(userId: string, raw: SaveLadderInput): Promise<void> {
  const input = parse(saveLadderInput, raw)
  const bucket = await getBucketRow(userId, input.id)
  const issues = validateLadder(input.rungs)
  if (issues.length) throw new AppError('VALIDATION', LADDER_ISSUE_TEXT[issues[0]!], { rungs: LADDER_ISSUE_TEXT[issues[0]!] }, { issues })
  await db.transaction(async (tx) => {
    await tx.delete(bucketLadderRules).where(eq(bucketLadderRules.bucketId, bucket.id))
    await tx.insert(bucketLadderRules).values(ladderValues(bucket.id, input.rungs))
  })
  await refreshActions(userId)
}

export async function resetLadder(userId: string, id: string): Promise<void> {
  await saveLadder(userId, { id, rungs: DEFAULT_LADDER })
}

/** SINK-08: insurance policies paid from this bucket (name, premium, next due date). */
export async function savePolicies(userId: string, raw: SavePoliciesInput): Promise<BucketRow> {
  const input = parse(savePoliciesInput, raw)
  const bucket = await getBucketRow(userId, input.id)
  const total = input.policies.reduce((acc, p) => acc.plus(p.premium), D(0))
  const [row] = await db
    .update(buckets)
    .set({
      policies: input.policies.map((p) => ({ name: p.name, premium: p.premium, dueDate: p.dueDate, kind: p.kind ?? 'OTHER' })),
      ...(input.syncTarget && total.gt(0) ? { targetAmount: toDb(total) } : {}),
    })
    .where(eq(buckets.id, bucket.id))
    .returning()
  await refreshActions(userId)
  return row!
}

export type ContributionResult = {
  transactionId: string
  summary: BucketSummary
  /** SINK-04: where this amount should wait (Flow B step 2) */
  plan: PlanView
}

/**
 * Flow B: the user confirms this month's transfer → DEPOSIT in the bucket's portfolio → the
 * placement suggestion for exactly that amount.
 */
export async function confirmContribution(userId: string, raw: ConfirmContributionInput, opts: { today?: ISODate } = {}): Promise<ContributionResult> {
  const input = parse(confirmContributionInput, raw)
  const today = opts.today ?? todayBkk()
  const bucket = await getBucketRow(userId, input.id)
  if (bucket.archivedAt) throw invalid('bucket นี้ถูกเก็บเข้าคลังแล้ว')
  if (!bucket.portfolioId) throw invalid('bucket นี้ไม่มีบัญชีเงินพักแล้ว — สร้าง bucket ใหม่เพื่อบันทึกเงินเข้า')
  if (input.date > today) throw invalid('วันที่เงินเข้าอยู่ในอนาคต', { date: 'ต้องไม่เกินวันนี้' })

  const tx = await createTransaction(userId, {
    portfolioId: bucket.portfolioId,
    type: 'DEPOSIT',
    tradeDate: input.date,
    amount: input.amount,
    note: `เงินเข้าประจำเดือน — ${bucket.name}`,
    meta: { bucketId: bucket.id, kind: 'CONTRIBUTION' },
  })

  // the reminder was answered by the user, not just "no longer true"
  const key = bucketKeys.contribution(bucket.id, input.date.slice(0, 7))
  const open = (await listActions(userId, { status: ['OPEN', 'SNOOZED'], kinds: ['BUCKET_CONTRIBUTION'] })).find((a) => a.dedupeKey === key)
  if (open) await decideAction(userId, open.id, 'DONE')

  const states = await refreshActions(userId, today)
  const state = states.find((s) => s.bucket.id === bucket.id)
  if (!state) throw notFound('ไม่พบ bucket นี้')
  return { transactionId: tx.id, summary: toSummary(state), plan: planFor(state, D(input.amount), 'CONTRIBUTION', true) }
}

export type PayResult = {
  transactionId: string
  /** YEARLY bucket: the cycle that has just started */
  next: { dueDate: ISODate; startDate: ISODate } | null
  archived: boolean
}

/**
 * "จ่ายแล้ว": records the payment as a WITHDRAW and, when the cycle is closed, rolls a YEARLY
 * bucket to next year (one-off buckets are archived).
 */
export async function payBucket(userId: string, raw: PayBucketInput, opts: { today?: ISODate } = {}): Promise<PayResult> {
  const input = parse(payBucketInput, raw)
  const today = opts.today ?? todayBkk()
  const bucket = await getBucketRow(userId, input.id)
  if (!bucket.portfolioId) throw invalid('bucket นี้ไม่มีบัญชีเงินพักแล้ว')
  if (input.date > today) throw invalid('วันที่จ่ายอยู่ในอนาคต', { date: 'ต้องไม่เกินวันนี้' })

  const valuation = await computeValuation(userId, { today, portfolioIds: [bucket.portfolioId] })
  const cash = D(valuation.portfolios.find((p) => p.id === bucket.portfolioId)?.cashThb ?? 0)
  if (D(input.amount).gt(cash.plus('0.005'))) {
    throw invalid(
      `เงินสดใน bucket มี ${toNum(cash, 2).toLocaleString('en-US')} บาท ไม่พอจ่าย ${input.amount.toLocaleString('en-US')} บาท — ถ้าขายกองทุน/หุ้นใน bucket แล้ว ให้บันทึกรายการขายก่อน หรือใส่ยอดที่จ่ายจาก bucket นี้จริง`,
      { amount: 'มากกว่าเงินสดที่มีใน bucket' },
    )
  }

  const tx = await createTransaction(userId, {
    portfolioId: bucket.portfolioId,
    type: 'WITHDRAW',
    tradeDate: input.date,
    amount: input.amount,
    note: blank(input.note) ?? `จ่าย — ${bucket.name}`,
    meta: { bucketId: bucket.id, kind: 'PAYMENT', cycleDueDate: bucket.dueDate },
  })

  let next: PayResult['next'] = null
  let archived = false
  if (input.closeCycle) {
    const rolled = rollCycle({
      dueDate: bucket.dueDate,
      recurrence: bucket.recurrence,
      paidDate: input.date,
      policies: bucket.policies,
      linkedTaxYear: bucket.linkedTaxYear,
    })
    if (rolled) {
      await db
        .update(buckets)
        .set({ dueDate: rolled.dueDate, startDate: rolled.startDate, policies: rolled.policies, linkedTaxYear: rolled.linkedTaxYear })
        .where(eq(buckets.id, bucket.id))
      next = { dueDate: rolled.dueDate, startDate: rolled.startDate }
    } else {
      await db.update(buckets).set({ archivedAt: new Date() }).where(and(eq(buckets.id, bucket.id), isNull(buckets.archivedAt)))
      if (!bucket.archivedAt) await handOverBucketPortfolio(userId, bucket.portfolioId, bucket.linkedGoalId)
      archived = true
    }
  }
  await refreshActions(userId, today)
  return { transactionId: tx.id, next, archived }
}
