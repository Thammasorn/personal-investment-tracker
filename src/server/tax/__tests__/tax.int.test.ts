import { randomUUID } from 'node:crypto'
import { and, eq, like } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { actionItems, buckets, fundPeers, userSettings } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import { D } from '@/domain/money'
import { getBucketSummaries } from '@/server/buckets/state'
import { decideAction } from '@/server/core/inbox'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import type { PerfStats } from '@/server/market/stats'
import { syncBucketToTaxPlan } from '../bucket-link'
import { createTaxYear, getTaxConfig, setConfigVerified, updateYearConfig, upsertFundRule } from '../config'
import { loadTaxFacts } from '../facts'
import { checkSellWarning, summarizeTaxPlanner } from '../index'
import { buildFundMonitor } from '../monitor'
import { bucketInSync, buildTaxPlanner } from '../planner'
import { getTaxProfile, saveTaxChecklist, saveTaxPlan, saveTaxProfile } from '../profile'
import { evaluate } from '../rules'

/** The market module's statistics are replaced by a table the tests fill in. */
const market = vi.hoisted(() => ({ stats: new Map<string, unknown>(), peers: new Map<string, unknown[]>() }))
vi.mock('@/server/market/stats', () => ({
  getPerformanceStats: vi.fn(async (ids: string[]) => new Map(ids.flatMap((id) => (market.stats.has(id) ? [[id, market.stats.get(id)]] : [])))),
  findPeerCandidates: vi.fn(async (id: string) => market.peers.get(id) ?? []),
}))

const t = useTestDb()
const TODAY: ISODate = '2026-12-05'

const BRACKETS = [
  { upTo: 150_000, ratePct: 0 },
  { upTo: 300_000, ratePct: 5 },
  { upTo: 500_000, ratePct: 10 },
  { upTo: 750_000, ratePct: 15 },
  { upTo: 1_000_000, ratePct: 20 },
  { upTo: null, ratePct: 25 },
]

/** A tax year with explicit, known rules (the tests never rely on the product's seed values). */
async function setupYear(userId: string, year: number) {
  await createTaxYear(userId, year)
  await updateYearConfig(userId, year, {
    brackets: BRACKETS,
    expenseDeductionPct: 50,
    expenseDeductionCap: 100_000,
    personalAllowance: 60_000,
    groupCaps: { RETIREMENT: 500_000 },
  })
  await upsertFundRule(userId, year, {
    fundType: 'RMF',
    label: 'RMF',
    pctCap: 30,
    thbCap: 500_000,
    groupCapKey: 'RETIREMENT',
    holdingRule: { type: 'AGE_AND_YEARS', minAge: 55, years: 5 },
    enabled: true,
  })
  await upsertFundRule(userId, year, {
    fundType: 'THAIESG',
    label: 'Thai ESG',
    pctCap: 30,
    thbCap: 300_000,
    groupCapKey: null,
    holdingRule: { type: 'YEARS_FROM_PURCHASE', years: 5 },
    enabled: true,
  })
}

const fund = (fundType: string | null, over: Record<string, unknown> = {}) =>
  makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType, taxEligible: !!fundType, category: 'Equity Large Cap', ...over })

async function planner(userId: string, year: number, today: ISODate = TODAY) {
  const [valuation, facts] = await Promise.all([computeValuation(userId, { today }), loadTaxFacts(userId)])
  return buildTaxPlanner(userId, year, { valuation, facts, today })
}
const summary = async (userId: string, year: number, today: ISODate = TODAY) => summarizeTaxPlanner(await planner(userId, year, today))

async function runRules(userId: string, today: ISODate = TODAY) {
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  await evaluate({ userId, today, valuation, settings })
}
const actions = (userId: string, prefix = 'tax:') =>
  db
    .select()
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), like(actionItems.dedupeKey, `${prefix}%`)))

const stats = (instrumentId: string, monthly: number[], over: Partial<PerfStats> = {}): PerfStats => ({
  instrumentId,
  asOf: TODAY,
  last: 10,
  ret1m: monthly.at(-1) ?? null,
  ret3m: monthly.slice(-3).reduce((a, b) => a + b, 0),
  ret6m: null,
  ret1y: null,
  ret3y: null,
  retYtd: null,
  maxDrawdown1y: null,
  drawdownFromPeak1y: null,
  vol1y: null,
  monthly: monthly.map((ret, i) => ({ month: `2026-${String(12 - monthly.length + i).padStart(2, '0')}`, ret })),
  ...over,
})

beforeEach(() => {
  market.stats.clear()
  market.peers.clear()
})

