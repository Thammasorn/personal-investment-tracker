/**
 * TAX-01 — the per-tax-year rule config. Every calculation in the tax module starts from
 * `getTaxConfig`; when it returns null nothing is calculated (BR-07).
 */
import { and, asc, desc, eq, lt } from 'drizzle-orm'
import { db } from '@/db'
import { taxFundRules, taxYearConfigs, type HoldingRule, type TaxBracket } from '@/db/schema'
import { D, toDb } from '@/domain/money'
import type { FundRule, TaxYearRules } from '@/domain/tax'
import { seedTaxYear } from '@/server/core/defaults'
import { AppError, invalid, notFound } from '@/server/errors'

export type TaxYearConfigRow = typeof taxYearConfigs.$inferSelect
export type TaxFundRuleRow = typeof taxFundRules.$inferSelect

export type TaxConfig = { config: TaxYearConfigRow; rules: TaxFundRuleRow[] }

export async function getTaxConfig(userId: string, taxYear: number): Promise<TaxConfig | null> {
  const [config] = await db
    .select()
    .from(taxYearConfigs)
    .where(and(eq(taxYearConfigs.userId, userId), eq(taxYearConfigs.taxYear, taxYear)))
  if (!config) return null
  const rules = await db
    .select()
    .from(taxFundRules)
    .where(and(eq(taxFundRules.userId, userId), eq(taxFundRules.taxYear, taxYear)))
    .orderBy(asc(taxFundRules.createdAt), asc(taxFundRules.fundType))
  return { config, rules }
}

/** Tax years that have a config, newest first. */
export async function listTaxYears(userId: string): Promise<{ taxYear: number; verified: boolean }[]> {
  return db
    .select({ taxYear: taxYearConfigs.taxYear, verified: taxYearConfigs.verified })
    .from(taxYearConfigs)
    .where(eq(taxYearConfigs.userId, userId))
    .orderBy(desc(taxYearConfigs.taxYear))
}

/** Stored rows → the plain arguments the pure engine takes. */
export function toEngineConfig(c: TaxConfig): { config: TaxYearRules; fundRules: FundRule[] } {
  return {
    config: {
      brackets: c.config.brackets,
      expenseDeductionPct: c.config.expenseDeductionPct,
      expenseDeductionCap: c.config.expenseDeductionCap,
      personalAllowance: c.config.personalAllowance,
      groupCaps: c.config.groupCaps,
    },
    fundRules: c.rules.map((r) => ({
      fundType: r.fundType,
      label: r.label,
      pctCap: r.pctCap,
      thbCap: r.thbCap,
      groupCapKey: r.groupCapKey,
      holdingRule: r.holdingRule,
      enabled: r.enabled,
    })),
  }
}

/**
 * Holding rules of every configured year, for judging lots by the rule of their purchase year
 * (TAX-04). A year without config returns `undefined` (BR-07); a configured year where the
 * fund type is missing or switched off has no tax condition to keep.
 */
export async function loadHoldingRules(userId: string): Promise<(taxYear: number, fundType: string) => HoldingRule | undefined> {
  const [years, rules] = await Promise.all([
    db.select({ taxYear: taxYearConfigs.taxYear }).from(taxYearConfigs).where(eq(taxYearConfigs.userId, userId)),
    db.select().from(taxFundRules).where(eq(taxFundRules.userId, userId)),
  ])
  const configured = new Set(years.map((y) => y.taxYear))
  const byKey = new Map(rules.map((r) => [`${r.taxYear}:${r.fundType}`, r]))
  return (taxYear, fundType) => {
    if (!configured.has(taxYear)) return undefined
    const rule = byKey.get(`${taxYear}:${fundType}`)
    return rule && rule.enabled ? rule.holdingRule : { type: 'NONE' }
  }
}

/* ───────────────────────────── writes ───────────────────────────── */

export type YearConfigInput = {
  brackets: TaxBracket[]
  expenseDeductionPct: number
  expenseDeductionCap: number
  personalAllowance: number
  groupCaps: Record<string, number>
  notes?: string | null
}

