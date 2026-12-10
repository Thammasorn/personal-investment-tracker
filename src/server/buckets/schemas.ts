/** zod inputs shared by the bucket services and server actions. */
import { z } from 'zod'
import { isValidISODate } from '@/domain/dates'
import { ASSET_CLASSES, BUCKET_PURPOSES, BUCKET_RECURRENCES } from '@/domain/enums'

const isoDate = z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง')
const id = z.string().uuid()

const bucketFields = {
  name: z.string().trim().min(1, 'กรุณาตั้งชื่อเงินพัก').max(80, 'ชื่อยาวเกินไป'),
  icon: z.string().max(16).nullish(),
  purpose: z.enum(BUCKET_PURPOSES),
  targetAmount: z.number('กรุณาใส่ยอดเป้าหมาย').positive('ยอดเป้าหมายต้องมากกว่า 0'),
  dueDate: isoDate,
  recurrence: z.enum(BUCKET_RECURRENCES),
  monthlyContribution: z.number().min(0, 'ยอดโอนต่อเดือนติดลบไม่ได้'),
  contributionDay: z.number().int().min(1, 'วันที่โอนต้องอยู่ระหว่าง 1–28').max(28, 'วันที่โอนต้องอยู่ระหว่าง 1–28'),
  startDate: isoDate.nullish(),
  accountName: z.string().trim().max(80).nullish(),
  baselineRatePct: z.number().min(0).max(20, 'ดอกเบี้ยออมทรัพย์สูงเกินจริง'),
  linkedGoalId: id.nullish(),
  linkedTaxYear: z.number().int().min(2000).max(2200).nullish(),
}

export const createBucketInput = z.object({
  ...bucketFields,
  purpose: bucketFields.purpose.default('OTHER'),
  recurrence: bucketFields.recurrence.default('YEARLY'),
  monthlyContribution: bucketFields.monthlyContribution.default(0),
  contributionDay: bucketFields.contributionDay.default(25),
  baselineRatePct: bucketFields.baselineRatePct.default(0.25),
  /** money already sitting in the account when the bucket is created */
  openingBalance: z.number().min(0).optional(),
})
export type CreateBucketInput = z.input<typeof createBucketInput>

export const updateBucketInput = z.object({ ...bucketFields }).partial().extend({ id })
export type UpdateBucketInput = z.input<typeof updateBucketInput>

export const bucketIdInput = z.object({ id })

export const rungInput = z.object({
  minMonths: z.number().int().min(0).max(600),
  maxMonths: z.number().int().min(1).max(600).nullable(),
  allowedAssetClasses: z.array(z.enum(ASSET_CLASSES)).min(1, 'เลือกประเภทสินทรัพย์อย่างน้อย 1 อย่าง'),
  maxRiskyPct: z.number().min(0).max(100),
  expectedSafeYieldPct: z.number().min(0).max(30),
  expectedRiskyYieldPct: z.number().min(0).max(50),
})
export const saveLadderInput = z.object({ id, rungs: z.array(rungInput).min(1).max(8) })
export type SaveLadderInput = z.input<typeof saveLadderInput>

export const policyInput = z.object({
  name: z.string().trim().min(1, 'กรุณาใส่ชื่อกรมธรรม์').max(120),
  premium: z.number().min(0, 'เบี้ยประกันติดลบไม่ได้'),
  dueDate: isoDate,
  kind: z.enum(['LIFE', 'HEALTH', 'OTHER']).optional(),
})
export const savePoliciesInput = z.object({
  id,
  policies: z.array(policyInput).max(20),
  /** also set the bucket's target to the sum of the premiums */
  syncTarget: z.boolean().optional(),
})
export type SavePoliciesInput = z.input<typeof savePoliciesInput>

export const confirmContributionInput = z.object({
  id,
  amount: z.number('กรุณาใส่จำนวนเงิน').positive('จำนวนเงินต้องมากกว่า 0'),
  date: isoDate,
})
export type ConfirmContributionInput = z.input<typeof confirmContributionInput>

export const payBucketInput = z.object({
  id,
  amount: z.number('กรุณาใส่จำนวนเงิน').positive('จำนวนเงินต้องมากกว่า 0'),
  date: isoDate,
  note: z.string().trim().max(500).nullish(),
  /** close this cycle: YEARLY buckets roll to next year, one-off buckets are archived */
  closeCycle: z.boolean().default(true),
})
export type PayBucketInput = z.input<typeof payBucketInput>
