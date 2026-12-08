/**
 * Tax-saving planner maths (TAX-02, TAX-04, TAX-06, TAX-07, TAX-08). Pure — no IO.
 *
 * Nothing in this file knows a Thai tax rule (requirements §0 instruction 5, BR-07): brackets,
 * allowances, caps, group caps and holding rules all arrive as arguments, read by the service
 * layer from the user's editable `tax_year_configs` / `tax_fund_rules` rows of the tax year.
 */
import { addYears, diffDays, yearOf, type ISODate } from './dates'
import { D, Decimal, HUNDRED, ZERO, safeDiv, type Num } from './money'

/* ───────────────────────────── inputs ───────────────────────────── */

/** One step of the progressive scale. `upTo` = upper bound of net income (null = no bound). */
export type Bracket = { upTo: number | null; ratePct: number }

export type HoldingRule =
  /** sellable N years after the purchase date, counted date-to-date */
  | { type: 'YEARS_FROM_PURCHASE'; years: number }
  /** held ≥ `years` from the first purchase AND the holder has reached `minAge` */
  | { type: 'AGE_AND_YEARS'; minAge: number; years: number }
  | { type: 'NONE' }

export type TaxYearRules = {
  brackets: Bracket[]
  /** expense deduction: % of income … */
  expenseDeductionPct: Num
  /** … but not more than this many baht */
  expenseDeductionCap: Num
  personalAllowance: Num
  /** group cap key → baht cap shared by every deduction / fund type carrying that key */
  groupCaps: Record<string, Num>
}

export type FundRule = {
  fundType: string
  label: string
  /** % of income, null = no percentage cap */
  pctCap: Num | null
  /** baht, null = no baht cap */
  thbCap: Num | null
  groupCapKey: string | null
  holdingRule: HoldingRule
  enabled: boolean
}

export type DeductionItem = { key: string; label: string; amount: Num; groupCapKey?: string | null }

export type TaxInputs = {
  income: Num
  config: TaxYearRules
  fundRules: FundRule[]
  otherDeductions: DeductionItem[]
  /** baht of tax-saving funds bought in this tax year, per fund type */
  purchases: Record<string, Num>
}

/* ───────────────────────────── progressive tax ───────────────────────────── */

const byUpper = (a: Bracket, b: Bracket) =>
  a.upTo === null ? 1 : b.upTo === null ? -1 : a.upTo - b.upTo

/**
 * Progressive tax on `netIncome`. The scale is sorted by upper bound; if it has no open-ended
 * top step, income above the last bound is taxed at the last rate.
 */
export function progressiveTax(netIncome: Num, brackets: Bracket[]): Decimal {
  const income = Decimal.max(D(netIncome), ZERO)
  const steps = [...brackets].sort(byUpper)
  let tax = ZERO
  let lower = ZERO
  let lastRate = ZERO
  for (const step of steps) {
    if (income.lte(lower)) return tax
    lastRate = D(step.ratePct)
    const top = step.upTo === null ? income : Decimal.min(income, D(step.upTo))
    if (top.gt(lower)) tax = tax.plus(top.minus(lower).times(lastRate).div(HUNDRED))
    if (step.upTo === null) return tax
    lower = Decimal.max(lower, D(step.upTo))
  }
  if (income.gt(lower)) tax = tax.plus(income.minus(lower).times(lastRate).div(HUNDRED))
  return tax
}

/** Rate (%) applied to the last baht of `netIncome` — what one more baht of deduction saves. */
export function marginalRatePct(netIncome: Num, brackets: Bracket[]): number {
  const income = D(netIncome)
  if (income.lte(0)) return 0
  const steps = [...brackets].sort(byUpper)
  let rate = 0
  for (const step of steps) {
    rate = step.ratePct
    if (step.upTo === null || income.lte(step.upTo)) return rate
  }
  return rate
}

/** Expense deduction: % of income with a baht cap. */
export function expenseDeduction(income: Num, pct: Num, cap: Num): Decimal {
  const raw = Decimal.max(D(income), ZERO).times(D(pct)).div(HUNDRED)
  return Decimal.min(raw, Decimal.max(D(cap), ZERO))
}

/* ───────────────────────────── room & savings (TAX-02) ───────────────────────────── */

