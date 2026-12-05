/**
 * Investment Policy Statement per portfolio (GOAL-03), versioning with a change reason
 * (GOAL-06) and the default alert rules derived from it (ALERT-05).
 *
 * `monthlyDca` is always THB (the user thinks in baht even for a USD portfolio).
 */
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db, type DbOrTx } from '@/db'
import { alertRules, investmentPolicies, portfolios, type TargetAllocationItem } from '@/db/schema'
import { validateAllocation } from '@/domain/drift'
import { ASSET_CLASSES } from '@/domain/enums'
import { toDb } from '@/domain/money'
import { addJournalEntry } from '@/server/core/journal'
import { invalid, notFound } from '@/server/errors'

export type PolicyRow = typeof investmentPolicies.$inferSelect

export type PolicyView = {
  id: string
  portfolioId: string
  version: number
  isCurrent: boolean
  templateKey: string | null
  objective: string | null
  horizonMonths: number | null
  rebalanceBandPct: number | null
  maxHoldings: number | null
  drawdownLimitPct: number | null
  /** THB per month */
  monthlyDca: number | null
  dcaDay: number | null
  dcaFirst: boolean
  targetAllocation: TargetAllocationItem[]
  changeReason: string | null
  createdAt: string
}

export type PolicyInput = {
  templateKey?: string | null
  objective?: string | null
  horizonMonths?: number | null
  rebalanceBandPct?: number | null
  maxHoldings?: number | null
  drawdownLimitPct?: number | null
  monthlyDca?: number | null
  dcaDay?: number | null
  dcaFirst?: boolean
  targetAllocation: TargetAllocationItem[]
  /** GOAL-06: why the policy changed */
  changeReason?: string | null
}

const num = (v: string | null) => (v === null ? null : Number(v))

export function toPolicyView(r: PolicyRow): PolicyView {
  return {
    id: r.id,
    portfolioId: r.portfolioId,
    version: r.version,
    isCurrent: r.isCurrent,
    templateKey: r.templateKey,
    objective: r.objective,
    horizonMonths: r.horizonMonths,
    rebalanceBandPct: num(r.rebalanceBandPct),
    maxHoldings: r.maxHoldings,
    drawdownLimitPct: num(r.drawdownLimitPct),
    monthlyDca: num(r.monthlyDca),
    dcaDay: r.dcaDay,
    dcaFirst: r.dcaFirst,
    targetAllocation: r.targetAllocation ?? [],
    changeReason: r.changeReason,
    createdAt: r.createdAt.toISOString(),
  }
}

async function ownPortfolio(userId: string, portfolioId: string) {
  const [pf] = await db
    .select()
    .from(portfolios)
    .where(and(eq(portfolios.userId, userId), eq(portfolios.id, portfolioId)))
  if (!pf) throw notFound('ไม่พบพอร์ตนี้')
  return pf
}

/** The live policy of one portfolio (null = none written yet). */
export async function getPolicy(userId: string, portfolioId: string): Promise<PolicyView | null> {
  await ownPortfolio(userId, portfolioId)
  const [row] = await db
    .select()
    .from(investmentPolicies)
    .where(and(eq(investmentPolicies.portfolioId, portfolioId), eq(investmentPolicies.isCurrent, true)))
    .orderBy(desc(investmentPolicies.version))
    .limit(1)
  return row ? toPolicyView(row) : null
}

/** Live policies of all of the user's portfolios, keyed by portfolio id. */
export async function getCurrentPolicies(userId: string, portfolioIds?: string[]): Promise<Map<string, PolicyView>> {
  const rows = await db
    .select({ policy: investmentPolicies })
    .from(investmentPolicies)
    .innerJoin(portfolios, eq(portfolios.id, investmentPolicies.portfolioId))
    .where(
      and(
        eq(portfolios.userId, userId),
        eq(investmentPolicies.isCurrent, true),
        portfolioIds ? inArray(investmentPolicies.portfolioId, portfolioIds.length ? portfolioIds : ['00000000-0000-0000-0000-000000000000']) : undefined,
      ),
    )
    .orderBy(investmentPolicies.version)
  const out = new Map<string, PolicyView>()
  for (const r of rows) out.set(r.policy.portfolioId, toPolicyView(r.policy))
  return out
}

/** GOAL-06: every version, newest first. */
export async function listPolicyVersions(userId: string, portfolioId: string): Promise<PolicyView[]> {
  await ownPortfolio(userId, portfolioId)
  const rows = await db
    .select()
    .from(investmentPolicies)
    .where(eq(investmentPolicies.portfolioId, portfolioId))
    .orderBy(desc(investmentPolicies.version))
  return rows.map(toPolicyView)
}

