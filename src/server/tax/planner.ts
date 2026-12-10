/**
 * Read model of the tax planner (TAX-02 … TAX-07). One function builds everything the page,
 * the dashboard card, the rules and the AI snapshot need for a tax year. Money math happens in
 * `@/domain/tax` (Decimal); the view carries rounded numbers for display only.
 */
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { buckets, type HoldingRule, type OtherDeduction } from '@/db/schema'
import { todayBkk, type ISODate } from '@/domain/dates'
import { D, Decimal, toNum } from '@/domain/money'
import {
  buildChecklist,
  computeTaxPosition,
  evaluateLots,
  planSaving,
  planSchedule,
  summarizeLots,
  type ChecklistStatus,
  type LotResult,
  type LotsSummary,
  type PlanMethod,
  type RoomLimit,
  type TaxInputs,
  type TaxLot,
  type TaxSeason,
} from '@/domain/tax'
import { loadBucketStates } from '@/server/buckets/state'
import type { Valuation } from '@/server/core/valuation'
import { getTaxConfig, listTaxYears, loadHoldingRules, toEngineConfig } from './config'
import { boughtIn, type TaxFacts, type TaxPurchase } from './facts'
import { getTaxProfile, type TaxProfileView } from './profile'

export type RoomView = {
  fundType: string
  label: string
  groupCapKey: string | null
  /** the rule's % cap and what it means in baht for this income */
  pctCap: number | null
  pctCapAmount: number | null
  thbCap: number | null
  ownCap: number | null
  bought: number
  deductible: number
  excess: number
  groupCap: number | null
  groupUsed: number
  room: number
  limitedBy: RoomLimit
  saving: number
  usedPct: number
  holdingRule: HoldingRule
  continuityNote: string | null
  notes: string | null
  /** TAX-03 plan target for the year (0 = none) */
  planTarget: number
}

export type TaxLotView = {
  id: string
  portfolioId: string
  portfolioName: string
  instrumentId: string
  symbol: string
  name: string
  fundType: string
  /** date that counts for the holding period */
  originDate: ISODate
  /** date the units entered this fund (later than originDate after a switch) */
  acquiredDate: ISODate
  taxYear: number
  units: number
  costThb: number
  valueThb: number
  rule: HoldingRule | null
  eligibleDate: ISODate | null
  holdingDate: ISODate | null
  ageDate: ISODate | null
  status: LotResult['status']
  daysLeft: number | null
  blockedBy: LotResult['blockedBy']
}

export type ChecklistItemView =
  | { kind: 'MISSING'; key: string; status: ChecklistStatus; fundType: string; label: string; goal: number; goalSource: 'PLAN' | 'FULL_ROOM'; bought: number; missing: number; saving: number }
  | { kind: 'CUTOFF'; key: 'CUTOFF'; status: ChecklistStatus; date: ISODate | null; daysLeft: number | null }
  | { kind: 'CERTIFICATE'; key: 'CERTIFICATE'; status: ChecklistStatus }

export type PlanBucketView = {
  id: string
  name: string
  icon: string | null
  /** what the bucket holds today */
  balance: number
  targetAmount: number
  monthlyContribution: number
  dueDate: ISODate
  /** what the bucket is expected to hold on its due date (balance + contributions still to come) */
  projectedAtDue: number
  /**
   * The bucket's own target / due date match the plan (target = what is still to buy, due no later
   * than the plan's last day). Only then do /buckets and /tax show the same shortfall; otherwise
   * both pages offer the one-tap sync.
   */
  inSync: boolean
}

export type PlanView = {
  method: PlanMethod
  dcaSharePct: number
  targets: Record<string, number>
  hasTargets: boolean
  /** sum of the yearly targets */
  totalTarget: number
  /** already bought toward the targets */
  boughtTowardTarget: number
  /** still to buy to reach the targets (never more than the legal room) */
  remaining: number
  /** tax saved by finishing the plan */
  remainingSaving: number
  /** last day to buy used for the schedule: the user's cut-off or 31 Dec */
  endDate: ISODate
  monthsLeft: number
  monthly: number
  lumpSum: number
  /** the linked sinking-fund bucket (SINK-08) */
  bucket: PlanBucketView | null
  /** buckets tied to this tax year the user can link */
  bucketOptions: { id: string; name: string }[]
  /** bucket projection at its due date − remaining (negative = the bucket will be short by that much) */
  bucketGap: number | null
}

