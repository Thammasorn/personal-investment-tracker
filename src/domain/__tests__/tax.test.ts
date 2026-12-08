import { describe, expect, it } from 'vitest'
import {
  ageReachedDate,
  buildChecklist,
  checkSale,
  compoundReturns,
  computeTaxPosition,
  evaluateLot,
  evaluateLots,
  evaluateSwitchSignal,
  expenseDeduction,
  marginalRatePct,
  planSaving,
  planSchedule,
  progressiveTax,
  summarizeLots,
  taxSeason,
  type Bracket,
  type FundRule,
  type HoldingRule,
  type LotContext,
  type TaxInputs,
  type TaxLot,
  type TaxYearRules,
} from '../tax'

/** A config as the user could have stored it — the engine only ever sees these arguments. */
const BRACKETS: Bracket[] = [
  { upTo: 150_000, ratePct: 0 },
  { upTo: 300_000, ratePct: 5 },
  { upTo: 500_000, ratePct: 10 },
  { upTo: 750_000, ratePct: 15 },
  { upTo: 1_000_000, ratePct: 20 },
  { upTo: 2_000_000, ratePct: 25 },
  { upTo: 5_000_000, ratePct: 30 },
  { upTo: null, ratePct: 35 },
]
const CONFIG: TaxYearRules = {
  brackets: BRACKETS,
  expenseDeductionPct: 50,
  expenseDeductionCap: 100_000,
  personalAllowance: 60_000,
  groupCaps: { RETIREMENT: 500_000 },
}
const RMF: FundRule = {
  fundType: 'RMF',
  label: 'RMF',
  pctCap: 30,
  thbCap: 500_000,
  groupCapKey: 'RETIREMENT',
  holdingRule: { type: 'AGE_AND_YEARS', minAge: 55, years: 5 },
  enabled: true,
}
const ESG: FundRule = {
  fundType: 'THAIESG',
  label: 'Thai ESG',
  pctCap: 30,
  thbCap: 300_000,
  groupCapKey: null,
  holdingRule: { type: 'YEARS_FROM_PURCHASE', years: 5 },
  enabled: true,
}
const base = (over: Partial<TaxInputs> = {}): TaxInputs => ({
  income: 1_080_000,
  config: CONFIG,
  fundRules: [RMF, ESG],
  otherDeductions: [
    { key: 'SOCIAL_SECURITY', label: 'ประกันสังคม', amount: 9_000 },
    { key: 'PVD', label: 'PVD', amount: 54_000, groupCapKey: 'RETIREMENT' },
    { key: 'LIFE_INSURANCE', label: 'ประกันชีวิต', amount: 22_000 },
    { key: 'HEALTH_INSURANCE', label: 'ประกันสุขภาพ', amount: 12_500 },
  ],
  purchases: { RMF: 30_000 },
  ...over,
})
const n = (v: { toNumber(): number } | null) => (v === null ? null : v.toNumber())

describe('TAX-02 progressive tax from the configured brackets', () => {
  it('matches a hand-computed example: net income 920,000 → 99,000', () => {
    // 150k×0 + 150k×5% + 200k×10% + 250k×15% + 170k×20% = 0 + 7,500 + 20,000 + 37,500 + 34,000
    expect(progressiveTax(920_000, BRACKETS).toNumber()).toBe(99_000)
  })

  it('handles bracket edges, zero and negative income', () => {
    expect(progressiveTax(0, BRACKETS).toNumber()).toBe(0)
    expect(progressiveTax(-5, BRACKETS).toNumber()).toBe(0)
    expect(progressiveTax(150_000, BRACKETS).toNumber()).toBe(0)
    expect(progressiveTax(150_001, BRACKETS).toNumber()).toBe(0.05)
    expect(progressiveTax(300_000, BRACKETS).toNumber()).toBe(7_500)
    // top open-ended step: 1,265,000 up to 5M, then 35%
    expect(progressiveTax(6_000_000, BRACKETS).toNumber()).toBe(1_265_000 + 350_000)
  })

  it('does not depend on the order the steps are stored in', () => {
    const shuffled = [BRACKETS[7]!, BRACKETS[2]!, BRACKETS[0]!, BRACKETS[4]!, BRACKETS[1]!, BRACKETS[6]!, BRACKETS[3]!, BRACKETS[5]!]
    expect(progressiveTax(920_000, shuffled).toNumber()).toBe(99_000)
  })

  it('a scale without an open-ended step keeps taxing at the last rate', () => {
    const closed: Bracket[] = [
      { upTo: 100_000, ratePct: 0 },
      { upTo: 200_000, ratePct: 10 },
    ]
    expect(progressiveTax(250_000, closed).toNumber()).toBe(15_000)
    expect(marginalRatePct(250_000, closed)).toBe(10)
    expect(progressiveTax(100, []).toNumber()).toBe(0)
  })

  it('uses whatever scale it is given (no built-in rates)', () => {
    const flat: Bracket[] = [{ upTo: null, ratePct: 10 }]
    expect(progressiveTax(920_000, flat).toNumber()).toBe(92_000)
  })

  it('marginal rate is the rate on the last baht', () => {
    expect(marginalRatePct(0, BRACKETS)).toBe(0)
    expect(marginalRatePct(150_000, BRACKETS)).toBe(0)
    expect(marginalRatePct(150_001, BRACKETS)).toBe(5)
    expect(marginalRatePct(792_500, BRACKETS)).toBe(20)
    expect(marginalRatePct(9_000_000, BRACKETS)).toBe(35)
  })

  it('expense deduction is a percentage with a cap', () => {
    expect(expenseDeduction(120_000, 50, 100_000).toNumber()).toBe(60_000)
    expect(expenseDeduction(1_080_000, 50, 100_000).toNumber()).toBe(100_000)
    expect(expenseDeduction(-1, 50, 100_000).toNumber()).toBe(0)
  })
})