function normalise(input: PolicyInput) {
  const allocation: TargetAllocationItem[] = input.targetAllocation
    .filter((t) => t.key && Number(t.targetPct) > 0)
    .map((t) => ({ kind: t.kind, key: t.key, label: t.label?.trim() || undefined, targetPct: Math.round(Number(t.targetPct) * 100) / 100 }))
  const issues = validateAllocation(input.targetAllocation)
  if (issues.includes('OVER_100')) throw invalid('สัดส่วนเป้าหมายรวมกันต้องไม่เกิน 100%', { targetAllocation: 'รวมเกิน 100%' })
  if (issues.includes('DUPLICATE')) throw invalid('มีรายการซ้ำกันในสัดส่วนเป้าหมาย', { targetAllocation: 'มีรายการซ้ำ' })
  if (issues.includes('NEGATIVE')) throw invalid('สัดส่วนเป้าหมายต้องไม่ติดลบ', { targetAllocation: 'ต้องไม่ติดลบ' })
  for (const t of allocation) {
    if (t.kind === 'ASSET_CLASS' && !(ASSET_CLASSES as readonly string[]).includes(t.key)) {
      throw invalid('ประเภทสินทรัพย์ไม่ถูกต้อง', { targetAllocation: t.key })
    }
  }
  const positive = (v: number | null | undefined) => (v === null || v === undefined || !(v > 0) ? null : v)
  const band = positive(input.rebalanceBandPct)
  if (band !== null && band > 50) throw invalid('กรอบ rebalance ต้องไม่เกิน 50%', { rebalanceBandPct: 'ไม่เกิน 50%' })
  const dd = positive(input.drawdownLimitPct)
  if (dd !== null && dd > 100) throw invalid('ขีดจำกัดขาดทุนต้องไม่เกิน 100%', { drawdownLimitPct: 'ไม่เกิน 100%' })
  const dcaDay = positive(input.dcaDay)
  if (dcaDay !== null && (dcaDay > 28 || !Number.isInteger(dcaDay))) throw invalid('วัน DCA ต้องอยู่ระหว่าง 1–28', { dcaDay: '1–28' })
  const maxHoldings = positive(input.maxHoldings)
  const horizon = positive(input.horizonMonths)
  const dca = positive(input.monthlyDca)
  return {
    templateKey: input.templateKey ?? null,
    objective: input.objective?.trim() || null,
    horizonMonths: horizon === null ? null : Math.round(horizon),
    rebalanceBandPct: band === null ? null : toDb(band),
    maxHoldings: maxHoldings === null ? null : Math.round(maxHoldings),
    drawdownLimitPct: dd === null ? null : toDb(dd),
    monthlyDca: dca === null ? null : toDb(dca),
    dcaDay: dca === null ? null : (dcaDay ?? 1),
    dcaFirst: input.dcaFirst ?? true,
    targetAllocation: allocation,
    changeReason: input.changeReason?.trim() || null,
  }
}

/**
 * GOAL-03 / GOAL-06: saving never edits in place — it adds a new version, keeps the previous
 * ones, and (ALERT-05) re-syncs the portfolio's default alert rules.
 */
export async function savePolicy(userId: string, portfolioId: string, input: PolicyInput): Promise<PolicyView> {
  const pf = await ownPortfolio(userId, portfolioId)
  const values = normalise(input)
  const row = await db.transaction(async (tx) => {
    const [last] = await tx
      .select({ version: investmentPolicies.version })
      .from(investmentPolicies)
      .where(eq(investmentPolicies.portfolioId, portfolioId))
      .orderBy(desc(investmentPolicies.version))
      .limit(1)
    await tx.update(investmentPolicies).set({ isCurrent: false }).where(eq(investmentPolicies.portfolioId, portfolioId))
    const [created] = await tx
      .insert(investmentPolicies)
      .values({ portfolioId, version: (last?.version ?? 0) + 1, isCurrent: true, ...values })
      .returning()
    await syncIpsAlertRules(tx, userId, portfolioId, created!)
    return created!
  })
  if (row.version > 1) {
    await addJournalEntry(userId, {
      kind: 'IPS_CHANGE',
      note: `ปรับแผนลงทุนพอร์ต "${pf.name}" เป็นฉบับที่ ${row.version}${row.changeReason ? ` — ${row.changeReason}` : ''}`,
      ref: { portfolioId },
    })
  }
  return toPolicyView(row)
}

/**
 * ALERT-05: one DRIFT_BAND and one DRAWDOWN_PCT rule per portfolio with `origin = 'IPS_DEFAULT'`,
 * created / updated / removed to mirror the policy. Existing rows keep the user's channel and
 * on/off choices; only `params` follow the policy.
 */
export async function syncIpsAlertRules(
  tx: DbOrTx,
  userId: string,
  portfolioId: string,
  policy: Pick<PolicyRow, 'rebalanceBandPct' | 'drawdownLimitPct' | 'targetAllocation'>,
): Promise<void> {
  const want = new Map<'DRIFT_BAND' | 'DRAWDOWN_PCT', number>()
  if (policy.rebalanceBandPct !== null && (policy.targetAllocation ?? []).length > 0) want.set('DRIFT_BAND', Number(policy.rebalanceBandPct))
  if (policy.drawdownLimitPct !== null) want.set('DRAWDOWN_PCT', Number(policy.drawdownLimitPct))

  const existing = await tx
    .select()
    .from(alertRules)
    .where(and(eq(alertRules.userId, userId), eq(alertRules.portfolioId, portfolioId), eq(alertRules.origin, 'IPS_DEFAULT')))
  const seen = new Set<string>()
  for (const r of existing) {
    const pct = r.type === 'DRIFT_BAND' || r.type === 'DRAWDOWN_PCT' ? want.get(r.type) : undefined
    if (pct === undefined || seen.has(r.type)) {
      await tx.delete(alertRules).where(eq(alertRules.id, r.id))
      continue
    }
    seen.add(r.type)
    if (r.params.pct !== pct) await tx.update(alertRules).set({ params: { ...r.params, pct } }).where(eq(alertRules.id, r.id))
  }
  for (const [type, pct] of want) {
    if (seen.has(type)) continue
    await tx.insert(alertRules).values({ userId, type, portfolioId, params: { pct }, origin: 'IPS_DEFAULT' })
  }
}