describe('TAX-02 room per fund type', () => {
  it('TAX-02: computes room and saving from income, other deductions and this year’s purchases', async () => {
    const userId = await t.user()
    await setupYear(userId, 2026)
    await saveTaxProfile(userId, 2026, {
      estIncome: 1_080_000,
      otherDeductions: [
        { key: 'SOCIAL_SECURITY', label: 'ประกันสังคม', amount: 9_000 },
        { key: 'PVD', label: 'PVD', amount: 54_000, groupCapKey: 'RETIREMENT' },
        { key: 'LIFE_INSURANCE', label: 'ประกันชีวิต', amount: 22_000 },
        { key: 'HEALTH_INSURANCE', label: 'ประกันสุขภาพ', amount: 12_500 },
        { key: 'EMPTY', label: 'ว่าง', amount: 0 },
      ],
      birthYear: 1995,
    })
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    const rmf = await fund('RMF')
    const esgLastYear = await fund('THAIESG')
    const plain = await fund(null)
    await addTx(userId, pf.id, 'BUY', '2026-06-25', { instrumentId: rmf.id, quantity: 2000, price: 15 }) // 30,000 this year
    await addTx(userId, pf.id, 'BUY', '2025-12-17', { instrumentId: esgLastYear.id, quantity: 8000, price: 10 }) // last year: not counted
    await addTx(userId, pf.id, 'BUY', '2026-03-01', { instrumentId: plain.id, quantity: 100, price: 10 }) // not a tax fund
    await addTx(userId, pf.id, 'BUY', '2026-07-01', { instrumentId: rmf.id, quantity: 100, price: 15, status: 'PENDING_CONFIRM' }) // BR-08

    const s = await summary(userId, 2026)
    expect(s.hasConfig).toBe(true)
    expect(s.hasProfile).toBe(true)
    expect(s.verified).toBe(false)
    expect(s.boughtTotal).toBe(30_000)
    expect(s.estimatedTax).toBe(73_500) // same hand-computed case as the unit test
    expect(s.savedSoFar).toBe(6_000)
    expect(s.marginalRatePct).toBe(20)
    const r = Object.fromEntries(s.rooms.map((x) => [x.fundType, x]))
    expect(r.RMF).toMatchObject({ cap: 324_000, bought: 30_000, room: 294_000, saving: 46_150, limitedBy: 'PCT' })
    expect(r.THAIESG).toMatchObject({ cap: 300_000, bought: 0, room: 300_000, saving: 46_750, limitedBy: 'THB' })
    expect(s.totalRoom).toBe(594_000)
    expect(s.totalSaving).toBe(71_075)
    // the saved profile dropped the empty row
    expect((await getTaxProfile(userId, 2026)).otherDeductions).toHaveLength(4)
  })

  it('TAX-02 acceptance: editing the year’s TaxRuleConfig changes the room on the very next read', async () => {
    const userId = await t.user()
    await setupYear(userId, 2026)
    await saveTaxProfile(userId, 2026, { estIncome: 1_080_000, otherDeductions: [{ key: 'PVD', label: 'PVD', amount: 54_000, groupCapKey: 'RETIREMENT' }] })
    const room = async (type: string) => (await summary(userId, 2026)).rooms.find((r) => r.fundType === type)!.room

    expect(await room('THAIESG')).toBe(300_000)
    expect(await room('RMF')).toBe(324_000)

    // baht cap of one fund type
    await upsertFundRule(userId, 2026, { fundType: 'THAIESG', label: 'Thai ESG', pctCap: 30, thbCap: 100_000, groupCapKey: null, holdingRule: { type: 'YEARS_FROM_PURCHASE', years: 5 }, enabled: true })
    expect(await room('THAIESG')).toBe(100_000)

    // percentage cap
    await upsertFundRule(userId, 2026, { fundType: 'RMF', label: 'RMF', pctCap: 15, thbCap: 500_000, groupCapKey: 'RETIREMENT', holdingRule: { type: 'AGE_AND_YEARS', minAge: 55, years: 5 }, enabled: true })
    expect(await room('RMF')).toBe(162_000)

    // group cap: 100,000 − PVD 54,000
    const before = await summary(userId, 2026)
    await updateYearConfig(userId, 2026, { brackets: BRACKETS, expenseDeductionPct: 50, expenseDeductionCap: 100_000, personalAllowance: 60_000, groupCaps: { RETIREMENT: 100_000 } })
    expect(await room('RMF')).toBe(46_000)

    // brackets: a flat 10 % scale changes the estimated tax and the saving
    await updateYearConfig(userId, 2026, { brackets: [{ upTo: null, ratePct: 10 }], expenseDeductionPct: 50, expenseDeductionCap: 100_000, personalAllowance: 60_000, groupCaps: { RETIREMENT: 100_000 } })
    const after = await summary(userId, 2026)
    expect(after.estimatedTax).toBe((1_080_000 - 100_000 - 60_000 - 54_000) * 0.1)
    expect(after.estimatedTax).not.toBe(before.estimatedTax)
    expect(after.rooms.find((r) => r.fundType === 'RMF')!.saving).toBe(4_600)

    // a new fund type appears as soon as it is added; a disabled one disappears
    await upsertFundRule(userId, 2026, { fundType: 'ssf x', label: 'SSF พิเศษ', pctCap: null, thbCap: 200_000, groupCapKey: null, holdingRule: { type: 'YEARS_FROM_PURCHASE', years: 10 }, enabled: true })
    await upsertFundRule(userId, 2026, { fundType: 'THAIESG', label: 'Thai ESG', pctCap: 30, thbCap: 100_000, groupCapKey: null, holdingRule: { type: 'NONE' }, enabled: false })
    expect((await summary(userId, 2026)).rooms.map((r) => r.fundType)).toEqual(['RMF', 'SSF_X'])

    // D-11 verified toggle
    await setConfigVerified(userId, 2026, true)
    expect((await summary(userId, 2026)).verified).toBe(true)
  })

  it('BR-07: a year without config shows no calculation; creating it copies the previous year (unverified)', async () => {
    const userId = await t.user()
    await setupYear(userId, 2026)
    await setConfigVerified(userId, 2026, true)
    await saveTaxProfile(userId, 2027, { estIncome: 1_080_000, otherDeductions: [] })

    const none = await planner(userId, 2027, '2027-06-01')
    expect(none.hasConfig).toBe(false)
    expect(none.position).toBeNull()
    expect(none.rooms).toEqual([])
    expect(none.plan).toBeNull()
    expect(none.checklist).toBeNull()
    const s = summarizeTaxPlanner(none)
    expect(s).toMatchObject({ hasConfig: false, estimatedTax: 0, totalRoom: 0, totalSaving: 0, rooms: [] })

    const res = await createTaxYear(userId, 2027)
    expect(res).toEqual({ taxYear: 2027, source: 'PREVIOUS', copiedFrom: 2026 })
    const cfg = (await getTaxConfig(userId, 2027))!
    expect(cfg.config.verified).toBe(false) // a copied year must be checked again
    expect(cfg.config.brackets).toEqual(BRACKETS)
    expect(cfg.rules.map((r) => r.fundType)).toEqual(['RMF', 'THAIESG'])
    expect((await summary(userId, 2027, '2027-06-01')).totalRoom).toBe(624_000)

    await expect(createTaxYear(userId, 2027)).rejects.toThrow(/อยู่แล้ว/)
    // nothing earlier to copy → product starting values, also unverified
    expect(await createTaxYear(userId, 2020)).toEqual({ taxYear: 2020, source: 'DEFAULT', copiedFrom: null })
    expect((await getTaxConfig(userId, 2020))!.config.verified).toBe(false)
  })

  it('ACC-04: a new year offers last year’s profile as a starting point', async () => {
    const userId = await t.user()
    await saveTaxProfile(userId, 2025, { estIncome: 900_000, otherDeductions: [{ key: 'SOCIAL_SECURITY', label: 'ประกันสังคม', amount: 9_000 }], birthYear: 1990 })
    const p = await getTaxProfile(userId, 2026)
    expect(p.exists).toBe(false)
    expect(p.birthYear).toBe(1990)
    expect(p.suggestedFrom).toMatchObject({ taxYear: 2025, estIncome: 900_000 })
  })
})