describe('TAX-02 room and savings per fund type', () => {
  it('net income, tax and saving so far — hand-computed', () => {
    const p = computeTaxPosition(base())
    expect(p.expense.toNumber()).toBe(100_000)
    expect(p.personalAllowance.toNumber()).toBe(60_000)
    expect(p.otherDeductions.toNumber()).toBe(97_500)
    expect(p.fundDeductions.toNumber()).toBe(30_000)
    expect(p.totalDeductions.toNumber()).toBe(287_500)
    expect(p.netIncome.toNumber()).toBe(792_500)
    // 65,000 up to 750k + 42,500 × 20%
    expect(p.tax.toNumber()).toBe(73_500)
    // without the 30,000 RMF: 822,500 → 65,000 + 72,500 × 20%
    expect(p.taxWithoutFunds.toNumber()).toBe(79_500)
    expect(p.savedSoFar.toNumber()).toBe(6_000)
    expect(p.marginalRatePct).toBe(20)
    expect(p.effectiveRatePct.toDecimalPlaces(4).toNumber()).toBe(6.8056)
  })

  it('"ซื้อได้อีก X ประหยัดได้ Y": room = min(% cap, baht cap) − bought, Y = tax now − tax after', () => {
    const p = computeTaxPosition(base())
    const rmf = p.rooms.find((r) => r.fundType === 'RMF')!
    expect(n(rmf.pctCapAmount)).toBe(324_000) // 30% of 1,080,000
    expect(n(rmf.ownCap)).toBe(324_000)
    expect(rmf.room.toNumber()).toBe(294_000)
    expect(rmf.limitedBy).toBe('PCT')
    // net 498,500 → 7,500 + 198,500 × 10% = 27,350
    expect(rmf.saving.toNumber()).toBe(46_150)
    expect(rmf.usedPct.toDecimalPlaces(2).toNumber()).toBe(9.26)
    expect(n(rmf.groupCap)).toBe(500_000)
    expect(rmf.groupUsed.toNumber()).toBe(84_000) // PVD 54,000 + RMF 30,000

    const esg = p.rooms.find((r) => r.fundType === 'THAIESG')!
    expect(n(esg.ownCap)).toBe(300_000) // baht cap is below 30% of income
    expect(esg.room.toNumber()).toBe(300_000)
    expect(esg.limitedBy).toBe('THB')
    // net 492,500 → 7,500 + 192,500 × 10% = 26,750
    expect(esg.saving.toNumber()).toBe(46_750)
    expect(esg.groupCap).toBeNull()

    expect(p.totalRoom.toNumber()).toBe(594_000)
    // net 198,500 → 48,500 × 5% = 2,425
    expect(p.totalSaving.toNumber()).toBe(71_075)
  })

  it('the group cap is shared with PVD / pension insurance and with other fund types', () => {
    const pension: FundRule = { ...RMF, fundType: 'PENSION_FUND', label: 'Pension fund', pctCap: null, thbCap: 100_000 }
    const p = computeTaxPosition(
      base({
        income: 3_000_000,
        fundRules: [RMF, pension, ESG],
        otherDeductions: [
          { key: 'PVD', label: 'PVD', amount: 300_000, groupCapKey: 'RETIREMENT' },
          { key: 'PENSION_INSURANCE', label: 'ประกันบำนาญ', amount: 150_000, groupCapKey: 'RETIREMENT' },
        ],
        purchases: {},
      }),
    )
    const rmf = p.rooms.find((r) => r.fundType === 'RMF')!
    expect(n(rmf.ownCap)).toBe(500_000) // min(900,000, 500,000)
    expect(rmf.room.toNumber()).toBe(50_000) // 500,000 − 450,000 already used in the group
    expect(rmf.limitedBy).toBe('GROUP')
    const other = p.rooms.find((r) => r.fundType === 'PENSION_FUND')!
    expect(other.room.toNumber()).toBe(50_000)
    expect(other.limitedBy).toBe('GROUP')
    // the 50,000 is shared: total room counts it once (+ 300,000 Thai ESG)
    expect(p.totalRoom.toNumber()).toBe(350_000)
    const g = p.groups.find((x) => x.key === 'RETIREMENT')!
    expect(g.usedByDeductions.toNumber()).toBe(450_000)
    expect(n(g.remaining)).toBe(50_000)
  })

  it('fund types in the same group eat into each other in rule order', () => {
    const pension: FundRule = { ...RMF, fundType: 'PENSION_FUND', label: 'Pension fund', pctCap: null, thbCap: null }
    const p = computeTaxPosition(
      base({
        income: 3_000_000,
        fundRules: [RMF, pension],
        otherDeductions: [],
        purchases: { RMF: 400_000, PENSION_FUND: 200_000 },
      }),
    )
    expect(p.rooms[0]!.deductible.toNumber()).toBe(400_000)
    expect(p.rooms[1]!.deductible.toNumber()).toBe(100_000) // only 100,000 left in the group
    expect(p.rooms[1]!.excess.toNumber()).toBe(100_000)
    expect(p.rooms[0]!.room.toNumber()).toBe(0)
    expect(p.rooms[1]!.room.toNumber()).toBe(0)
    expect(p.fundDeductions.toNumber()).toBe(500_000)
    expect(p.totalRoom.toNumber()).toBe(0)
  })

  it('other deductions above their group cap stop counting', () => {
    const p = computeTaxPosition(
      base({
        income: 3_000_000,
        otherDeductions: [{ key: 'PVD', label: 'PVD', amount: 600_000, groupCapKey: 'RETIREMENT' }],
        purchases: { RMF: 50_000 },
      }),
    )
    expect(p.otherDeductions.toNumber()).toBe(500_000)
    expect(p.otherDeductionsOverCap.toNumber()).toBe(100_000)
    const rmf = p.rooms.find((r) => r.fundType === 'RMF')!
    expect(rmf.deductible.toNumber()).toBe(0)
    expect(rmf.excess.toNumber()).toBe(50_000)
    expect(rmf.room.toNumber()).toBe(0)
  })

  it('purchases above the cap bring no extra saving', () => {
    const p = computeTaxPosition(base({ purchases: { THAIESG: 350_000 } }))
    const esg = p.rooms.find((r) => r.fundType === 'THAIESG')!
    expect(esg.deductible.toNumber()).toBe(300_000)
    expect(esg.excess.toNumber()).toBe(50_000)
    expect(esg.room.toNumber()).toBe(0)
    expect(esg.saving.toNumber()).toBe(0)
    expect(esg.usedPct.toNumber()).toBe(100)
  })

  it('a group key without a configured cap is unlimited; a rule without any cap is limited by income', () => {
    const free: FundRule = { ...ESG, fundType: 'FREE', label: 'Free', pctCap: null, thbCap: null, groupCapKey: 'UNKNOWN_GROUP' }
    const p = computeTaxPosition(
      base({
        fundRules: [free],
        otherDeductions: [{ key: 'X', label: 'X', amount: 10_000, groupCapKey: 'UNKNOWN_GROUP' }],
        purchases: {},
      }),
    )
    expect(p.otherDeductions.toNumber()).toBe(10_000)
    const r = p.rooms[0]!
    expect(r.ownCap).toBeNull()
    expect(r.limitedBy).toBe('INCOME')
    expect(r.room.toNumber()).toBe(p.netIncome.toNumber())
    expect(r.saving.toNumber()).toBe(p.tax.toNumber())
  })

  it('a rule with only a percentage cap, and a disabled rule', () => {
    const pctOnly: FundRule = { ...ESG, thbCap: null }
    const p = computeTaxPosition(base({ fundRules: [pctOnly, { ...RMF, enabled: false }], purchases: { RMF: 30_000, SSF: 10_000 } }))
    expect(p.rooms).toHaveLength(1)
    expect(p.rooms[0]!.room.toNumber()).toBe(324_000)
    expect(p.rooms[0]!.limitedBy).toBe('PCT')
    // RMF is disabled this year → the purchase is not deducted and is reported back
    expect(p.fundDeductions.toNumber()).toBe(0)
    expect(p.unrecognisedPurchases.map((u) => u.fundType).sort()).toEqual(['RMF', 'SSF'])
  })

  it('room reacts to the config it is given (TAX-02 acceptance, engine level)', () => {
    const before = computeTaxPosition(base()).rooms.find((r) => r.fundType === 'THAIESG')!
    const changed = computeTaxPosition(base({ fundRules: [RMF, { ...ESG, thbCap: 100_000 }] })).rooms.find((r) => r.fundType === 'THAIESG')!
    expect(before.room.toNumber()).toBe(300_000)
    expect(changed.room.toNumber()).toBe(100_000)
  })

  it('zero income: nothing to deduct, nothing to save', () => {
    const p = computeTaxPosition(base({ income: 0, otherDeductions: [], purchases: {} }))
    expect(p.tax.toNumber()).toBe(0)
    expect(p.totalRoom.toNumber()).toBe(0)
    expect(p.effectiveRatePct.toNumber()).toBe(0)
    expect(p.rooms.every((r) => r.room.isZero() && r.usedPct.isZero())).toBe(true)
  })

  it('TAX-03: saving of a plan counts what is already bought', () => {
    const { extra, saving } = planSaving(base(), { RMF: 150_000, THAIESG: 120_000, UNUSED: 0 })
    expect(extra.toNumber()).toBe(240_000) // 120,000 more RMF + 120,000 Thai ESG
    // net 792,500 → 552,500: tax 27,500 + 52,500 × 15% = 35,375 → saving 38,125
    expect(saving.toNumber()).toBe(38_125)
    expect(planSaving(base(), { RMF: 10_000 }).saving.toNumber()).toBe(0)
  })
})

