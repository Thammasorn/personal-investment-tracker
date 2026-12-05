/** ACC-04 tax profile (income + other deductions) and the TAX-03 / TAX-07 plan stored with it. */
import { and, desc, eq, lt } from 'drizzle-orm'
import { db } from '@/db'
import { taxProfiles, type OtherDeduction } from '@/db/schema'
import { D, toDb } from '@/domain/money'
import type { PlanMethod } from '@/domain/tax'
import { getSettings, updateSettings } from '@/server/core/settings'

export type TaxPlan = (typeof taxProfiles.$inferSelect)['plan']

export type TaxProfileView = {
  taxYear: number
  /** false until the user has saved a profile for this year */
  exists: boolean
  estIncome: number
  otherDeductions: OtherDeduction[]
  plan: TaxPlan
  birthYear: number | null
  /** when the year has no profile yet: last year's values, offered as a starting point */
  suggestedFrom: { taxYear: number; estIncome: number; otherDeductions: OtherDeduction[] } | null
}

const EMPTY_PLAN: TaxPlan = { method: 'LUMP_SUM', targets: {} }

export async function getTaxProfile(userId: string, taxYear: number): Promise<TaxProfileView> {
  const [[row], settings] = await Promise.all([
    db
      .select()
      .from(taxProfiles)
      .where(and(eq(taxProfiles.userId, userId), eq(taxProfiles.taxYear, taxYear))),
    getSettings(userId),
  ])
  if (row) {
    return {
      taxYear,
      exists: true,
      estIncome: D(row.estIncome).toNumber(),
      otherDeductions: row.otherDeductions,
      plan: { ...EMPTY_PLAN, ...row.plan },
      birthYear: settings.birthYear,
      suggestedFrom: null,
    }
  }
  const [prev] = await db
    .select()
    .from(taxProfiles)
    .where(and(eq(taxProfiles.userId, userId), lt(taxProfiles.taxYear, taxYear)))
    .orderBy(desc(taxProfiles.taxYear))
    .limit(1)
  return {
    taxYear,
    exists: false,
    estIncome: 0,
    otherDeductions: [],
    plan: EMPTY_PLAN,
    birthYear: settings.birthYear,
    suggestedFrom: prev
      ? { taxYear: prev.taxYear, estIncome: D(prev.estIncome).toNumber(), otherDeductions: prev.otherDeductions }
      : null,
  }
}

async function ensureRow(userId: string, taxYear: number) {
  await db.insert(taxProfiles).values({ userId, taxYear }).onConflictDoNothing()
}

export async function saveTaxProfile(
  userId: string,
  taxYear: number,
  input: { estIncome: number; otherDeductions: OtherDeduction[]; birthYear?: number | null },
): Promise<void> {
  const otherDeductions = input.otherDeductions
    .filter((d) => d.label.trim() && d.amount > 0)
    .map((d) => ({
      key: d.key,
      label: d.label.trim(),
      amount: d.amount,
      ...(d.groupCapKey ? { groupCapKey: d.groupCapKey } : {}),
    }))
  await ensureRow(userId, taxYear)
  await db
    .update(taxProfiles)
    .set({ estIncome: toDb(input.estIncome), otherDeductions })
    .where(and(eq(taxProfiles.userId, userId), eq(taxProfiles.taxYear, taxYear)))
  if (input.birthYear !== undefined) await updateSettings(userId, { birthYear: input.birthYear })
}

/** Merges into the stored plan, so the plan editor and the checklist never overwrite each other. */
async function patchPlan(userId: string, taxYear: number, patch: (plan: TaxPlan) => TaxPlan): Promise<TaxPlan> {
  await ensureRow(userId, taxYear)
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ plan: taxProfiles.plan })
      .from(taxProfiles)
      .where(and(eq(taxProfiles.userId, userId), eq(taxProfiles.taxYear, taxYear)))
      .for('update')
    const next = patch({ ...EMPTY_PLAN, ...(row?.plan ?? {}) })
    await tx
      .update(taxProfiles)
      .set({ plan: next })
      .where(and(eq(taxProfiles.userId, userId), eq(taxProfiles.taxYear, taxYear)))
    return next
  })
}

export async function saveTaxPlan(
  userId: string,
  taxYear: number,
  input: { method: PlanMethod; targets: Record<string, number>; dcaSharePct?: number; bucketId?: string | null },
): Promise<TaxPlan> {
  const targets = Object.fromEntries(Object.entries(input.targets).filter(([, v]) => Number.isFinite(v) && v > 0))
  return patchPlan(userId, taxYear, (plan) => {
    const next: TaxPlan = { ...plan, method: input.method, targets }
    if (input.method === 'MIXED') next.dcaSharePct = Math.min(100, Math.max(0, input.dcaSharePct ?? plan.dcaSharePct ?? 50))
    else delete next.dcaSharePct
    if (input.bucketId !== undefined) {
      if (input.bucketId) next.bucketId = input.bucketId
      else delete next.bucketId
    }
    return next
  })
}

/** TAX-07: the user's own AMC cut-off date and the "certificates collected" tick. */
export async function saveTaxChecklist(
  userId: string,
  taxYear: number,
  input: { cutoffDate?: string | null; certificatesCollected?: boolean },
): Promise<TaxPlan> {
  return patchPlan(userId, taxYear, (plan) => {
    const next: TaxPlan = { ...plan }
    if (input.cutoffDate !== undefined) {
      if (input.cutoffDate) next.cutoffDate = input.cutoffDate
      else delete next.cutoffDate
    }
    if (input.certificatesCollected !== undefined) next.certificatesCollected = input.certificatesCollected
    return next
  })
}