export type RoomLimit = 'PCT' | 'THB' | 'GROUP' | 'INCOME'

export type FundRoom = {
  fundType: string
  label: string
  groupCapKey: string | null
  /** pctCap × income (null when the rule has no % cap) */
  pctCapAmount: Decimal | null
  thbCap: Decimal | null
  /** the fund type's own cap = the smaller of the two above (null = no own cap) */
  ownCap: Decimal | null
  /** bought this tax year */
  bought: Decimal
  /** part of `bought` that really reduces taxable income */
  deductible: Decimal
  /** bought beyond the caps — no tax benefit */
  excess: Decimal
  /** group cap in baht (null = not in a capped group) */
  groupCap: Decimal | null
  /** everything already counted in the group (other deductions + all fund types) */
  groupUsed: Decimal
  /** "ซื้อได้อีก X บาท" */
  room: Decimal
  /** which limit makes `room` what it is */
  limitedBy: RoomLimit
  /** "ประหยัดภาษีได้ประมาณ Y บาท" = tax now − tax after buying `room` more */
  saving: Decimal
  /** deductible ÷ (deductible + room), 0–100 */
  usedPct: Decimal
}

export type GroupUsage = {
  key: string
  cap: Decimal | null
  /** from other deductions (PVD, pension insurance …) after capping */
  usedByDeductions: Decimal
  usedByFunds: Decimal
  used: Decimal
  remaining: Decimal | null
}

export type TaxPosition = {
  income: Decimal
  expense: Decimal
  personalAllowance: Decimal
  /** other deductions after group caps */
  otherDeductions: Decimal
  /** entered other deductions that exceed their group cap (not deductible) */
  otherDeductionsOverCap: Decimal
  /** fund purchases that count */
  fundDeductions: Decimal
  totalDeductions: Decimal
  netIncome: Decimal
  tax: Decimal
  /** tax if no tax-saving fund had been bought this year */
  taxWithoutFunds: Decimal
  /** saved so far by this year's purchases */
  savedSoFar: Decimal
  marginalRatePct: number
  /** effective rate on gross income, % */
  effectiveRatePct: Decimal
  rooms: FundRoom[]
  groups: GroupUsage[]
  /** the most that can still be bought across all fund types (shared caps counted once) */
  totalRoom: Decimal
  /** tax saved by buying `totalRoom` */
  totalSaving: Decimal
  /** purchases of fund types without an enabled rule this year — not deductible */
  unrecognisedPurchases: { fundType: string; amount: Decimal }[]
}

const nonNeg = (v: Decimal) => Decimal.max(v, ZERO)
const minOpt = (a: Decimal | null, b: Decimal | null): Decimal | null =>
  a === null ? b : b === null ? a : Decimal.min(a, b)

/**
 * The whole TAX-02 calculation for one tax year.
 *
 * net income = income − expense deduction − personal allowance − other deductions − fund purchases
 * (each limited by its own cap and by its group cap). Other deductions are counted into their
 * group first; fund types then share what is left, in the order of `fundRules`.
 */