describe('TAX-03 plan schedule', () => {
  const at = (method: 'DCA' | 'LUMP_SUM' | 'MIXED', over: Partial<Parameters<typeof planSchedule>[0]> = {}) =>
    planSchedule({ method, remaining: 240_000, today: '2026-07-10', endDate: '2026-12-26', ...over })

  it('DCA spreads the remaining amount over the months left (this month included)', () => {
    const s = at('DCA')
    expect(s.monthsLeft).toBe(6) // Jul … Dec
    expect(s.monthly.toNumber()).toBe(40_000)
    expect(s.lumpSum.toNumber()).toBe(0)
  })

  it('LUMP_SUM keeps everything for one purchase', () => {
    const s = at('LUMP_SUM')
    expect(s.monthly.toNumber()).toBe(0)
    expect(s.lumpSum.toNumber()).toBe(240_000)
  })

  it('MIXED splits by the DCA share (default half)', () => {
    expect(at('MIXED').monthly.toNumber()).toBe(20_000)
    expect(at('MIXED').lumpSum.toNumber()).toBe(120_000)
    const s = at('MIXED', { dcaSharePct: 75 })
    expect(s.monthly.toNumber()).toBe(30_000)
    expect(s.lumpSum.toNumber()).toBe(60_000)
    expect(at('MIXED', { dcaSharePct: 250 }).lumpSum.toNumber()).toBe(0)
  })

  it('after the cut-off nothing can be scheduled; next-year end dates count across the year', () => {
    const late = at('DCA', { today: '2026-12-27' })
    expect(late.monthsLeft).toBe(0)
    expect(late.monthly.toNumber()).toBe(0)
    expect(late.lumpSum.toNumber()).toBe(240_000)
    expect(at('DCA', { today: '2025-11-15' }).monthsLeft).toBe(14)
    expect(at('DCA', { remaining: -5 }).monthly.toNumber()).toBe(0)
  })
})

