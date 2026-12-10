'use server'
/** Server actions of the tax module (TAX-01, TAX-03, TAX-05, TAX-07, ACC-04). */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { isValidISODate, todayBkk } from '@/domain/dates'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import { getSettings, updateSettings } from '@/server/core/settings'
import { getValuation } from '@/server/core/valuation'
import {
  createTaxYear,
  deleteFundRule,
  setConfigVerified,
  updateYearConfig,
  upsertFundRule,
} from './config'
import { syncBucketToTaxPlan } from './bucket-link'
import { addFundPeer, removeFundPeer } from './monitor'
import { saveTaxChecklist, saveTaxPlan, saveTaxProfile } from './profile'
import { evaluate } from './rules'

const taxYear = z.number().int().min(2000).max(2100)
const money = z.number().min(0, 'ต้องไม่ติดลบ').max(1e12)

/** Config or profile edits change what needs attention — refresh the inbox right away. */
async function refresh(userId: string) {
  try {
    const [valuation, settings] = await Promise.all([getValuation(userId), getSettings(userId)])
    await evaluate({ userId, today: todayBkk(), valuation, settings })
  } catch (err) {
    console.error('[tax] rule refresh failed', err)
  }
  revalidatePath('/tax', 'layout')
  revalidatePath(routes.home())
  revalidatePath(routes.inbox())
}

/* ───────────────────────────── TAX-01 config ───────────────────────────── */

const holdingRule = z.discriminatedUnion('type', [
  z.object({ type: z.literal('NONE') }),
  z.object({ type: z.literal('YEARS_FROM_PURCHASE'), years: z.number().int().min(1).max(50) }),
  z.object({ type: z.literal('AGE_AND_YEARS'), minAge: z.number().int().min(1).max(120), years: z.number().int().min(0).max(50) }),
])

export const createTaxYearAction = action(z.object({ taxYear }), async (input, { userId }) => {
  const res = await createTaxYear(userId, input.taxYear)
  await refresh(userId)
  return res
})

export const updateYearConfigAction = action(
  z.object({
    taxYear,
    brackets: z
      .array(z.object({ upTo: z.number().positive().max(1e12).nullable(), ratePct: z.number().min(0).max(100) }))
      .min(1, 'ต้องมีขั้นภาษีอย่างน้อย 1 ขั้น')
      .max(30),
    expenseDeductionPct: z.number().min(0).max(100),
    expenseDeductionCap: money,
    personalAllowance: money,
    groupCaps: z.record(z.string().min(1).max(40), money),
    notes: z.string().max(2000).nullable().optional(),
  }),
  async ({ taxYear: year, ...input }, { userId }) => {
    await updateYearConfig(userId, year, input)
    await refresh(userId)
    return { taxYear: year }
  },
)

/** TAX-03: set the linked bucket's target / due date from the plan (one tap on /tax or /buckets/[id]). */
export const syncTaxBucketAction = action(z.object({ taxYear, bucketId: z.string().uuid() }), async (input, { userId }) => {
  const res = await syncBucketToTaxPlan(userId, input.taxYear, input.bucketId)
  await refresh(userId)
  revalidatePath(routes.buckets())
  revalidatePath(routes.bucket(input.bucketId))
  return res
})

export const setConfigVerifiedAction = action(z.object({ taxYear, verified: z.boolean() }), async (input, { userId }) => {
  await setConfigVerified(userId, input.taxYear, input.verified)
  await refresh(userId)
  return { verified: input.verified }
})

export const upsertFundRuleAction = action(
  z.object({
    taxYear,
    fundType: z.string().trim().min(1, 'กรุณาระบุรหัสประเภทกองทุน').max(30),
    label: z.string().trim().min(1, 'กรุณาระบุชื่อที่แสดง').max(120),
    pctCap: z.number().min(0).max(100).nullable(),
    thbCap: money.nullable(),
    groupCapKey: z.string().trim().max(40).nullable(),
    holdingRule,
    continuityNote: z.string().max(500).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    enabled: z.boolean(),
  }),
  async ({ taxYear: year, ...input }, { userId }) => {
    const row = await upsertFundRule(userId, year, input)
    await refresh(userId)
    return { fundType: row.fundType }
  },
)

export const deleteFundRuleAction = action(z.object({ taxYear, fundType: z.string().min(1) }), async (input, { userId }) => {
  await deleteFundRule(userId, input.taxYear, input.fundType)
  await refresh(userId)
  return { fundType: input.fundType }
})

/* ───────────────────────────── ACC-04 profile ───────────────────────────── */

export const saveTaxProfileAction = action(
  z.object({
    taxYear,
    estIncome: money,
    otherDeductions: z
      .array(
        z.object({
          key: z.string().min(1).max(40),
          label: z.string().trim().min(1, 'กรุณาระบุชื่อรายการ').max(80),
          amount: money,
          groupCapKey: z.string().max(40).nullable().optional(),
        }),
      )
      .max(40),
    birthYear: z.number().int().min(1900).max(2100).nullable(),
  }),
  async ({ taxYear: year, ...input }, { userId }) => {
    await saveTaxProfile(userId, year, {
      estIncome: input.estIncome,
      otherDeductions: input.otherDeductions.map((d) => ({ key: d.key, label: d.label, amount: d.amount, ...(d.groupCapKey ? { groupCapKey: d.groupCapKey } : {}) })),
      birthYear: input.birthYear,
    })
    await refresh(userId)
    return { taxYear: year }
  },
)

/* ───────────────────────────── TAX-03 plan · TAX-07 checklist ───────────────────────────── */

export const saveTaxPlanAction = action(
  z.object({
    taxYear,
    method: z.enum(['DCA', 'LUMP_SUM', 'MIXED']),
    targets: z.record(z.string().min(1).max(30), money),
    dcaSharePct: z.number().min(0).max(100).optional(),
    bucketId: z.uuid().nullable().optional(),
  }),
  async ({ taxYear: year, ...input }, { userId }) => {
    await saveTaxPlan(userId, year, input)
    await refresh(userId)
    return { taxYear: year }
  },
)

export const saveTaxChecklistAction = action(
  z.object({
    taxYear,
    cutoffDate: z
      .string()
      .refine((v) => isValidISODate(v), 'วันที่ไม่ถูกต้อง')
      .nullable()
      .optional(),
    certificatesCollected: z.boolean().optional(),
  }),
  async ({ taxYear: year, ...input }, { userId }) => {
    await saveTaxChecklist(userId, year, input)
    await refresh(userId)
    return { taxYear: year }
  },
)

/* ───────────────────────────── TAX-05 peers ───────────────────────────── */

const peerInput = z.object({ instrumentId: z.uuid(), peerInstrumentId: z.uuid() })

export const addFundPeerAction = action(peerInput, async (input, { userId }) => {
  await addFundPeer(userId, input.instrumentId, input.peerInstrumentId)
  await refresh(userId)
  return input
})

export const removeFundPeerAction = action(peerInput, async (input, { userId }) => {
  await removeFundPeer(userId, input.instrumentId, input.peerInstrumentId)
  await refresh(userId)
  return input
})

export const setPeerScopeAction = action(z.object({ sameAmcOnly: z.boolean() }), async (input, { userId }) => {
  await updateSettings(userId, { taxPeerSameAmcOnly: input.sameAmcOnly })
  await refresh(userId)
  return input
})
