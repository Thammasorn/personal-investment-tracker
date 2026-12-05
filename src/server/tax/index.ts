/**
 * TAX — public server contract.
 *
 *  - `checkSellWarning`  TAX-08, called by the transaction form before saving a SELL / SWITCH_OUT
 *  - `getTaxSummary`     compact numbers for the dashboard, the monthly review and the AI snapshot
 *  - `getTaxPlanner`     the full read model of the /tax page
 *  - `listTaxPurchases`  this year's deductible purchases (RPT-03 data)
 *
 * Every number is derived from the user's editable rule config of that tax year (TAX-01);
 * a year without config is reported as `hasConfig: false` and not calculated (BR-07).
 */
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { yearOf, type ISODate } from '@/domain/dates'
import { D, toNum } from '@/domain/money'
import { buildLedger, positionKey } from '@/domain/positions'
import { checkSale, type LotsSummary, type RoomLimit, type SaleSlice, type TaxLot } from '@/domain/tax'
import { formatDate, formatNumber } from '@/lib/format'
import { loadLedger } from '@/server/core/ledger'
import { getSettings } from '@/server/core/settings'
import { getValuation } from '@/server/core/valuation'
import { loadHoldingRules } from './config'
import { getTaxFacts, type TaxPurchase } from './facts'
import { buildTaxPlanner, type TaxPlannerView } from './planner'

export type { TaxPlannerView, RoomView, TaxLotView, PlanView, ChecklistItemView, TaxPositionView } from './planner'
export type { TaxPurchase } from './facts'
export type { FundMonitor, MonitorFund, MonitorPeer, PerfView } from './monitor'
export { getTaxConfig, listTaxYears, createTaxYear } from './config'
export { getTaxProfile } from './profile'

export type SellWarning = {
  code: 'HOLDING_PERIOD' | 'AGE_RULE' | 'NO_CONFIG'
  severity: 'WARN' | 'BLOCK'
  message: string
  /** units of this sale that would break the rule */
  unitsAffected?: number
  eligibleFrom?: ISODate
}

const fmtUnits = (v: { toNumber(): number }) => formatNumber(v.toNumber(), 4)
const fmtDates = (dates: ISODate[]) => [...new Set(dates)].sort().map((d) => formatDate(d, 'th')).join(', ')
const CONSEQUENCE = 'ถ้าขายก่อนครบเงื่อนไข อาจต้องคืนภาษีที่เคยลดหย่อนไปพร้อมเงินเพิ่ม — ตรวจสอบกับ บลจ. หรือกรมสรรพากรก่อนตัดสินใจ'

/**
 * TAX-08: called by the transaction form BEFORE saving a SELL / SWITCH_OUT. Returns warnings
 * when the sale would breach a tax-saving fund's holding rule (per the config of the year each
 * lot was bought in). Units are taken first-in-first-out, the way funds are redeemed.
 * `switchToInstrumentId` is set for a switch: staying inside the same fund type is allowed.
 * The app never blocks the entry — the user may really have sold — so every finding is a WARN.
 */