describe('TAX-04 lots', () => {
  const rules: Record<string, HoldingRule> = { RMF: RMF.holdingRule, THAIESG: ESG.holdingRule, PLAIN: { type: 'NONE' } }
  const ctx = (over: Partial<LotContext> = {}): LotContext => ({
    today: '2026-12-05',
    birthYear: 1995,
    ruleFor: (year, fundType) => (year >= 2024 ? rules[fundType] : undefined),
    ...over,
  })
  const lot = (over: Partial<TaxLot> = {}): TaxLot => ({ id: 'l1', instrumentId: 'i1', fundType: 'THAIESG', originDate: '2024-12-18', units: 1000, ...over })

  it('YEARS_FROM_PURCHASE: counted date to date from the purchase', () => {
    const r = evaluateLot(lot(), ctx())
    expect(r.taxYear).toBe(2024)
    expect(r.eligibleDate).toBe('2029-12-18')
    expect(r.status).toBe('LOCKED')
    expect(r.blockedBy).toBe('HOLDING_PERIOD')
    expect(r.daysLeft).toBe(1109)
    expect(evaluateLot(lot(), ctx({ today: '2029-12-17' })).status).toBe('LOCKED')
    const free = evaluateLot(lot(), ctx({ today: '2029-12-18' }))
    expect(free.status).toBe('SELLABLE')
    expect(free.daysLeft).toBe(0)
    expect(free.blockedBy).toBeNull()
    // 29 Feb + 5 years clamps to 28 Feb
    expect(evaluateLot(lot({ originDate: '2024-02-29' }), ctx()).eligibleDate).toBe('2029-02-28')
  })

  it('AGE_AND_YEARS: needs the minimum age AND the years from the first purchase', () => {
    const rmf = lot({ fundType: 'RMF', originDate: '2025-12-17' })
    const young = evaluateLot(rmf, ctx({ firstPurchase: { RMF: '2024-12-18' } }))
    expect(young.holdingDate).toBe('2029-12-18') // 5 years from the FIRST purchase
    expect(young.ageDate).toBe('2050-12-31') // born 1995 → 55 by the end of 2050
    expect(young.eligibleDate).toBe('2050-12-31')
    expect(young.status).toBe('LOCKED')
    expect(young.blockedBy).toBe('AGE')

    const older = evaluateLot(rmf, ctx({ birthYear: 1968, firstPurchase: { RMF: '2024-12-18' } }))
    expect(older.ageDate).toBe('2023-12-31')
    expect(older.eligibleDate).toBe('2029-12-18')
    expect(older.blockedBy).toBe('HOLDING_PERIOD')

    const done = evaluateLot(rmf, ctx({ birthYear: 1968, today: '2030-01-01', firstPurchase: { RMF: '2024-12-18' } }))
    expect(done.status).toBe('SELLABLE')

    // no first-purchase info → the lot's own date
    expect(evaluateLot(rmf, ctx({ birthYear: 1968 })).holdingDate).toBe('2030-12-17')
    // a first purchase recorded after this lot does not move the date later
    expect(evaluateLot(rmf, ctx({ birthYear: 1968, firstPurchase: { RMF: '2026-01-01' } })).holdingDate).toBe('2030-12-17')
    expect(ageReachedDate(1995, 55)).toBe('2050-12-31')
  })

  it('AGE_AND_YEARS without a birth year → "ต้องระบุปีเกิด"', () => {
    const r = evaluateLot(lot({ fundType: 'RMF' }), ctx({ birthYear: null }))
    expect(r.status).toBe('NEEDS_BIRTH_YEAR')
    expect(r.eligibleDate).toBeNull()
    expect(r.holdingDate).toBe('2029-12-18')
    expect(r.daysLeft).toBeNull()
  })

  it('BR-07: a purchase year without config is not calculated; NONE is always sellable', () => {
    const old = evaluateLot(lot({ originDate: '2022-11-01' }), ctx())
    expect(old.status).toBe('NO_CONFIG')
    expect(old.rule).toBeNull()
    expect(old.eligibleDate).toBeNull()
    const plain = evaluateLot(lot({ fundType: 'PLAIN' }), ctx())
    expect(plain.status).toBe('SELLABLE')
    expect(plain.eligibleDate).toBe('2024-12-18')
  })

  it('uses the rule of the purchase tax year, not of today', () => {
    const byYear = (year: number): HoldingRule => (year === 2023 ? { type: 'YEARS_FROM_PURCHASE', years: 8 } : { type: 'YEARS_FROM_PURCHASE', years: 5 })
    const c = ctx({ ruleFor: byYear })
    expect(evaluateLot(lot({ originDate: '2023-12-20' }), c).eligibleDate).toBe('2031-12-20')
    expect(evaluateLot(lot({ originDate: '2024-12-20' }), c).eligibleDate).toBe('2029-12-20')
  })

  it('summary counts each status and finds the next unlock', () => {
    const results = evaluateLots(
      [
        lot({ id: 'a', originDate: '2020-01-10' }),
        lot({ id: 'b', originDate: '2025-12-17' }),
        lot({ id: 'c', originDate: '2024-12-18' }),
        lot({ id: 'd', fundType: 'RMF' }),
        lot({ id: 'e', originDate: '2020-01-10', fundType: 'RMF' }),
      ],
      ctx({ birthYear: null, ruleFor: (y, f) => (y === 2020 && f === 'RMF' ? undefined : rules[f]) }),
    )
    expect(summarizeLots(results)).toEqual({ total: 5, locked: 2, sellable: 1, needsBirthYear: 1, noConfig: 1, nextUnlockDate: '2029-12-18' })
  })
})