function normaliseBrackets(brackets: TaxBracket[]): TaxBracket[] {
  if (brackets.length === 0) throw invalid('ต้องมีขั้นภาษีอย่างน้อย 1 ขั้น')
  const open = brackets.filter((b) => b.upTo === null)
  if (open.length > 1) throw invalid('มีขั้น "ไม่จำกัด" ได้เพียงขั้นเดียว (ขั้นสุดท้าย)')
  const closed = brackets.filter((b): b is { upTo: number; ratePct: number } => b.upTo !== null).sort((a, b) => a.upTo - b.upTo)
  for (let i = 1; i < closed.length; i++) {
    if (closed[i]!.upTo === closed[i - 1]!.upTo) throw invalid('ขั้นภาษีมีเพดานรายได้ซ้ำกัน')
  }
  return [...closed, ...open]
}

export async function updateYearConfig(userId: string, taxYear: number, input: YearConfigInput): Promise<void> {
  const brackets = normaliseBrackets(input.brackets)
  const rows = await db
    .update(taxYearConfigs)
    .set({
      brackets,
      expenseDeductionPct: toDb(input.expenseDeductionPct),
      expenseDeductionCap: toDb(input.expenseDeductionCap),
      personalAllowance: toDb(input.personalAllowance),
      groupCaps: input.groupCaps,
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    })
    .where(and(eq(taxYearConfigs.userId, userId), eq(taxYearConfigs.taxYear, taxYear)))
    .returning({ id: taxYearConfigs.id })
  if (rows.length === 0) throw notFound(`ยังไม่มีกฎภาษีของปี ${taxYear}`)
}

/** D-11: the user confirms the values against the Revenue Department's announcement. */
export async function setConfigVerified(userId: string, taxYear: number, verified: boolean): Promise<void> {
  const rows = await db
    .update(taxYearConfigs)
    .set({ verified })
    .where(and(eq(taxYearConfigs.userId, userId), eq(taxYearConfigs.taxYear, taxYear)))
    .returning({ id: taxYearConfigs.id })
  if (rows.length === 0) throw notFound(`ยังไม่มีกฎภาษีของปี ${taxYear}`)
}

export type FundRuleInput = {
  fundType: string
  label: string
  pctCap: number | null
  thbCap: number | null
  groupCapKey: string | null
  holdingRule: HoldingRule
  continuityNote?: string | null
  notes?: string | null
  enabled: boolean
}

export const normaliseFundType = (v: string) =>
  v
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

/** Creates or updates one fund type of a tax year (keyed by `fundType`). */
export async function upsertFundRule(userId: string, taxYear: number, input: FundRuleInput): Promise<TaxFundRuleRow> {
  const fundType = normaliseFundType(input.fundType)
  if (!fundType) throw invalid('กรุณาระบุรหัสประเภทกองทุน', { fundType: 'ใช้ตัวอักษรอังกฤษหรือตัวเลข เช่น RMF, THAIESG' })
  const cfg = await getTaxConfig(userId, taxYear)
  if (!cfg) throw notFound(`ยังไม่มีกฎภาษีของปี ${taxYear}`)
  const values = {
    label: input.label.trim() || fundType,
    pctCap: input.pctCap === null ? null : toDb(input.pctCap),
    thbCap: input.thbCap === null ? null : toDb(input.thbCap),
    groupCapKey: input.groupCapKey?.trim() || null,
    holdingRule: input.holdingRule,
    continuityNote: input.continuityNote?.trim() || null,
    notes: input.notes?.trim() || null,
    enabled: input.enabled,
  }
  const [row] = await db
    .insert(taxFundRules)
    .values({ userId, taxYear, fundType, ...values })
    .onConflictDoUpdate({ target: [taxFundRules.userId, taxFundRules.taxYear, taxFundRules.fundType], set: values })
    .returning()
  return row!
}

export async function deleteFundRule(userId: string, taxYear: number, fundType: string): Promise<void> {
  await db
    .delete(taxFundRules)
    .where(and(eq(taxFundRules.userId, userId), eq(taxFundRules.taxYear, taxYear), eq(taxFundRules.fundType, fundType)))
}