describe('TAX-03 / TAX-07 plan and checklist', () => {
  it('TAX-03: targets, schedule and the linked sinking-fund bucket', async () => {
    const userId = await t.user()
    await setupYear(userId, 2026)
    await saveTaxProfile(userId, 2026, { estIncome: 1_080_000, otherDeductions: [] })
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    const rmf = await fund('RMF')
    await addTx(userId, pf.id, 'BUY', '2026-06-25', { instrumentId: rmf.id, quantity: 2000, price: 15 })
    const bucketPf = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true })
    await addTx(userId, bucketPf.id, 'DEPOSIT', '2026-01-25', { amount: 100_000 })
    const [bucket] = await db
      .insert(buckets)
      .values({ userId, portfolioId: bucketPf.id, name: 'ลดหย่อนปลายปี', targetAmount: '216000', dueDate: '2026-12-20', startDate: '2026-01-01', linkedTaxYear: 2026, monthlyContribution: '18000' })
      .returning()

    await saveTaxPlan(userId, 2026, { method: 'MIXED', targets: { RMF: 150_000, THAIESG: 120_000, GONE: 0 }, dcaSharePct: 50 })
    await saveTaxChecklist(userId, 2026, { cutoffDate: '2026-12-26' })
    const v = await planner(userId, 2026, '2026-07-10')
    const plan = v.plan!
    expect(plan).toMatchObject({ method: 'MIXED', totalTarget: 270_000, boughtTowardTarget: 30_000, remaining: 240_000, monthsLeft: 6, monthly: 20_000, lumpSum: 120_000, endDate: '2026-12-26' })
    expect(plan.remainingSaving).toBeGreaterThan(0)
    // the bucket tied to this tax year is linked automatically (SINK-08)
    // projection = 100,000 now + 5 transfers of 18,000 (25 Jul … 25 Nov) before the 20 Dec due date
    expect(plan.bucket).toMatchObject({ id: bucket!.id, balance: 100_000, targetAmount: 216_000, projectedAtDue: 190_000, inSync: false })
    expect(plan.bucketGap).toBe(-50_000)
    // the checklist write did not wipe the plan, and vice versa
    const stored = (await getTaxProfile(userId, 2026)).plan
    expect(stored).toMatchObject({ method: 'MIXED', targets: { RMF: 150_000, THAIESG: 120_000 }, cutoffDate: '2026-12-26', dcaSharePct: 50 })

    await saveTaxPlan(userId, 2026, { method: 'DCA', targets: { RMF: 150_000 }, bucketId: bucket!.id })
    const again = (await getTaxProfile(userId, 2026)).plan
    expect(again).toMatchObject({ method: 'DCA', bucketId: bucket!.id, cutoffDate: '2026-12-26' })
    expect(again.dcaSharePct).toBeUndefined()
  })

  it('TAX-03: one tap sets the linked bucket to the plan, so /tax and /buckets show the same shortfall', async () => {
    const userId = await t.user()
    await setupYear(userId, 2026)
    await saveTaxProfile(userId, 2026, { estIncome: 1_080_000, otherDeductions: [] })
    const bucketPf = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true })
    await addTx(userId, bucketPf.id, 'DEPOSIT', '2026-01-25', { amount: 100_000 })
    const [bucket] = await db
      .insert(buckets)
      .values({ userId, portfolioId: bucketPf.id, name: 'ลดหย่อน', targetAmount: '216000', dueDate: '2026-12-30', startDate: '2026-01-01', linkedTaxYear: 2026, monthlyContribution: '18000' })
      .returning()
    await saveTaxPlan(userId, 2026, { method: 'LUMP_SUM', targets: { RMF: 150_000, THAIESG: 120_000 } })
    await saveTaxChecklist(userId, 2026, { cutoffDate: '2026-12-26' })

    const today = '2026-07-10'
    const res = await syncBucketToTaxPlan(userId, 2026, bucket!.id, { today })
    // target = what is still to buy; due date pulled in to the plan's cut-off
    expect(res).toEqual({ bucketId: bucket!.id, targetAmount: 270_000, dueDate: '2026-12-26' })
    const plan = (await planner(userId, 2026, today)).plan!
    expect(plan.bucket).toMatchObject({ targetAmount: 270_000, dueDate: '2026-12-26', inSync: true })
    const [summary] = await getBucketSummaries(userId, { today, ids: [bucket!.id] })
    expect(summary!.projectedShortfall).toBe(-plan.bucketGap!)
  })

  it('TAX-03: bucketInSync — target must equal what is still to buy and be due by the plan end', () => {
    expect(bucketInSync({ targetAmount: '240000', dueDate: '2026-12-20' }, D(240_000), '2026-12-26')).toBe(true)
    expect(bucketInSync({ targetAmount: '216000', dueDate: '2026-12-20' }, D(240_000), '2026-12-26')).toBe(false)
    expect(bucketInSync({ targetAmount: '240000', dueDate: '2026-12-31' }, D(240_000), '2026-12-26')).toBe(false)
    expect(bucketInSync({ targetAmount: '1', dueDate: '2027-01-31' }, D(0), '2026-12-26')).toBe(true)
  })

  it('TAX-07: missing amount per type, cut-off and certificate tick', async () => {
    const userId = await t.user()
    await setupYear(userId, 2026)
    await saveTaxProfile(userId, 2026, { estIncome: 1_080_000, otherDeductions: [] })
    await saveTaxPlan(userId, 2026, { method: 'LUMP_SUM', targets: { RMF: 150_000 } })
    await saveTaxChecklist(userId, 2026, { cutoffDate: '2026-12-15' })
    const v = await planner(userId, 2026)
    expect(v.season).toBe('YEAR_END')
    const byKey = Object.fromEntries(v.checklist!.items.map((i) => [i.key, i]))
    expect(byKey['MISSING:RMF']).toMatchObject({ goalSource: 'PLAN', missing: 150_000, status: 'URGENT' })
    expect(byKey['MISSING:THAIESG']).toMatchObject({ goalSource: 'FULL_ROOM', missing: 300_000 })
    expect(byKey.CUTOFF).toMatchObject({ status: 'URGENT', daysLeft: 10 })
    expect(byKey.CERTIFICATE).toMatchObject({ status: 'INFO' })
    await saveTaxChecklist(userId, 2026, { certificatesCollected: true, cutoffDate: null })
    const after = await planner(userId, 2026)
    expect(after.checklist!.items.find((i) => i.kind === 'CERTIFICATE')).toMatchObject({ status: 'DONE' })
    expect(after.checklist!.items.find((i) => i.kind === 'CUTOFF')).toMatchObject({ date: null, status: 'TODO' })
  })
})