export function computeTaxPosition(input: TaxInputs): TaxPosition {
  const income = nonNeg(D(input.income))
  const cfg = input.config
  const expense = expenseDeduction(income, cfg.expenseDeductionPct, cfg.expenseDeductionCap)
  const personal = nonNeg(D(cfg.personalAllowance))

  const groupCap = (key: string | null | undefined): Decimal | null =>
    key && cfg.groupCaps[key] !== undefined && cfg.groupCaps[key] !== null ? nonNeg(D(cfg.groupCaps[key])) : null

  // 1) other deductions: free ones count in full, grouped ones up to the group cap
  const groupByDeductions = new Map<string, Decimal>()
  let otherPlain = ZERO
  let otherOverCap = ZERO
  for (const d of input.otherDeductions) {
    const amount = nonNeg(D(d.amount))
    if (!d.groupCapKey) {
      otherPlain = otherPlain.plus(amount)
      continue
    }
    const cap = groupCap(d.groupCapKey)
    const used = groupByDeductions.get(d.groupCapKey) ?? ZERO
    const counted = cap === null ? amount : Decimal.min(amount, nonNeg(cap.minus(used)))
    groupByDeductions.set(d.groupCapKey, used.plus(counted))
    otherOverCap = otherOverCap.plus(amount.minus(counted))
  }
  const otherGrouped = [...groupByDeductions.values()].reduce((a, v) => a.plus(v), ZERO)
  const other = otherPlain.plus(otherGrouped)

  // 2) fund purchases, in rule order
  const rules = input.fundRules.filter((r) => r.enabled)
  const groupByFunds = new Map<string, Decimal>()
  const groupUsed = (key: string) => (groupByDeductions.get(key) ?? ZERO).plus(groupByFunds.get(key) ?? ZERO)
  const partial = rules.map((rule) => {
    const bought = nonNeg(D(input.purchases[rule.fundType]))
    const pctCapAmount = rule.pctCap === null ? null : nonNeg(income.times(D(rule.pctCap)).div(HUNDRED))
    const thbCap = rule.thbCap === null ? null : nonNeg(D(rule.thbCap))
    const ownCap = minOpt(pctCapAmount, thbCap)
    const gCap = groupCap(rule.groupCapKey)
    let deductible = ownCap === null ? bought : Decimal.min(bought, ownCap)
    if (rule.groupCapKey && gCap !== null) {
      deductible = Decimal.min(deductible, nonNeg(gCap.minus(groupUsed(rule.groupCapKey))))
    }
    if (rule.groupCapKey) {
      groupByFunds.set(rule.groupCapKey, (groupByFunds.get(rule.groupCapKey) ?? ZERO).plus(deductible))
    }
    return { rule, bought, pctCapAmount, thbCap, ownCap, gCap, deductible }
  })
  const fundDeductions = partial.reduce((a, p) => a.plus(p.deductible), ZERO)

  const baseDeductions = expense.plus(personal).plus(other)
  const totalDeductions = baseDeductions.plus(fundDeductions)
  const netIncome = nonNeg(income.minus(totalDeductions))
  const tax = progressiveTax(netIncome, cfg.brackets)
  const taxWithoutFunds = progressiveTax(nonNeg(income.minus(baseDeductions)), cfg.brackets)
  const savingOf = (extra: Decimal) => tax.minus(progressiveTax(nonNeg(netIncome.minus(extra)), cfg.brackets))

  // 3) room per fund type
  const rooms: FundRoom[] = partial.map((p) => {
    const ownRoom = p.ownCap === null ? null : nonNeg(p.ownCap.minus(p.bought))
    const used = p.rule.groupCapKey ? groupUsed(p.rule.groupCapKey) : ZERO
    const groupRoom = p.gCap === null ? null : nonNeg(p.gCap.minus(used))
    let room: Decimal
    let limitedBy: RoomLimit
    if (ownRoom === null && groupRoom === null) {
      room = netIncome
      limitedBy = 'INCOME'
    } else if (groupRoom !== null && (ownRoom === null || groupRoom.lt(ownRoom))) {
      room = groupRoom
      limitedBy = 'GROUP'
    } else {
      room = ownRoom!
      limitedBy =
        p.pctCapAmount !== null && (p.thbCap === null || p.pctCapAmount.lte(p.thbCap)) ? 'PCT' : 'THB'
    }
    return {
      fundType: p.rule.fundType,
      label: p.rule.label,
      groupCapKey: p.rule.groupCapKey,
      pctCapAmount: p.pctCapAmount,
      thbCap: p.thbCap,
      ownCap: p.ownCap,
      bought: p.bought,
      deductible: p.deductible,
      excess: p.bought.minus(p.deductible),
      groupCap: p.gCap,
      groupUsed: used,
      room,
      limitedBy,
      saving: savingOf(room),
      usedPct: safeDiv(p.deductible, p.deductible.plus(room)).times(HUNDRED),
    }
  })

  // 4) combined room: fill fund types one after another so shared group caps are counted once
  const simulated = new Map<string, Decimal>()
  let totalRoom = ZERO
  for (const r of rooms) {
    let extra = r.room
    if (r.groupCapKey && r.groupCap !== null) {
      const already = simulated.get(r.groupCapKey) ?? ZERO
      extra = Decimal.min(extra, nonNeg(r.groupCap.minus(r.groupUsed).minus(already)))
      simulated.set(r.groupCapKey, already.plus(extra))
    }
    totalRoom = totalRoom.plus(extra)
  }
  totalRoom = Decimal.min(totalRoom, netIncome)

  const groupKeys = new Set<string>([...groupByDeductions.keys(), ...groupByFunds.keys(), ...Object.keys(cfg.groupCaps)])
  const groups: GroupUsage[] = [...groupKeys].map((key) => {
    const cap = groupCap(key)
    const usedByDeductions = groupByDeductions.get(key) ?? ZERO
    const usedByFunds = groupByFunds.get(key) ?? ZERO
    const used = usedByDeductions.plus(usedByFunds)
    return { key, cap, usedByDeductions, usedByFunds, used, remaining: cap === null ? null : nonNeg(cap.minus(used)) }
  })

  const known = new Set(rules.map((r) => r.fundType))
  const unrecognisedPurchases = Object.entries(input.purchases)
    .filter(([fundType, amount]) => !known.has(fundType) && D(amount).gt(0))
    .map(([fundType, amount]) => ({ fundType, amount: D(amount) }))

  return {
    income,
    expense,
    personalAllowance: personal,
    otherDeductions: other,
    otherDeductionsOverCap: otherOverCap,
    fundDeductions,
    totalDeductions,
    netIncome,
    tax,
    taxWithoutFunds,
    savedSoFar: taxWithoutFunds.minus(tax),
    marginalRatePct: marginalRatePct(netIncome, cfg.brackets),
    effectiveRatePct: safeDiv(tax, income).times(HUNDRED),
    rooms,
    groups,
    totalRoom,
    totalSaving: savingOf(totalRoom),
    unrecognisedPurchases,
  }
}