export type CreateYearResult = { taxYear: number; source: 'PREVIOUS' | 'DEFAULT'; copiedFrom: number | null }

/**
 * BR-07 / TAX-01 "เพิ่มปีภาษี": copies the closest earlier year (the user's own, already
 * edited values) or, when there is none, the product's starting values. The new year always
 * starts unverified (D-11). Never overwrites an existing year.
 */
export async function createTaxYear(userId: string, taxYear: number): Promise<CreateYearResult> {
  if (!Number.isInteger(taxYear) || taxYear < 2000 || taxYear > 2100) throw invalid('ปีภาษีไม่ถูกต้อง (ใช้ปี ค.ศ.)')
  if (await getTaxConfig(userId, taxYear)) throw new AppError('CONFLICT', `มีกฎภาษีของปี ${taxYear} อยู่แล้ว`)

  const [prev] = await db
    .select()
    .from(taxYearConfigs)
    .where(and(eq(taxYearConfigs.userId, userId), lt(taxYearConfigs.taxYear, taxYear)))
    .orderBy(desc(taxYearConfigs.taxYear))
    .limit(1)
  if (!prev) {
    await seedTaxYear(userId, taxYear)
    return { taxYear, source: 'DEFAULT', copiedFrom: null }
  }

  const prevRules = await db
    .select()
    .from(taxFundRules)
    .where(and(eq(taxFundRules.userId, userId), eq(taxFundRules.taxYear, prev.taxYear)))
    .orderBy(asc(taxFundRules.createdAt), asc(taxFundRules.fundType))
  await db.transaction(async (tx) => {
    await tx.insert(taxYearConfigs).values({
      userId,
      taxYear,
      brackets: prev.brackets,
      expenseDeductionPct: prev.expenseDeductionPct,
      expenseDeductionCap: prev.expenseDeductionCap,
      personalAllowance: prev.personalAllowance,
      groupCaps: prev.groupCaps,
      verified: false,
      notes: `คัดลอกจากปีภาษี ${prev.taxYear} — โปรดตรวจสอบกับประกาศกรมสรรพากรของปีภาษี ${taxYear}`,
    })
    const base = Date.now()
    for (const [i, r] of prevRules.entries()) {
      await tx.insert(taxFundRules).values({
        userId,
        taxYear,
        fundType: r.fundType,
        label: r.label,
        pctCap: r.pctCap,
        thbCap: r.thbCap,
        groupCapKey: r.groupCapKey,
        holdingRule: r.holdingRule,
        continuityNote: r.continuityNote,
        enabled: r.enabled,
        notes: r.notes,
        // keep the user's order (rules are listed by creation time)
        createdAt: new Date(base + i),
      })
    }
  })
  return { taxYear, source: 'PREVIOUS', copiedFrom: prev.taxYear }
}

/** Numbers for the config editor (numeric columns arrive as strings). */
export function toConfigView(c: TaxConfig) {
  return {
    taxYear: c.config.taxYear,
    verified: c.config.verified,
    notes: c.config.notes,
    brackets: c.config.brackets,
    expenseDeductionPct: D(c.config.expenseDeductionPct).toNumber(),
    expenseDeductionCap: D(c.config.expenseDeductionCap).toNumber(),
    personalAllowance: D(c.config.personalAllowance).toNumber(),
    groupCaps: c.config.groupCaps,
    updatedAt: c.config.updatedAt.toISOString(),
    rules: c.rules.map((r) => ({
      fundType: r.fundType,
      label: r.label,
      pctCap: r.pctCap === null ? null : D(r.pctCap).toNumber(),
      thbCap: r.thbCap === null ? null : D(r.thbCap).toNumber(),
      groupCapKey: r.groupCapKey,
      holdingRule: r.holdingRule,
      continuityNote: r.continuityNote,
      notes: r.notes,
      enabled: r.enabled,
    })),
  }
}
export type TaxConfigView = ReturnType<typeof toConfigView>