describe('TAX-08 sell check', () => {
  const ruleFor = (): HoldingRule => ({ type: 'YEARS_FROM_PURCHASE', years: 5 })
  const ctx: LotContext = { today: '2026-12-05', birthYear: 1995, ruleFor }
  const lots: TaxLot[] = [
    { id: 'old', instrumentId: 'i1', fundType: 'THAIESG', originDate: '2019-12-01', units: 1000 },
    { id: 'empty', instrumentId: 'i1', fundType: 'THAIESG', originDate: '2020-12-01', units: 0 },
    { id: 'new', instrumentId: 'i1', fundType: 'THAIESG', originDate: '2025-12-17', units: 500 },
  ]

  it('FIFO: only the units that reach a locked lot breach', () => {
    const r = checkSale(lots, 1200, ctx, { fundType: 'THAIESG' })
    expect(r.slices.map((s) => [s.lot.id, s.units.toNumber(), s.breach])).toEqual([
      ['old', 1000, false],
      ['new', 200, true],
    ])
    expect(r.breachUnits.toNumber()).toBe(200)
    expect(r.eligibleFrom).toBe('2030-12-17')
    expect(r.uncoveredUnits.toNumber()).toBe(0)
  })

  it('a sale that stays inside sellable lots is fine', () => {
    const r = checkSale(lots, 1000, ctx, { fundType: 'THAIESG' })
    expect(r.breachUnits.toNumber()).toBe(0)
    expect(r.eligibleFrom).toBeNull()
  })

  it('a switch into the same fund type is allowed, into another type is a breach', () => {
    const same = checkSale(lots, 1500, ctx, { fundType: 'THAIESG', switchToFundType: 'THAIESG' })
    expect(same.sameTypeSwitch).toBe(true)
    expect(same.breachUnits.toNumber()).toBe(0)
    const other = checkSale(lots, 1500, ctx, { fundType: 'THAIESG', switchToFundType: 'RMF' })
    expect(other.sameTypeSwitch).toBe(false)
    expect(other.breachUnits.toNumber()).toBe(500)
    const plainFund = checkSale(lots, 1500, ctx, { fundType: 'THAIESG', switchToFundType: null })
    expect(plainFund.breachUnits.toNumber()).toBe(500)
  })

  it('is judged on the trade date and reports units beyond the holding', () => {
    const later = checkSale(lots, 2000, { ...ctx, today: '2030-12-17' }, { fundType: 'THAIESG' })
    expect(later.breachUnits.toNumber()).toBe(0)
    expect(later.uncoveredUnits.toNumber()).toBe(500)
  })

  it('lots whose condition cannot be verified count as a breach', () => {
    const rmfLots: TaxLot[] = [{ id: 'r', instrumentId: 'i2', fundType: 'RMF', originDate: '2024-12-18', units: 100 }]
    const noAge = checkSale(rmfLots, 50, { today: '2026-12-05', birthYear: null, ruleFor: () => RMF.holdingRule }, { fundType: 'RMF' })
    expect(noAge.breachUnits.toNumber()).toBe(50)
    expect(noAge.slices[0]!.lot.status).toBe('NEEDS_BIRTH_YEAR')
    expect(noAge.eligibleFrom).toBeNull()
    const noConfig = checkSale(rmfLots, 50, { today: '2026-12-05', birthYear: 1995, ruleFor: () => undefined })
    expect(noConfig.slices[0]!.lot.status).toBe('NO_CONFIG')
    expect(noConfig.breachUnits.toNumber()).toBe(50)
  })
})