/**
 * Tax saved by following a plan: `targets` are planned yearly totals per fund type (what has
 * been bought already counts toward them). Returns the saving versus buying nothing more.
 */
export function planSaving(input: TaxInputs, targets: Record<string, Num>): { extra: Decimal; saving: Decimal } {
  const planned: Record<string, Num> = { ...input.purchases }
  let extra = ZERO
  for (const [fundType, target] of Object.entries(targets)) {
    const bought = nonNeg(D(input.purchases[fundType]))
    const goal = nonNeg(D(target))
    if (goal.gt(bought)) {
      planned[fundType] = goal
      extra = extra.plus(goal.minus(bought))
    }
  }
  const now = computeTaxPosition(input)
  const after = computeTaxPosition({ ...input, purchases: planned })
  return { extra, saving: now.tax.minus(after.tax) }
}

/* ───────────────────────────── yearly plan (TAX-03) ───────────────────────────── */

export type PlanMethod = 'DCA' | 'LUMP_SUM' | 'MIXED'

export type PlanSchedule = {
  /** monthly purchases still possible up to `endDate`, this month included */
  monthsLeft: number
  /** buy this much every remaining month */
  monthly: Decimal
  /** buy this much in one go near the cut-off */
  lumpSum: Decimal
}

/**
 * Splits what is still to buy into monthly purchases and a year-end lump sum.
 * DCA = all monthly · LUMP_SUM = all at once · MIXED = `dcaSharePct` % monthly, the rest at once.
 */
export function planSchedule(input: {
  method: PlanMethod
  remaining: Num
  today: ISODate
  /** last day to buy (AMC cut-off, or 31 Dec) */
  endDate: ISODate
  dcaSharePct?: number
}): PlanSchedule {
  const remaining = nonNeg(D(input.remaining))
  const months =
    input.today > input.endDate
      ? 0
      : (yearOf(input.endDate) - yearOf(input.today)) * 12 + (Number(input.endDate.slice(5, 7)) - Number(input.today.slice(5, 7))) + 1
  if (months === 0 || input.method === 'LUMP_SUM') return { monthsLeft: months, monthly: ZERO, lumpSum: remaining }
  const share = input.method === 'DCA' ? HUNDRED : Decimal.min(Decimal.max(D(input.dcaSharePct ?? 50), ZERO), HUNDRED)
  const dcaPart = remaining.times(share).div(HUNDRED)
  return { monthsLeft: months, monthly: dcaPart.div(months), lumpSum: remaining.minus(dcaPart) }
}