export type TaxPositionView = {
  income: number
  /** the year's expense-deduction rule, for explaining the number */
  expenseRule: { pct: number; cap: number }
  expense: number
  personalAllowance: number
  otherDeductions: number
  otherDeductionsOverCap: number
  fundDeductions: number
  totalDeductions: number
  netIncome: number
  tax: number
  taxWithoutFunds: number
  savedSoFar: number
  marginalRatePct: number
  effectiveRatePct: number
  totalRoom: number
  totalSaving: number
  boughtTotal: number
  groups: { key: string; cap: number | null; usedByDeductions: number; usedByFunds: number; remaining: number | null }[]
  unrecognisedPurchases: { fundType: string; amount: number }[]
}

export type TaxPlannerView = {
  taxYear: number
  today: ISODate
  season: TaxSeason
  years: { taxYear: number; verified: boolean }[]
  profile: TaxProfileView
  /** BR-07: false → the year has no rule config and nothing below is calculated */
  hasConfig: boolean
  verified: boolean
  configNotes: string | null
  /** group cap keys of this year's config (for the deduction form) */
  groupCapKeys: string[]
  position: TaxPositionView | null
  rooms: RoomView[]
  plan: PlanView | null
  checklist: { items: ChecklistItemView[]; totalMissing: number } | null
  purchases: TaxPurchase[]
  lots: TaxLotView[]
  lotsSummary: LotsSummary & { lockedValueThb: number; sellableValueThb: number }
}

/**
 * TAX-03 ↔ SINK-08: the linked bucket should hold what the plan still has to buy, by the plan's
 * last day. Nothing left to buy → nothing to sync.
 */
export function bucketInSync(b: { targetAmount: string | number; dueDate: ISODate }, remaining: Decimal, endDate: ISODate): boolean {
  if (remaining.lte(0)) return true
  return D(b.targetAmount).minus(remaining).abs().lt(1) && b.dueDate <= endDate
}

const n = (v: Decimal | null, dp = 2) => (v === null ? null : toNum(v, dp))

/** Tax lots of every held tax-saving fund, judged by the rule of their purchase year (TAX-04). */
export async function buildLots(
  userId: string,
  valuation: Valuation,
  facts: TaxFacts,
  birthYear: number | null,
  today: ISODate,
): Promise<TaxLotView[]> {
  type Raw = TaxLot & { portfolioId: string; portfolioName: string; symbol: string; name: string; acquiredDate: ISODate; costThb: number; valueThb: number }
  const raw: Raw[] = []
  for (const pf of valuation.portfolios) {
    for (const h of pf.holdings) {
      if (!h.fundType || !h.taxEligible) continue
      const fxNow = h.valueNative > 0 ? h.valueThb / h.valueNative : 1
      for (const l of h.lots) {
        raw.push({
          id: `${pf.id}:${h.instrumentId}:${l.txId}:${l.originTxId}`,
          instrumentId: h.instrumentId,
          fundType: h.fundType,
          originDate: l.originDate,
          units: l.remaining,
          portfolioId: pf.id,
          portfolioName: pf.name,
          symbol: h.symbol,
          name: h.name,
          acquiredDate: l.date,
          costThb: toNum(D(l.remaining).times(l.unitCost).times(l.fx), 2),
          valueThb: toNum(D(l.remaining).times(h.price).times(fxNow), 2),
        })
      }
    }
  }
  if (raw.length === 0) return []
  const ruleFor = await loadHoldingRules(userId)
  return evaluateLots(raw, { today, birthYear, ruleFor, firstPurchase: facts.firstPurchase })
    .map((l) => ({
      id: l.id,
      portfolioId: l.portfolioId,
      portfolioName: l.portfolioName,
      instrumentId: l.instrumentId,
      symbol: l.symbol,
      name: l.name,
      fundType: l.fundType,
      originDate: l.originDate,
      acquiredDate: l.acquiredDate,
      taxYear: l.taxYear,
      units: toNum(l.units, 4),
      costThb: l.costThb,
      valueThb: l.valueThb,
      rule: l.rule,
      eligibleDate: l.eligibleDate,
      holdingDate: l.holdingDate,
      ageDate: l.ageDate,
      status: l.status,
      daysLeft: l.daysLeft,
      blockedBy: l.blockedBy,
    }))
    .sort((a, b) => (a.originDate === b.originDate ? a.symbol.localeCompare(b.symbol) : a.originDate < b.originDate ? -1 : 1))
}

function lotsSummaryOf(lots: TaxLotView[]): TaxPlannerView['lotsSummary'] {
  const base = summarizeLots(lots)
  let locked = 0
  let sellable = 0
  for (const l of lots) {
    if (l.status === 'SELLABLE') sellable += l.valueThb
    else locked += l.valueThb
  }
  return { ...base, lockedValueThb: toNum(locked, 2), sellableValueThb: toNum(sellable, 2) }
}