describe('TAX-07 year-end checklist', () => {
  const rooms = [
    { fundType: 'RMF', label: 'RMF', bought: 30_000, room: 294_000 },
    { fundType: 'THAIESG', label: 'Thai ESG', bought: 0, room: 300_000 },
  ]

  it('season follows the calendar of the tax year', () => {
    expect(taxSeason('2026-09-30', 2026)).toBe('EARLY')
    expect(taxSeason('2026-10-01', 2026)).toBe('YEAR_END')
    expect(taxSeason('2026-12-31', 2026)).toBe('YEAR_END')
    expect(taxSeason('2027-03-31', 2026)).toBe('FILING')
    expect(taxSeason('2027-04-01', 2026)).toBe('CLOSED')
    expect(taxSeason('2025-12-31', 2026)).toBe('FUTURE')
  })

  it('missing amount is measured against the plan, or the full allowance without one', () => {
    const { items, totalMissing, season } = buildChecklist({
      taxYear: 2026,
      today: '2026-11-01',
      rooms,
      targets: { RMF: 150_000 },
      cutoffDate: '2026-12-26',
    })
    expect(season).toBe('YEAR_END')
    const rmf = items.find((i) => i.key === 'MISSING:RMF')
    expect(rmf).toMatchObject({ kind: 'MISSING', goalSource: 'PLAN', status: 'TODO' })
    if (rmf?.kind === 'MISSING') {
      expect(rmf.goal.toNumber()).toBe(150_000)
      expect(rmf.missing.toNumber()).toBe(120_000)
    }
    const esg = items.find((i) => i.key === 'MISSING:THAIESG')
    expect(esg).toMatchObject({ goalSource: 'FULL_ROOM' })
    if (esg?.kind === 'MISSING') expect(esg.missing.toNumber()).toBe(300_000)
    expect(totalMissing.toNumber()).toBe(420_000)
    expect(items.find((i) => i.kind === 'CUTOFF')).toMatchObject({ status: 'INFO', daysLeft: 55 })
    expect(items.find((i) => i.kind === 'CERTIFICATE')).toMatchObject({ status: 'TODO' })
  })

  it('a plan above the legal room is capped at what can really be bought', () => {
    const { items } = buildChecklist({ taxYear: 2026, today: '2026-11-01', rooms, targets: { RMF: 900_000 } })
    const rmf = items.find((i) => i.key === 'MISSING:RMF')
    if (rmf?.kind === 'MISSING') expect(rmf.missing.toNumber()).toBe(294_000)
    expect(items.find((i) => i.kind === 'CUTOFF')).toMatchObject({ status: 'TODO', date: null, daysLeft: null })
  })

  it('cut-off within 14 days is urgent; after it the gap is missed', () => {
    const near = buildChecklist({ taxYear: 2026, today: '2026-12-15', rooms, targets: {}, cutoffDate: '2026-12-26' })
    expect(near.items.find((i) => i.kind === 'CUTOFF')).toMatchObject({ status: 'URGENT', daysLeft: 11 })
    expect(near.items.find((i) => i.key === 'MISSING:RMF')).toMatchObject({ status: 'URGENT' })
    const late = buildChecklist({ taxYear: 2026, today: '2026-12-28', rooms, targets: {}, cutoffDate: '2026-12-26' })
    expect(late.items.find((i) => i.kind === 'CUTOFF')).toMatchObject({ status: 'MISSED' })
    expect(late.items.find((i) => i.key === 'MISSING:RMF')).toMatchObject({ status: 'MISSED' })
  })

  it('everything bought → done; certificates turn urgent in the filing season', () => {
    const full = [{ fundType: 'RMF', label: 'RMF', bought: 150_000, room: 100_000 }]
    const done = buildChecklist({ taxYear: 2026, today: '2026-12-20', rooms: full, targets: { RMF: 150_000 }, cutoffDate: '2026-12-26' })
    expect(done.totalMissing.toNumber()).toBe(0)
    expect(done.items.map((i) => i.status)).toEqual(['DONE', 'DONE', 'TODO'])
    const filing = buildChecklist({ taxYear: 2026, today: '2027-02-01', rooms: full, targets: { RMF: 200_000 } })
    expect(filing.season).toBe('FILING')
    expect(filing.items.map((i) => i.status)).toEqual(['MISSED', 'INFO', 'URGENT'])
    const collected = buildChecklist({ taxYear: 2026, today: '2027-02-01', rooms: full, targets: {}, certificatesCollected: true })
    expect(collected.items.find((i) => i.kind === 'CERTIFICATE')).toMatchObject({ status: 'DONE' })
    const nothing = buildChecklist({ taxYear: 2026, today: '2026-05-01', rooms: [{ fundType: 'RMF', label: 'RMF', bought: 0, room: 100 }], targets: {} })
    expect(nothing.items.find((i) => i.kind === 'CERTIFICATE')).toMatchObject({ status: 'INFO' })
  })
})