describe('TAX-04 lots and TAX-08 sell check', () => {
  async function world() {
    const userId = await t.user()
    await setupYear(userId, 2024)
    await setupYear(userId, 2025)
    await setupYear(userId, 2026)
    await db.update(userSettings).set({ birthYear: 1995 }).where(eq(userSettings.userId, userId))
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    const esg = await fund('THAIESG')
    const esg2 = await fund('THAIESG')
    const rmf = await fund('RMF')
    const plain = await fund(null)
    for (const f of [esg, esg2, rmf, plain]) await setPrice(f.id, TODAY, 10)
    return { userId, pf, esg, esg2, rmf, plain }
  }

  it('TAX-04: each lot gets the rule of its purchase year, an eligible date and a status', async () => {
    const { userId, pf, esg, rmf } = await world()
    // 2024 Thai ESG lots had an 8-year rule in this user's config
    await upsertFundRule(userId, 2024, { fundType: 'THAIESG', label: 'Thai ESG', pctCap: 30, thbCap: 300_000, groupCapKey: null, holdingRule: { type: 'YEARS_FROM_PURCHASE', years: 8 }, enabled: true })
    await addTx(userId, pf.id, 'BUY', '2021-12-01', { instrumentId: esg.id, quantity: 500, price: 10 }) // year without config
    await addTx(userId, pf.id, 'BUY', '2024-12-18', { instrumentId: esg.id, quantity: 1000, price: 10 })
    await addTx(userId, pf.id, 'BUY', '2025-12-17', { instrumentId: esg.id, quantity: 800, price: 10 })
    await addTx(userId, pf.id, 'BUY', '2024-12-18', { instrumentId: rmf.id, quantity: 100, price: 10 })
    await addTx(userId, pf.id, 'BUY', '2025-12-17', { instrumentId: rmf.id, quantity: 100, price: 10 })

    const v = await planner(userId, 2026)
    const lot = (symbol: string, date: string) => v.lots.find((l) => l.symbol === symbol && l.originDate === date)!
    expect(lot(esg.symbol, '2021-12-01')).toMatchObject({ status: 'NO_CONFIG', eligibleDate: null, taxYear: 2021 })
    expect(lot(esg.symbol, '2024-12-18')).toMatchObject({ status: 'LOCKED', eligibleDate: '2032-12-18', units: 1000, valueThb: 10_000 })
    expect(lot(esg.symbol, '2025-12-17')).toMatchObject({ status: 'LOCKED', eligibleDate: '2030-12-17' })
    // RMF: 5 years from the first RMF purchase and age 55 (born 1995 → end of 2050)
    expect(lot(rmf.symbol, '2025-12-17')).toMatchObject({ status: 'LOCKED', holdingDate: '2029-12-18', ageDate: '2050-12-31', eligibleDate: '2050-12-31', blockedBy: 'AGE' })
    expect(v.lotsSummary).toMatchObject({ total: 5, locked: 4, noConfig: 1, sellable: 0, nextUnlockDate: '2030-12-17', lockedValueThb: 25_000 })

    // unknown birth year → "ต้องระบุปีเกิด"
    await db.update(userSettings).set({ birthYear: null }).where(eq(userSettings.userId, userId))
    const noAge = await planner(userId, 2026)
    expect(noAge.lots.filter((l) => l.fundType === 'RMF').every((l) => l.status === 'NEEDS_BIRTH_YEAR')).toBe(true)
    expect(noAge.lotsSummary.needsBirthYear).toBe(2)
    // long after: sellable
    await db.update(userSettings).set({ birthYear: 1960 }).where(eq(userSettings.userId, userId))
    const later = await planner(userId, 2026, '2033-01-05')
    expect(later.lots.filter((l) => l.status === 'SELLABLE')).toHaveLength(4)
  })

  it('TAX-04: a switch inside the same fund type keeps the original purchase date', async () => {
    const { userId, pf, esg, esg2 } = await world()
    const link = randomUUID()
    await addTx(userId, pf.id, 'BUY', '2024-12-18', { instrumentId: esg.id, quantity: 1000, price: 10 })
    await addTx(userId, pf.id, 'SWITCH_OUT', '2026-03-02', { instrumentId: esg.id, quantity: 1000, price: 9, linkGroupId: link })
    await addTx(userId, pf.id, 'SWITCH_IN', '2026-03-02', { instrumentId: esg2.id, quantity: 900, price: 10, linkGroupId: link })
    const v = await planner(userId, 2026)
    expect(v.lots).toHaveLength(1)
    expect(v.lots[0]).toMatchObject({ instrumentId: esg2.id, originDate: '2024-12-18', acquiredDate: '2026-03-02', eligibleDate: '2029-12-18', status: 'LOCKED' })
    // the switch is not a new purchase for 2026
    expect((await summary(userId, 2026)).boughtTotal).toBe(0)
  })

  it('TAX-08: warns which units of a sale would breach, first-in-first-out', async () => {
    const { userId, pf, esg, plain } = await world()
    await setupYear(userId, 2020)
    await addTx(userId, pf.id, 'BUY', '2020-01-10', { instrumentId: esg.id, quantity: 1000, price: 10 }) // sellable since 2025
    await addTx(userId, pf.id, 'BUY', '2025-12-17', { instrumentId: esg.id, quantity: 500, price: 10 })
    await addTx(userId, pf.id, 'BUY', '2025-12-17', { instrumentId: plain.id, quantity: 500, price: 10 })
    const base = { portfolioId: pf.id, instrumentId: esg.id, tradeDate: TODAY }

    expect(await checkSellWarning(userId, { ...base, quantity: 1000 })).toEqual([])
    const w = await checkSellWarning(userId, { ...base, quantity: 1200 })
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ code: 'HOLDING_PERIOD', severity: 'WARN', unitsAffected: 200, eligibleFrom: '2030-12-17' })
    expect(w[0]!.message).toContain('200')
    expect(w[0]!.message).toContain('5 ปี')
    // on the day the lot unlocks there is nothing to warn about
    expect(await checkSellWarning(userId, { ...base, quantity: 1500, tradeDate: '2030-12-17' })).toEqual([])
    // not a tax-saving fund, or nothing to sell
    expect(await checkSellWarning(userId, { ...base, instrumentId: plain.id, quantity: 500 })).toEqual([])
    expect(await checkSellWarning(userId, { ...base, quantity: 0 })).toEqual([])

    // editing an existing sale does not count it twice
    const sale = await addTx(userId, pf.id, 'SELL', '2026-11-01', { instrumentId: esg.id, quantity: 1000, price: 10 })
    expect((await checkSellWarning(userId, { ...base, quantity: 100 }))[0]).toMatchObject({ unitsAffected: 100 })
    expect(await checkSellWarning(userId, { ...base, quantity: 1000, excludeTransactionId: sale.id })).toEqual([])
  })

  it('TAX-08: a switch into the same fund type is fine, into another type is a breach', async () => {
    const { userId, pf, esg, esg2, rmf, plain } = await world()
    await addTx(userId, pf.id, 'BUY', '2025-12-17', { instrumentId: esg.id, quantity: 500, price: 10 })
    const base = { portfolioId: pf.id, instrumentId: esg.id, tradeDate: TODAY, quantity: 500 }
    expect(await checkSellWarning(userId, { ...base, switchToInstrumentId: esg2.id })).toEqual([])
    const toRmf = await checkSellWarning(userId, { ...base, switchToInstrumentId: rmf.id })
    expect(toRmf[0]).toMatchObject({ code: 'HOLDING_PERIOD', unitsAffected: 500 })
    expect(toRmf[0]!.message).toContain('RMF')
    const toPlain = await checkSellWarning(userId, { ...base, switchToInstrumentId: plain.id })
    expect(toPlain[0]!.message).toContain('ไม่ใช่กองลดหย่อนภาษี')
  })

  it('TAX-08: age rule, missing birth year and missing config each get their own warning', async () => {
    const { userId, pf, rmf, esg } = await world()
    await addTx(userId, pf.id, 'BUY', '2024-12-18', { instrumentId: rmf.id, quantity: 100, price: 10 })
    const base = { portfolioId: pf.id, instrumentId: rmf.id, tradeDate: TODAY, quantity: 40 }
    expect((await checkSellWarning(userId, base))[0]).toMatchObject({ code: 'AGE_RULE', unitsAffected: 40, eligibleFrom: '2050-12-31' })
    await db.update(userSettings).set({ birthYear: null }).where(eq(userSettings.userId, userId))
    const noAge = (await checkSellWarning(userId, base))[0]!
    expect(noAge.code).toBe('AGE_RULE')
    expect(noAge.eligibleFrom).toBeUndefined()
    expect(noAge.message).toContain('ปีเกิด')

    await addTx(userId, pf.id, 'BUY', '2019-05-05', { instrumentId: esg.id, quantity: 100, price: 10 })
    const noConfig = await checkSellWarning(userId, { portfolioId: pf.id, instrumentId: esg.id, tradeDate: TODAY, quantity: 10 })
    expect(noConfig[0]).toMatchObject({ code: 'NO_CONFIG', unitsAffected: 10 })
    expect(noConfig[0]!.message).toContain('2019')
  })
})