export type PlannerDeps = { valuation: Valuation; facts: TaxFacts; today?: ISODate }

export async function buildTaxPlanner(userId: string, taxYear: number, deps: PlannerDeps): Promise<TaxPlannerView> {
  const today = deps.today ?? deps.valuation.today ?? todayBkk()
  const [cfg, years, profile] = await Promise.all([
    getTaxConfig(userId, taxYear),
    listTaxYears(userId),
    getTaxProfile(userId, taxYear),
  ])
  const lots = await buildLots(userId, deps.valuation, deps.facts, profile.birthYear, today)
  const purchases = deps.facts.purchases.filter((p) => p.taxYear === taxYear).sort((a, b) => (a.date < b.date ? 1 : -1))
  const season = buildChecklist({ taxYear, today, rooms: [], targets: {} }).season

  const common = {
    taxYear,
    today,
    season,
    years,
    profile,
    purchases,
    lots,
    lotsSummary: lotsSummaryOf(lots),
  }
  // BR-07: no config for the year → warn and calculate nothing
  if (!cfg) {
    return { ...common, hasConfig: false, verified: false, configNotes: null, groupCapKeys: [], position: null, rooms: [], plan: null, checklist: null }
  }

  const engine = toEngineConfig(cfg)
  const inputs: TaxInputs = {
    income: profile.estIncome,
    config: engine.config,
    fundRules: engine.fundRules,
    otherDeductions: profile.otherDeductions as OtherDeduction[],
    purchases: boughtIn(deps.facts, taxYear),
  }
  const pos = computeTaxPosition(inputs)
  const ruleRow = new Map(cfg.rules.map((r) => [r.fundType, r]))
  const targets = profile.plan.targets ?? {}

  const rooms: RoomView[] = pos.rooms.map((r) => {
    const row = ruleRow.get(r.fundType)!
    return {
      fundType: r.fundType,
      label: r.label,
      groupCapKey: r.groupCapKey,
      pctCap: row.pctCap === null ? null : D(row.pctCap).toNumber(),
      pctCapAmount: n(r.pctCapAmount),
      thbCap: n(r.thbCap),
      ownCap: n(r.ownCap),
      bought: toNum(r.bought, 2),
      deductible: toNum(r.deductible, 2),
      excess: toNum(r.excess, 2),
      groupCap: n(r.groupCap),
      groupUsed: toNum(r.groupUsed, 2),
      room: toNum(r.room, 2),
      limitedBy: r.limitedBy,
      saving: toNum(r.saving, 2),
      usedPct: toNum(r.usedPct, 2),
      holdingRule: row.holdingRule,
      continuityNote: row.continuityNote,
      notes: row.notes,
      planTarget: targets[r.fundType] ?? 0,
    }
  })

  // checklist (TAX-07)
  const checklist = buildChecklist({
    taxYear,
    today,
    rooms: pos.rooms.map((r) => ({ fundType: r.fundType, label: r.label, bought: r.bought, room: r.room })),
    targets,
    cutoffDate: profile.plan.cutoffDate ?? null,
    certificatesCollected: profile.plan.certificatesCollected,
  })
  const checklistItems: ChecklistItemView[] = checklist.items.map((i) => {
    if (i.kind !== 'MISSING') return i
    const extra = planSaving(inputs, { [i.fundType]: i.goal })
    return { ...i, goal: toNum(i.goal, 2), bought: toNum(i.bought, 2), missing: toNum(i.missing, 2), saving: toNum(extra.saving, 2) }
  })

  // plan (TAX-03): targets are yearly totals; what is left is capped by the legal room
  const method: PlanMethod = profile.plan.method ?? 'LUMP_SUM'
  const knownTargets = Object.fromEntries(Object.entries(targets).filter(([k]) => ruleRow.get(k)?.enabled))
  const cappedTargets: Record<string, Decimal> = {}
  let totalTarget = D(0)
  let boughtToward = D(0)
  for (const r of pos.rooms) {
    const target = D(knownTargets[r.fundType])
    if (target.lte(0)) continue
    totalTarget = totalTarget.plus(target)
    boughtToward = boughtToward.plus(Decimal.min(r.bought, target))
    cappedTargets[r.fundType] = Decimal.min(target, r.bought.plus(r.room))
  }
  const follow = planSaving(inputs, cappedTargets)
  const endDate = profile.plan.cutoffDate && profile.plan.cutoffDate.startsWith(String(taxYear)) ? profile.plan.cutoffDate : `${taxYear}-12-31`
  const dcaSharePct = profile.plan.dcaSharePct ?? 50
  const schedule = planSchedule({ method, remaining: follow.extra, today, endDate, dcaSharePct })

  const bucketRows = await db
    .select()
    .from(buckets)
    .where(and(eq(buckets.userId, userId), eq(buckets.linkedTaxYear, taxYear), isNull(buckets.archivedAt)))
  // TAX-03 "ผูกอัตโนมัติ": the stored link wins; otherwise the bucket tied to this tax year
  const linked = bucketRows.find((b) => b.id === profile.plan.bucketId) ?? bucketRows[0] ?? null
  // the bucket's own projection, so /tax and /buckets talk about the same number (TAX-03 ↔ SINK-02)
  const [bucketState] = linked ? await loadBucketStates(userId, { ids: [linked.id], valuation: deps.valuation, today }) : []
  const bucketPf = linked?.portfolioId ? deps.valuation.portfolios.find((p) => p.id === linked.portfolioId) : undefined
  const projected = bucketState ? bucketState.schedule.projectedAtDue : D(bucketPf?.valueThb ?? 0)
  const bucket: PlanBucketView | null = linked
    ? {
        id: linked.id,
        name: linked.name,
        icon: linked.icon,
        balance: bucketState ? toNum(bucketState.split.total, 2) : (bucketPf?.valueThb ?? 0),
        targetAmount: D(linked.targetAmount).toNumber(),
        monthlyContribution: D(linked.monthlyContribution).toNumber(),
        dueDate: linked.dueDate,
        projectedAtDue: toNum(projected, 2),
        inSync: bucketInSync({ targetAmount: linked.targetAmount, dueDate: linked.dueDate }, follow.extra, endDate),
      }
    : null

  const plan: PlanView = {
    method,
    dcaSharePct,
    targets: Object.fromEntries(rooms.map((r) => [r.fundType, r.planTarget])),
    hasTargets: totalTarget.gt(0),
    totalTarget: toNum(totalTarget, 2),
    boughtTowardTarget: toNum(boughtToward, 2),
    remaining: toNum(follow.extra, 2),
    remainingSaving: toNum(follow.saving, 2),
    endDate,
    monthsLeft: schedule.monthsLeft,
    monthly: toNum(schedule.monthly, 2),
    lumpSum: toNum(schedule.lumpSum, 2),
    bucket,
    bucketOptions: bucketRows.map((b) => ({ id: b.id, name: b.name })),
    bucketGap: bucket ? toNum(projected.minus(follow.extra), 2) : null,
  }

  const position: TaxPositionView = {
    income: toNum(pos.income, 2),
    expenseRule: { pct: D(cfg.config.expenseDeductionPct).toNumber(), cap: D(cfg.config.expenseDeductionCap).toNumber() },
    expense: toNum(pos.expense, 2),
    personalAllowance: toNum(pos.personalAllowance, 2),
    otherDeductions: toNum(pos.otherDeductions, 2),
    otherDeductionsOverCap: toNum(pos.otherDeductionsOverCap, 2),
    fundDeductions: toNum(pos.fundDeductions, 2),
    totalDeductions: toNum(pos.totalDeductions, 2),
    netIncome: toNum(pos.netIncome, 2),
    tax: toNum(pos.tax, 2),
    taxWithoutFunds: toNum(pos.taxWithoutFunds, 2),
    savedSoFar: toNum(pos.savedSoFar, 2),
    marginalRatePct: pos.marginalRatePct,
    effectiveRatePct: toNum(pos.effectiveRatePct, 2),
    totalRoom: toNum(pos.totalRoom, 2),
    totalSaving: toNum(pos.totalSaving, 2),
    boughtTotal: toNum(
      pos.rooms.reduce((a, r) => a.plus(r.bought), D(0)),
      2,
    ),
    groups: pos.groups.map((g) => ({
      key: g.key,
      cap: n(g.cap),
      usedByDeductions: toNum(g.usedByDeductions, 2),
      usedByFunds: toNum(g.usedByFunds, 2),
      remaining: n(g.remaining),
    })),
    unrecognisedPurchases: pos.unrecognisedPurchases.map((u) => ({ fundType: u.fundType, amount: toNum(u.amount, 2) })),
  }

  return {
    ...common,
    hasConfig: true,
    verified: cfg.config.verified,
    configNotes: cfg.config.notes,
    groupCapKeys: Object.keys(cfg.config.groupCaps),
    position,
    rooms,
    plan,
    checklist: { items: checklistItems, totalMissing: toNum(checklist.totalMissing, 2) },
  }
}