/* ───────────────────────────── lots (TAX-04) ───────────────────────────── */

export type TaxLot = {
  id: string
  instrumentId: string
  fundType: string
  /** purchase date that counts for the holding period (survives fund switches) */
  originDate: ISODate
  /** units still held */
  units: Num
}

export type LotStatus =
  /** selling now breaks the condition */
  | 'LOCKED'
  | 'SELLABLE'
  /** the rule needs the holder's age and no birth year is on file */
  | 'NEEDS_BIRTH_YEAR'
  /** BR-07: the purchase year has no tax config, so nothing is calculated */
  | 'NO_CONFIG'

export type LotContext = {
  /** the date the lot is judged on (today, or the trade date of a planned sale) */
  today: ISODate
  birthYear: number | null
  /**
   * Holding rule of the lot's purchase tax year. `undefined` = that year has no config
   * (BR-07); `{ type: 'NONE' }` = configured, no holding condition.
   */
  ruleFor: (taxYear: number, fundType: string) => HoldingRule | undefined
  /** first purchase date per fund type — AGE_AND_YEARS counts its years from here */
  firstPurchase?: Record<string, ISODate>
}

export type LotResult<L extends TaxLot = TaxLot> = L & {
  taxYear: number
  rule: HoldingRule | null
  /** first date the lot can be sold without breaching (null when it cannot be computed) */
  eligibleDate: ISODate | null
  /** date the minimum holding years are complete (also set when the age part is unknown) */
  holdingDate: ISODate | null
  /** date the age condition is met (AGE_AND_YEARS with a known birth year) */
  ageDate: ISODate | null
  status: LotStatus
  /** days until `eligibleDate` (0 when sellable, null when unknown) */
  daysLeft: number | null
  /** which condition is still open */
  blockedBy: 'HOLDING_PERIOD' | 'AGE' | null
}

/**
 * Date by which a person born in `birthYear` has certainly reached `age`. Only the birth year
 * is stored, so the last day of that year is used (conservative: never unlocks too early).
 */
export function ageReachedDate(birthYear: number, age: number): ISODate {
  return `${String(birthYear + age).padStart(4, '0')}-12-31`
}

export function evaluateLot<L extends TaxLot>(lot: L, ctx: LotContext): LotResult<L> {
  const taxYear = yearOf(lot.originDate)
  const rule = ctx.ruleFor(taxYear, lot.fundType)
  const base = { ...lot, taxYear, rule: rule ?? null, holdingDate: null, ageDate: null, blockedBy: null }
  if (!rule) return { ...base, eligibleDate: null, status: 'NO_CONFIG', daysLeft: null }
  if (rule.type === 'NONE') return { ...base, eligibleDate: lot.originDate, status: 'SELLABLE', daysLeft: 0 }

  const open = (eligibleDate: ISODate) => {
    const daysLeft = Math.max(0, diffDays(ctx.today, eligibleDate))
    return { eligibleDate, daysLeft, status: (daysLeft > 0 ? 'LOCKED' : 'SELLABLE') as LotStatus }
  }

  if (rule.type === 'YEARS_FROM_PURCHASE') {
    const holdingDate = addYears(lot.originDate, rule.years)
    const r = open(holdingDate)
    return { ...base, holdingDate, ...r, blockedBy: r.status === 'LOCKED' ? 'HOLDING_PERIOD' : null }
  }

  // AGE_AND_YEARS
  const first = ctx.firstPurchase?.[lot.fundType]
  const start = first && first < lot.originDate ? first : lot.originDate
  const holdingDate = addYears(start, rule.years)
  if (ctx.birthYear === null) {
    return { ...base, holdingDate, eligibleDate: null, status: 'NEEDS_BIRTH_YEAR', daysLeft: null, blockedBy: 'AGE' }
  }
  const ageDate = ageReachedDate(ctx.birthYear, rule.minAge)
  const r = open(ageDate > holdingDate ? ageDate : holdingDate)
  const blockedBy = r.status !== 'LOCKED' ? null : ctx.today < ageDate ? 'AGE' : 'HOLDING_PERIOD'
  return { ...base, holdingDate, ageDate, ...r, blockedBy }
}

export function evaluateLots<L extends TaxLot>(lots: L[], ctx: LotContext): LotResult<L>[] {
  return lots.map((l) => evaluateLot(l, ctx))
}