describe('tax rules → Action Inbox', () => {
  async function saver(income = 1_080_000) {
    const userId = await t.user()
    await setupYear(userId, 2025)
    await setupYear(userId, 2026)
    await saveTaxProfile(userId, 2026, { estIncome: income, otherDeductions: [], birthYear: 1995 })
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    return { userId, pf }
  }

  it('TAX_ROOM: raised in Oct–Dec with the saving, once per month, and resolved when the room is used', async () => {
    const { userId, pf } = await saver()
    await runRules(userId, '2026-09-30')
    expect(await actions(userId, 'tax:room:')).toHaveLength(0) // not the season yet

    await runRules(userId, '2026-11-20')
    await runRules(userId, '2026-11-21') // idempotent within the month
    let rows = await actions(userId, 'tax:room:')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'TAX_ROOM', status: 'OPEN', dedupeKey: 'tax:room:2026:2026-11', dueDate: '2026-12-30' })
    expect(rows[0]!.payload).toMatchObject({ taxYear: 2026, planned: false, amount: 624_000 })
    expect(rows[0]!.title).toContain('฿624,000')
    expect(rows[0]!.ref.href).toBe('/tax?year=2026')

    // dismissed in November → comes back in December (monthly dedupe); November's stays decided
    await decideAction(userId, rows[0]!.id, 'REJECT')
    await runRules(userId, '2026-12-05')
    rows = await actions(userId, 'tax:room:')
    expect(rows.map((r) => [r.dedupeKey, r.status]).sort()).toEqual([
      ['tax:room:2026:2026-11', 'REJECTED'],
      ['tax:room:2026:2026-12', 'OPEN'],
    ])

    // with a plan the card talks about the plan
    await saveTaxPlan(userId, 2026, { method: 'LUMP_SUM', targets: { RMF: 100_000 } })
    await runRules(userId, '2026-12-05')
    const planned = (await actions(userId, 'tax:room:2026:2026-12'))[0]!
    expect(planned.payload).toMatchObject({ planned: true, amount: 100_000 })
    expect(planned.title).toContain('ตามแผน')

    // buying the planned amount resolves it
    const rmf = await fund('RMF')
    await addTx(userId, pf.id, 'BUY', '2026-12-05', { instrumentId: rmf.id, quantity: 10_000, price: 10 })
    await runRules(userId, '2026-12-05')
    expect((await actions(userId, 'tax:room:2026:2026-12'))[0]!.status).toBe('EXPIRED')
  })

  it('TAX_ROOM / BR-07: asks for the year’s config instead of calculating without one', async () => {
    const userId = await t.user()
    await setupYear(userId, 2025)
    await saveTaxProfile(userId, 2025, { estIncome: 900_000, otherDeductions: [] })
    await runRules(userId, '2026-11-20')
    const rows = await actions(userId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ dedupeKey: 'tax:config:2026', kind: 'TAX_ROOM', status: 'OPEN' })
    await createTaxYear(userId, 2026)
    await runRules(userId, '2026-11-20')
    expect((await actions(userId, 'tax:config:'))[0]!.status).toBe('EXPIRED')
  })

  it('TAX_CHECKLIST: cut-off within 14 days, and certificates in Jan–Mar', async () => {
    const { userId, pf } = await saver()
    await saveTaxChecklist(userId, 2026, { cutoffDate: '2026-12-26' })
    await runRules(userId, '2026-12-05') // 21 days left
    expect(await actions(userId, 'tax:checklist:')).toHaveLength(0)
    await runRules(userId, '2026-12-13') // 13 days left
    let rows = await actions(userId, 'tax:checklist:cutoff')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'TAX_CHECKLIST', severity: 'NORMAL', dueDate: '2026-12-26', status: 'OPEN' })
    await runRules(userId, '2026-12-24')
    rows = await actions(userId, 'tax:checklist:cutoff')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.severity).toBe('CRITICAL')
    await runRules(userId, '2026-12-27') // passed
    expect((await actions(userId, 'tax:checklist:cutoff'))[0]!.status).toBe('EXPIRED')

    // Jan–Mar of the next year: certificates of 2026 purchases
    const rmf = await fund('RMF', { amc: 'KAsset' })
    await addTx(userId, pf.id, 'BUY', '2026-12-20', { instrumentId: rmf.id, quantity: 1000, price: 10 })
    await runRules(userId, '2027-01-15')
    await runRules(userId, '2027-01-16')
    let cert = await actions(userId, 'tax:checklist:cert')
    expect(cert).toHaveLength(1)
    expect(cert[0]).toMatchObject({ dedupeKey: 'tax:checklist:cert:2026:2027-01', dueDate: '2027-03-31', status: 'OPEN' })
    expect(cert[0]!.body).toContain('KAsset')
    await saveTaxChecklist(userId, 2026, { certificatesCollected: true })
    await runRules(userId, '2027-01-17')
    cert = await actions(userId, 'tax:checklist:cert')
    expect(cert[0]!.status).toBe('EXPIRED')
    await runRules(userId, '2027-04-02')
    expect((await actions(userId, 'tax:checklist:cert')).filter((r) => r.status === 'OPEN')).toHaveLength(0)
  })

  it('SWITCH_FUND (TAX-06): trailing a comparable fund for N months → "ทบทวนกอง A" with the better peers as data, no destination picked', async () => {
    const { userId, pf } = await saver()
    const a = await fund('THAIESG', { symbol: `ESG-A-${randomUUID().slice(0, 4)}`, amc: 'KAsset' })
    const b = await fund('THAIESG', { symbol: `ESG-B-${randomUUID().slice(0, 4)}`, amc: 'BBLAM' })
    const c = await fund('THAIESG', { symbol: `ESG-C-${randomUUID().slice(0, 4)}`, amc: 'KAsset' })
    const wrongType = await fund('RMF', { symbol: `RMF-X-${randomUUID().slice(0, 4)}` })
    await addTx(userId, pf.id, 'BUY', '2025-12-17', { instrumentId: a.id, quantity: 1000, price: 10 })
    await setPrice(a.id, '2025-12-17', 10)
    await setPrice(a.id, TODAY, 9.6)
    market.stats.set(a.id, stats(a.id, [1, -2, -3, -1]))
    market.stats.set(b.id, stats(b.id, [0, 2, 2, 3]))
    market.stats.set(c.id, stats(c.id, [0, 1, 1, 1]))
    market.stats.set(wrongType.id, stats(wrongType.id, [9, 9, 9, 9]))
    market.peers.set(a.id, [{ id: c.id }, { id: wrongType.id }, { symbol: 'NOT-STORED' }])
    await db.insert(fundPeers).values([
      { userId, instrumentId: a.id, peerInstrumentId: b.id },
      { userId, instrumentId: a.id, peerInstrumentId: wrongType.id },
    ])

    const valuation = await computeValuation(userId, { today: TODAY })
    const monitor = await buildFundMonitor(userId, valuation, await getSettings(userId))
    expect(monitor.funds).toHaveLength(1)
    const f = monitor.funds[0]!
    expect(f.peers.map((p) => [p.instrumentId, p.source, p.sameType, p.sameAmc])).toEqual([
      [b.id, 'USER', true, false],
      [wrongType.id, 'USER', false, false], // shown, but never a switch target
      [c.id, 'AUTO', true, true],
    ])
    expect(f.signal.triggered).toBe(true)
    expect(f.signal.betterPeers.map((p) => p.peerId)).toEqual([b.id, c.id])

    await runRules(userId)
    await runRules(userId)
    const rows = await actions(userId, 'tax:switch:')
    expect(rows).toHaveLength(1)
    const item = rows[0]!
    expect(item).toMatchObject({ kind: 'SWITCH_FUND', severity: 'NORMAL', status: 'OPEN', dedupeKey: `tax:switch:${a.id}:2026-12` })
    expect(item.title).toBe(`ทบทวนกองลดหย่อน ${a.symbol} — แพ้กองเทียบเคียง 3 เดือนติด`)
    expect(item.body).toContain('ติดต่อกัน 3 เดือน')
    expect(item.body).toContain(b.symbol)
    expect(item.body).toContain('ไม่ใช่คำแนะนำให้ย้าย')
    expect(item.body).toContain('Claude จะเทียบ')
    expect(item.body).toContain('ค่าธรรมเนียม')
    expect(item.body).toContain('ประเภทเดียวกัน')
    expect(item.ref).toMatchObject({ instrumentId: a.id, portfolioId: pf.id })
    expect(item.payload).toMatchObject({ fromInstrumentId: a.id, fundType: 'THAIESG', betterPeers: [b.symbol, c.symbol] })
    expect(item.payload).not.toHaveProperty('toInstrumentId')
    expect(item.payload).not.toHaveProperty('toSymbol')
    expect((item.payload as { cautions: string[] }).cautions.length).toBeGreaterThanOrEqual(4)

    // the fund catches up → the suggestion is withdrawn
    market.stats.set(a.id, stats(a.id, [1, -2, 5, 6]))
    await runRules(userId)
    expect((await actions(userId, 'tax:switch:'))[0]!.status).toBe('EXPIRED')
  })

  it('SWITCH_FUND (TAX-06): drawdown beyond the user’s threshold, also without performance data', async () => {
    const { userId, pf } = await saver()
    const a = await fund('RMF')
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: a.id, quantity: 1000, price: 10 })
    await setPrice(a.id, '2026-01-05', 10)
    await setPrice(a.id, '2026-06-01', 12)
    await setPrice(a.id, TODAY, 10.5) // −12.5 % from the peak; default threshold is the user's setting
    await db.update(userSettings).set({ thresholds: { fundDrawdownPct: 12 } }).where(eq(userSettings.userId, userId))
    await runRules(userId)
    const rows = await actions(userId, 'tax:switch:')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'SWITCH_FUND', severity: 'INFO' }) // no better peer known
    expect(rows[0]!.body).toContain('12.5%')
    expect(rows[0]!.title).toContain('ลดลงเกินเกณฑ์')
    expect(rows[0]!.payload).toMatchObject({ betterPeers: [] })

    // a looser threshold in settings → no longer true
    await db.update(userSettings).set({ thresholds: { fundDrawdownPct: 20 } }).where(eq(userSettings.userId, userId))
    await runRules(userId)
    expect((await actions(userId, 'tax:switch:'))[0]!.status).toBe('EXPIRED')
  })
})