describe('TAX-06 rule-based switch signal', () => {
  const months = (rets: number[], start = 6) => rets.map((ret, i) => ({ month: `2026-${String(start + i).padStart(2, '0')}`, ret }))
  const thresholds = { drawdownPct: 10, underperformMonths: 3 }

  it('compounds monthly returns', () => {
    expect(compoundReturns([10, 10])).toBe(21)
    expect(compoundReturns([])).toBe(0)
    expect(compoundReturns([-50, 100])).toBe(0)
  })

  it('triggers when a comparable peer wins N months in a row and lists the better peers as data, best first', () => {
    const s = evaluateSwitchSignal({
      fund: { id: 'A', monthly: months([1, -2, -3, -1]), drawdownPct: -4 },
      peers: [
        { id: 'B', monthly: months([0, 1, 1, 2]) },
        { id: 'C', monthly: months([0, 2, 2, 3]) },
        { id: 'A', monthly: months([9, 9, 9, 9]) }, // itself is ignored
      ],
      thresholds,
    })
    expect(s.triggered).toBe(true)
    expect(s).not.toHaveProperty('targetPeerId')
    expect(s.betterPeers).toEqual([
      { peerId: 'C', returnPct: compoundReturns([2, 2, 3]), streak: true },
      { peerId: 'B', returnPct: compoundReturns([1, 1, 2]), streak: true },
    ])
    expect(s.reasons).toHaveLength(1)
    expect(s.reasons[0]).toMatchObject({ code: 'UNDERPERFORM', months: 3, peerId: 'C' })
    expect(s.fundReturnPct).toBe(compoundReturns([-2, -3, -1]))
    expect(s.windowMonths).toBe(3)
  })

  it('one winning month for the fund breaks the streak', () => {
    const s = evaluateSwitchSignal({
      fund: { id: 'A', monthly: months([-2, 5, -3]), drawdownPct: -2 },
      peers: [{ id: 'B', monthly: months([1, 1, 1]) }],
      thresholds,
    })
    expect(s.triggered).toBe(false)
    expect(s.reasons).toEqual([])
    // B is still ahead over the window — listed as data, without a streak
    expect(s.betterPeers).toEqual([{ peerId: 'B', returnPct: compoundReturns([1, 1, 1]), streak: false }])
  })

  it('triggers on drawdown beyond the threshold, with or without a better peer', () => {
    const alone = evaluateSwitchSignal({ fund: { id: 'A', monthly: [], drawdownPct: -12.5 }, peers: [], thresholds })
    expect(alone.triggered).toBe(true)
    expect(alone.reasons).toEqual([{ code: 'DRAWDOWN', drawdownPct: -12.5, thresholdPct: 10 }])
    expect(alone.betterPeers).toEqual([])
    expect(alone.fundReturnPct).toBeNull()

    const both = evaluateSwitchSignal({
      fund: { id: 'A', monthly: months([-4, -4, -4]), drawdownPct: -15 },
      peers: [{ id: 'B', monthly: months([1, 1, 1]) }],
      thresholds,
    })
    expect(both.reasons.map((r) => r.code)).toEqual(['DRAWDOWN', 'UNDERPERFORM'])
    expect(both.betterPeers.map((b) => b.peerId)).toEqual(['B'])

    const worsePeer = evaluateSwitchSignal({
      fund: { id: 'A', monthly: months([-4, -4, -4]), drawdownPct: -15 },
      peers: [{ id: 'B', monthly: months([-6, -6, -6]) }],
      thresholds,
    })
    expect(worsePeer.triggered).toBe(true)
    expect(worsePeer.betterPeers).toEqual([])
    expect(worsePeer.fundReturnPct).toBe(compoundReturns([-4, -4, -4]))
  })

  it('does nothing without enough aligned history or when thresholds are off', () => {
    const short = evaluateSwitchSignal({
      fund: { id: 'A', monthly: months([-3, -3]), drawdownPct: -9.99 },
      peers: [{ id: 'B', monthly: months([2, 2]) }],
      thresholds,
    })
    expect(short.triggered).toBe(false)
    const misaligned = evaluateSwitchSignal({
      fund: { id: 'A', monthly: months([-3, -3, -3]), drawdownPct: null },
      peers: [{ id: 'B', monthly: months([2, 2, 2], 1) }],
      thresholds,
    })
    expect(misaligned.triggered).toBe(false)
    const off = evaluateSwitchSignal({
      fund: { id: 'A', monthly: months([-3, -3, -3]), drawdownPct: -40 },
      peers: [{ id: 'B', monthly: months([2, 2, 2]) }],
      thresholds: { drawdownPct: 0, underperformMonths: 0 },
    })
    expect(off.triggered).toBe(false)
    expect(off.betterPeers).toEqual([{ peerId: 'B', returnPct: compoundReturns([2, 2, 2]), streak: false }])
  })
})