export async function checkSellWarning(
  userId: string,
  input: {
    portfolioId: string
    instrumentId: string
    quantity: number
    tradeDate: ISODate
    switchToInstrumentId?: string | null
    /** when editing an existing sale: leave it out of the holding it is checked against */
    excludeTransactionId?: string
  },
): Promise<SellWarning[]> {
  if (!(input.quantity > 0)) return []
  const ids = [input.instrumentId, ...(input.switchToInstrumentId ? [input.switchToInstrumentId] : [])]
  const rows = await db.select().from(instruments).where(inArray(instruments.id, ids))
  const fund = rows.find((r) => r.id === input.instrumentId)
  if (!fund || !fund.fundType || !fund.taxEligible) return []
  const target = input.switchToInstrumentId ? rows.find((r) => r.id === input.switchToInstrumentId) : undefined
  const isSwitch = !!input.switchToInstrumentId
  const switchToFundType = isSwitch ? (target?.taxEligible ? (target.fundType ?? null) : null) : undefined

  const [loaded, settings, ruleFor, facts] = await Promise.all([
    loadLedger(userId, { portfolioIds: [input.portfolioId], includeArchived: true }),
    getSettings(userId),
    loadHoldingRules(userId),
    getTaxFacts(userId),
  ])
  const ledger = buildLedger(
    loaded.txs.filter((t) => t.tradeDate <= input.tradeDate && t.id !== input.excludeTransactionId),
    { costMethod: settings.costMethod, trackCash: () => false },
  )
  const position = ledger.positions.get(positionKey(input.portfolioId, input.instrumentId))
  const lots: TaxLot[] = (position?.lots ?? [])
    .filter((l) => l.remaining.gt(0))
    .map((l) => ({ id: `${l.txId}:${l.originTxId}`, instrumentId: fund.id, fundType: fund.fundType!, originDate: l.originDate, units: l.remaining }))

  const check = checkSale(
    lots,
    input.quantity,
    { today: input.tradeDate, birthYear: settings.birthYear, ruleFor, firstPurchase: facts.firstPurchase },
    { fundType: fund.fundType, switchToFundType },
  )
  if (check.breachUnits.isZero()) return []

  const breached = check.slices.filter((s) => s.breach)
  const lead = isSwitch
    ? `สับเปลี่ยนจาก ${fund.symbol} (${fund.fundType}) ไป${target ? ` ${target.symbol}` : 'กองอื่น'} ซึ่ง${switchToFundType ? `เป็นกองประเภท ${switchToFundType}` : 'ไม่ใช่กองลดหย่อนภาษี'} ถือเป็นการขาย — `
    : ''
  const units = (slices: SaleSlice[]) => slices.reduce((a, s) => a.plus(s.units), D(0))
  const latest = (slices: SaleSlice[]) =>
    slices.reduce<ISODate | undefined>((a, s) => (s.lot.eligibleDate && (!a || s.lot.eligibleDate > a) ? s.lot.eligibleDate : a), undefined)
  const out: SellWarning[] = []

  const holding = breached.filter((s) => s.lot.status === 'LOCKED' && s.lot.rule?.type === 'YEARS_FROM_PURCHASE')
  if (holding.length) {
    const rule = holding[0]!.lot.rule as { years: number }
    const eligibleFrom = latest(holding)
    out.push({
      code: 'HOLDING_PERIOD',
      severity: 'WARN',
      unitsAffected: toNum(units(holding), 4),
      eligibleFrom,
      message:
        `${lead}${fmtUnits(units(holding))} หน่วยของรายการนี้ (ซื้อเมื่อ ${fmtDates(holding.map((s) => s.lot.originDate))}) ยังถือไม่ครบ ${rule.years} ปี` +
        `${eligibleFrom ? ` ขายได้โดยไม่ผิดเงื่อนไขตั้งแต่ ${formatDate(eligibleFrom, 'th')}` : ''} ${CONSEQUENCE}`,
    })
  }

  const age = breached.filter((s) => s.lot.rule?.type === 'AGE_AND_YEARS')
  if (age.length) {
    const rule = age[0]!.lot.rule as { minAge: number; years: number }
    const unknownAge = age.some((s) => s.lot.status === 'NEEDS_BIRTH_YEAR')
    const eligibleFrom = unknownAge ? undefined : latest(age)
    out.push({
      code: 'AGE_RULE',
      severity: 'WARN',
      unitsAffected: toNum(units(age), 4),
      eligibleFrom,
      message:
        `${lead}${fmtUnits(units(age))} หน่วยของรายการนี้ต้องถือจนอายุครบ ${rule.minAge} ปี และครบ ${rule.years} ปีนับจากวันที่ซื้อครั้งแรก` +
        (unknownAge
          ? ' — ยังไม่ได้ระบุปีเกิด ระบบจึงยืนยันเงื่อนไขอายุไม่ได้ (ใส่ปีเกิดได้ที่หน้าลดหย่อนภาษี)'
          : eligibleFrom
            ? ` ขายได้โดยไม่ผิดเงื่อนไขตั้งแต่ ${formatDate(eligibleFrom, 'th')}`
            : '') +
        ` ${CONSEQUENCE}`,
    })
  }

  const noConfig = breached.filter((s) => s.lot.status === 'NO_CONFIG')
  if (noConfig.length) {
    const years = [...new Set(noConfig.map((s) => yearOf(s.lot.originDate)))].sort()
    out.push({
      code: 'NO_CONFIG',
      severity: 'WARN',
      unitsAffected: toNum(units(noConfig), 4),
      message:
        `${lead}${fmtUnits(units(noConfig))} หน่วยของรายการนี้ซื้อในปีภาษี ${years.join(', ')} ซึ่งยังไม่มีกฎภาษีในระบบ ` +
        'จึงตรวจเงื่อนไขการถือครองไม่ได้ — เพิ่มกฎของปีนั้นที่หน้า "ตั้งค่ากฎภาษี" แล้วตรวจอีกครั้งก่อนขาย',
    })
  }
  return out
}