export type LotsSummary = {
  total: number
  locked: number
  sellable: number
  needsBirthYear: number
  noConfig: number
  /** earliest future unlock date among locked lots */
  nextUnlockDate: ISODate | null
}

export function summarizeLots(lots: Pick<LotResult, 'status' | 'eligibleDate'>[]): LotsSummary {
  const out: LotsSummary = { total: lots.length, locked: 0, sellable: 0, needsBirthYear: 0, noConfig: 0, nextUnlockDate: null }
  for (const l of lots) {
    if (l.status === 'LOCKED') {
      out.locked += 1
      if (l.eligibleDate && (!out.nextUnlockDate || l.eligibleDate < out.nextUnlockDate)) out.nextUnlockDate = l.eligibleDate
    } else if (l.status === 'SELLABLE') out.sellable += 1
    else if (l.status === 'NEEDS_BIRTH_YEAR') out.needsBirthYear += 1
    else out.noConfig += 1
  }
  return out
}

/* ───────────────────────────── sell check (TAX-08) ───────────────────────────── */

export type SaleSlice<L extends TaxLot = TaxLot> = {
  lot: LotResult<L>
  /** units of this lot the sale would take */
  units: Decimal
  /** true when taking them breaks (or cannot be shown to respect) the lot's condition */
  breach: boolean
}

export type SaleCheck<L extends TaxLot = TaxLot> = {
  /** a switch into the same fund type keeps the tax status — nothing is breached */
  sameTypeSwitch: boolean
  slices: SaleSlice<L>[]
  breachUnits: Decimal
  /** units asked for beyond what the lots hold */
  uncoveredUnits: Decimal
  /** when every breached lot with a known date becomes sellable */
  eligibleFrom: ISODate | null
}

/**
 * Which units of a sale of `quantity` (taken first-in-first-out over `lots`, in the order
 * given) would breach the tax condition on `ctx.today` (= the trade date).
 * `switchToFundType`: set for a fund switch — the destination's fund type (null = not a
 * tax-saving fund). Switching inside the same fund type is allowed.
 */
export function checkSale<L extends TaxLot>(
  lots: L[],
  quantity: Num,
  ctx: LotContext,
  opts: { fundType: string; switchToFundType?: string | null } = { fundType: '' },
): SaleCheck<L> {
  const sameTypeSwitch = opts.switchToFundType !== undefined && opts.switchToFundType !== null && opts.switchToFundType === opts.fundType
  let left = nonNeg(D(quantity))
  let breachUnits = ZERO
  let eligibleFrom: ISODate | null = null
  const slices: SaleSlice<L>[] = []
  for (const lot of lots) {
    if (left.lte(0)) break
    const available = nonNeg(D(lot.units))
    if (available.lte(0)) continue
    const units = Decimal.min(available, left)
    left = left.minus(units)
    const evaluated = evaluateLot(lot, ctx)
    const breach = !sameTypeSwitch && evaluated.status !== 'SELLABLE'
    if (breach) {
      breachUnits = breachUnits.plus(units)
      if (evaluated.eligibleDate && (!eligibleFrom || evaluated.eligibleDate > eligibleFrom)) eligibleFrom = evaluated.eligibleDate
    }
    slices.push({ lot: evaluated, units, breach })
  }
  return { sameTypeSwitch, slices, breachUnits, uncoveredUnits: left, eligibleFrom }
}

/* ───────────────────────────── year-end checklist (TAX-07) ───────────────────────────── */

export type TaxSeason =
  /** Jan–Sep of the tax year */
  | 'EARLY'
  /** Oct–Dec of the tax year: last chance to buy */
  | 'YEAR_END'
  /** Jan–Mar of the following year: collect certificates, file the return */
  | 'FILING'
  | 'CLOSED'
  | 'FUTURE'

export function taxSeason(today: ISODate, taxYear: number): TaxSeason {
  const y = yearOf(today)
  const m = Number(today.slice(5, 7))
  if (y < taxYear) return 'FUTURE'
  if (y === taxYear) return m >= 10 ? 'YEAR_END' : 'EARLY'
  if (y === taxYear + 1 && m <= 3) return 'FILING'
  return 'CLOSED'
}