/* ───────────────────────────── summaries ───────────────────────────── */

export type TaxSummary = {
  taxYear: number
  /** BR-07: false → no rule config for the year; all numbers are 0 and `rooms` is empty */
  hasConfig: boolean
  /** D-11: false while the config still holds unverified starting values */
  verified: boolean
  /** true once an estimated income has been entered (ACC-04) */
  hasProfile: boolean
  income: number
  estimatedTax: number
  /** tax saved so far by this year's purchases */
  savedSoFar: number
  marginalRatePct: number
  /** bought this year across all fund types */
  boughtTotal: number
  /** the most that can still be bought (shared caps counted once) and what it would save */
  totalRoom: number
  totalSaving: number
  rooms: {
    fundType: string
    label: string
    cap: number | null
    bought: number
    room: number
    saving: number
    groupCapKey: string | null
    limitedBy: RoomLimit
    planTarget: number
  }[]
  /** still to buy to reach the plan (or the full allowance when there is no plan) */
  missingToGoal: number
  cutoffDate: ISODate | null
  certificatesCollected: boolean
  lots: LotsSummary & { lockedValueThb: number; sellableValueThb: number }
}

function summarize(view: TaxPlannerView): TaxSummary {
  const p = view.position
  return {
    taxYear: view.taxYear,
    hasConfig: view.hasConfig,
    verified: view.verified,
    hasProfile: view.profile.exists && view.profile.estIncome > 0,
    income: view.profile.estIncome,
    estimatedTax: p?.tax ?? 0,
    savedSoFar: p?.savedSoFar ?? 0,
    marginalRatePct: p?.marginalRatePct ?? 0,
    boughtTotal: p?.boughtTotal ?? 0,
    totalRoom: p?.totalRoom ?? 0,
    totalSaving: p?.totalSaving ?? 0,
    rooms: view.rooms.map((r) => ({
      fundType: r.fundType,
      label: r.label,
      cap: r.ownCap,
      bought: r.bought,
      room: r.room,
      saving: r.saving,
      groupCapKey: r.groupCapKey,
      limitedBy: r.limitedBy,
      planTarget: r.planTarget,
    })),
    missingToGoal: view.checklist?.totalMissing ?? 0,
    cutoffDate: view.profile.plan.cutoffDate ?? null,
    certificatesCollected: !!view.profile.plan.certificatesCollected,
    lots: view.lotsSummary,
  }
}

/** Full read model of the planner page for one tax year. */
export async function getTaxPlanner(userId: string, taxYear: number): Promise<TaxPlannerView> {
  const [valuation, facts] = await Promise.all([getValuation(userId), getTaxFacts(userId)])
  return buildTaxPlanner(userId, taxYear, { valuation, facts })
}

/** Room per fund type, estimated tax, saving so far and a lots summary (dashboard, AI snapshot). */
export async function getTaxSummary(userId: string, taxYear: number): Promise<TaxSummary> {
  return summarize(await getTaxPlanner(userId, taxYear))
}

export { summarize as summarizeTaxPlanner }

/** RPT-03 data: purchases of tax-saving funds in one tax year, newest first. */
export async function listTaxPurchases(userId: string, taxYear: number): Promise<TaxPurchase[]> {
  const facts = await getTaxFacts(userId)
  return facts.purchases.filter((p) => p.taxYear === taxYear).sort((a, b) => (a.date < b.date ? 1 : -1))
}

/** Convenience for forms: is this instrument a tax-saving fund, and of which type? */
export async function getFundTaxType(instrumentId: string): Promise<string | null> {
  const [row] = await db
    .select({ fundType: instruments.fundType, taxEligible: instruments.taxEligible })
    .from(instruments)
    .where(eq(instruments.id, instrumentId))
  return row?.taxEligible ? row.fundType : null
}