export type ChecklistStatus = 'DONE' | 'TODO' | 'URGENT' | 'MISSED' | 'INFO'

export type ChecklistItem =
  | {
      kind: 'MISSING'
      key: string
      status: ChecklistStatus
      fundType: string
      label: string
      /** yearly goal: the plan target when one is set, otherwise the full allowance */
      goal: Decimal
      goalSource: 'PLAN' | 'FULL_ROOM'
      bought: Decimal
      /** still to buy to reach the goal (never more than the legal room) */
      missing: Decimal
    }
  | { kind: 'CUTOFF'; key: 'CUTOFF'; status: ChecklistStatus; date: ISODate | null; daysLeft: number | null }
  | { kind: 'CERTIFICATE'; key: 'CERTIFICATE'; status: ChecklistStatus }

export type ChecklistInput = {
  taxYear: number
  today: ISODate
  rooms: { fundType: string; label: string; bought: Num; room: Num }[]
  /** plan targets per fund type (yearly totals) */
  targets: Record<string, Num>
  cutoffDate?: ISODate | null
  certificatesCollected?: boolean
  /** cut-off closer than this many days is urgent */
  urgentDays?: number
}

export function buildChecklist(input: ChecklistInput): { season: TaxSeason; items: ChecklistItem[]; totalMissing: Decimal } {
  const season = taxSeason(input.today, input.taxYear)
  const urgentDays = input.urgentDays ?? 14
  const canStillBuy = season === 'EARLY' || season === 'YEAR_END' || season === 'FUTURE'
  const daysLeft = input.cutoffDate ? diffDays(input.today, input.cutoffDate) : null
  const cutoffPassed = daysLeft !== null && daysLeft < 0
  const items: ChecklistItem[] = []
  let totalMissing = ZERO
  let totalBought = ZERO

  for (const r of input.rooms) {
    const bought = nonNeg(D(r.bought))
    const room = nonNeg(D(r.room))
    const target = nonNeg(D(input.targets[r.fundType]))
    const hasPlan = target.gt(0)
    const goal = hasPlan ? Decimal.min(target, bought.plus(room)) : bought.plus(room)
    const missing = nonNeg(goal.minus(bought))
    totalBought = totalBought.plus(bought)
    totalMissing = totalMissing.plus(missing)
    let status: ChecklistStatus
    if (missing.isZero()) status = 'DONE'
    else if (!canStillBuy || cutoffPassed) status = 'MISSED'
    else if (season === 'YEAR_END' && daysLeft !== null && daysLeft <= urgentDays) status = 'URGENT'
    else status = 'TODO'
    items.push({
      kind: 'MISSING',
      key: `MISSING:${r.fundType}`,
      status,
      fundType: r.fundType,
      label: r.label,
      goal,
      goalSource: hasPlan ? 'PLAN' : 'FULL_ROOM',
      bought,
      missing,
    })
  }

  let cutoffStatus: ChecklistStatus
  if (totalMissing.isZero()) cutoffStatus = 'DONE'
  else if (!input.cutoffDate) cutoffStatus = canStillBuy ? 'TODO' : 'INFO'
  else if (cutoffPassed) cutoffStatus = 'MISSED'
  else if (daysLeft! <= urgentDays) cutoffStatus = 'URGENT'
  else cutoffStatus = 'INFO'
  items.push({ kind: 'CUTOFF', key: 'CUTOFF', status: cutoffStatus, date: input.cutoffDate ?? null, daysLeft })

  let certStatus: ChecklistStatus
  if (input.certificatesCollected) certStatus = 'DONE'
  else if (totalBought.isZero()) certStatus = 'INFO'
  else if (season === 'FILING' || season === 'CLOSED') certStatus = 'URGENT'
  else certStatus = 'TODO'
  items.push({ kind: 'CERTIFICATE', key: 'CERTIFICATE', status: certStatus })

  return { season, items, totalMissing }
}

/* ───────────────────────────── switch signal (TAX-06, rule-based) ───────────────────────────── */

export type MonthlyReturn = { month: string; ret: number }

export type FundSeries = {
  id: string
  /** month-end returns in %, oldest first */
  monthly: MonthlyReturn[]
}

export type SwitchReason =
  | { code: 'DRAWDOWN'; drawdownPct: number; thresholdPct: number }
  | { code: 'UNDERPERFORM'; months: number; peerId: string; fundReturnPct: number; peerReturnPct: number; gapPct: number }

export type SwitchSignal = {
  triggered: boolean
  reasons: SwitchReason[]
  /**
   * Comparable peers that did better over the window, best first — data for the user and for
   * Claude. The rule does not pick a destination fund: whether to switch and into which fund
   * (fees, policy, risk — not only a short-term return) is proposed in Claude's tax review.
   */
  betterPeers: { peerId: string; returnPct: number; streak: boolean }[]
  /** cumulative return of the fund over the comparison window, % */
  fundReturnPct: number | null
  /** months compared */
  windowMonths: number
}

/** Compound a list of monthly % returns into one cumulative % return. */
export function compoundReturns(returns: number[]): number {
  let acc = D(1)
  for (const r of returns) acc = acc.times(D(r).div(HUNDRED).plus(1))
  return acc.minus(1).times(HUNDRED).toDecimalPlaces(4).toNumber()
}

/** The last `n` months present in both series, oldest first (empty when fewer than `n` align). */
function alignedTail(a: MonthlyReturn[], b: MonthlyReturn[], n: number): { month: string; a: number; b: number }[] {
  const other = new Map(b.map((m) => [m.month, m.ret]))
  const tail = a.slice(-n)
  if (tail.length < n) return []
  const out: { month: string; a: number; b: number }[] = []
  for (const m of tail) {
    const v = other.get(m.month)
    if (v === undefined) return []
    out.push({ month: m.month, a: m.ret, b: v })
  }
  return out
}

/**
 * TAX-06 rule-based trigger. A fund is worth reviewing when
 *  - the fund's drawdown is deeper than `drawdownPct` (a positive %, 0 = off), or
 *  - a comparable peer has beaten the fund in each of the last `underperformMonths`
 *    complete months (0 = off).
 * Peers ahead over that window are listed as data (`betterPeers`); no destination is chosen.
 */
export function evaluateSwitchSignal(input: {
  fund: FundSeries & { drawdownPct: number | null }
  peers: FundSeries[]
  thresholds: { drawdownPct: number; underperformMonths: number }
}): SwitchSignal {
  const n = Math.max(0, Math.floor(input.thresholds.underperformMonths))
  const window = n > 0 ? n : 3
  const reasons: SwitchReason[] = []

  type Cmp = { peerId: string; fundRet: number; peerRet: number; streak: boolean }
  const comparisons: Cmp[] = []
  for (const peer of input.peers) {
    if (peer.id === input.fund.id) continue
    const rows = alignedTail(input.fund.monthly, peer.monthly, window)
    if (rows.length === 0) continue
    comparisons.push({
      peerId: peer.id,
      fundRet: compoundReturns(rows.map((r) => r.a)),
      peerRet: compoundReturns(rows.map((r) => r.b)),
      streak: rows.every((r) => r.b > r.a),
    })
  }
  const ahead = comparisons.filter((c) => c.peerRet > c.fundRet).sort((x, y) => y.peerRet - x.peerRet)

  const dd = input.fund.drawdownPct
  if (input.thresholds.drawdownPct > 0 && dd !== null && dd <= -input.thresholds.drawdownPct) {
    reasons.push({ code: 'DRAWDOWN', drawdownPct: dd, thresholdPct: input.thresholds.drawdownPct })
  }

  const streaks = n > 0 ? ahead.filter((c) => c.streak) : []
  const best = streaks[0]
  if (best) {
    reasons.push({
      code: 'UNDERPERFORM',
      months: n,
      peerId: best.peerId,
      fundReturnPct: best.fundRet,
      peerReturnPct: best.peerRet,
      gapPct: D(best.peerRet).minus(best.fundRet).toDecimalPlaces(4).toNumber(),
    })
  }

  return {
    triggered: reasons.length > 0,
    reasons,
    betterPeers: ahead.map((c) => ({ peerId: c.peerId, returnPct: c.peerRet, streak: c.streak && n > 0 })),
    fundReturnPct: comparisons[0]?.fundRet ?? null,
    windowMonths: window,
  }
}
