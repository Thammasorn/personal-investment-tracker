import { describe, expect, it } from 'vitest'
import { addDays, type ISODate } from '../dates'
import { DEFAULT_LENS_THRESHOLDS } from '../defaults'
import { EMPTY_FUNDAMENTALS, type FiscalPoint, type Fundamentals } from '../fundamentals'
import {
  LENSES,
  applicableLenses,
  evaluateLens,
  evaluateLenses,
  marketRegime,
  momentum12_1,
  monthEndAverage,
  priceFacts,
  ratioAtPrice,
  regimeMarketOf,
  resolveLensThresholds,
  returnBetween,
  rsPercentiles,
  summarise,
  upDownVolume,
  type LensBar,
  type LensCheck,
  type LensInput,
} from '../lenses'

const TODAY: ISODate = '2026-06-10'
const DAYS = 420

/** One bar per calendar day ending today; `f(i)` is the close of day i (0 = oldest). */
function series(f: (i: number) => number, volume?: (i: number) => number | null, days = DAYS, end = TODAY): LensBar[] {
  return Array.from({ length: days }, (_, i) => ({
    date: addDays(end, i - (days - 1)),
    close: f(i),
    ...(volume ? { volume: volume(i) } : {}),
  }))
}
const rising = series((i) => 100 + i * 0.2)
const falling = series((i) => 200 - i * 0.3)
const flat = series(() => 100)
const pts = (...rows: [string, number][]): FiscalPoint[] => rows.map(([asOf, value]) => ({ asOf, value }))

const strong: Fundamentals = {
  currency: 'USD',
  annual: {
    revenue: pts(['2022-12-31', 300], ['2023-12-31', 360], ['2024-12-31', 430], ['2025-12-31', 520]),
    netIncome: pts(['2022-12-31', 30], ['2023-12-31', 40], ['2024-12-31', 52], ['2025-12-31', 70]),
    equity: pts(['2024-12-31', 180], ['2025-12-31', 220]),
    totalDebt: pts(['2025-12-31', 110]),
    freeCashFlow: pts(['2025-12-31', 60]),
    operatingCashFlow: pts(['2025-12-31', 80]),
    dividendsPaid: pts(['2025-12-31', 21]),
    shares: [],
  },
  quarterly: {
    revenue: [],
    equity: [],
    shares: [],
    netIncome: pts(['2025-03-31', 15], ['2025-06-30', 16], ['2025-09-30', 18], ['2025-12-31', 21], ['2026-03-31', 20]),
    operatingIncome: [],
    pe: pts(['2025-06-30', 18], ['2025-09-30', 16], ['2025-12-31', 15], ['2026-03-31', 12]),
    pb: pts(['2026-03-31', 1.2]),
    ps: pts(['2026-03-31', 2]),
  },
  ttmNetIncome: { asOf: '2026-03-31', value: 75 },
}

const yearly = (amount: number, years: number) =>
  Array.from({ length: years }, (_, k) => ({ xdDate: addDays(TODAY, -30 - 365 * k), amount }))

const base: LensInput = {
  today: TODAY,
  assetClass: 'EQUITY',
  market: 'US',
  currency: 'USD',
  bars: rising,
  historyStart: addDays(TODAY, -365 * 6),
  indexBars: flat,
  dividends: yearly(6, 5),
  fundamentals: strong,
  rsPercentile: 90,
  regime: 'UPTREND',
}
const by = (checks: LensCheck[], code: string) => checks.find((c) => c.code === code)!
const states = (checks: LensCheck[]) => Object.fromEntries(checks.map((c) => [c.code, c.state]))

describe('IDEA-01 strategy lenses', () => {
  it('each kind of instrument gets the lenses that make sense for it', () => {
    expect(applicableLenses('EQUITY', 'US')).toEqual([...LENSES])
    expect(applicableLenses('EQUITY', 'SET')).toHaveLength(5)
    expect(applicableLenses('ETF', 'US')).toEqual(['MOMENTUM', 'DIVIDEND'])
    expect(applicableLenses('FUND_EQUITY', 'TH_FUND')).toEqual([])
    expect(applicableLenses('OTHER', 'INDEX')).toEqual([])
    expect(applicableLenses('CASH', 'US')).toEqual([])
    expect(regimeMarketOf('US')).toBe('US')
    expect(regimeMarketOf('MAI')).toBe('TH')
    expect(regimeMarketOf('TH_FUND')).toBeNull()
  })

  it('thresholds: defaults, with numeric overrides only', () => {
    expect(resolveLensThresholds(null)).toEqual(DEFAULT_LENS_THRESHOLDS)
    const t = resolveLensThresholds({ valuePeMax: 15, divYieldPct: Number.NaN, growthRoePct: -3 })
    expect(t.valuePeMax).toBe(15)
    expect(t.divYieldPct).toBe(DEFAULT_LENS_THRESHOLDS.divYieldPct)
    expect(t.growthRoePct).toBe(DEFAULT_LENS_THRESHOLDS.growthRoePct)
  })

  it('price facts: 12-1 momentum, averages, distance from the 1-year high', () => {
    expect(returnBetween(rising, addDays(TODAY, -100), TODAY)).toBe(12.21)
    expect(returnBetween(rising, addDays(TODAY, -2000), TODAY)).toBeNull()
    expect(returnBetween(rising, TODAY, TODAY)).toBeNull()
    expect(momentum12_1(rising, TODAY)).toBeGreaterThan(50)
    const p = priceFacts(rising, TODAY)
    expect(p.asOf).toBe(TODAY)
    expect(p.last).toBeCloseTo(183.8)
    expect(p.fromHighPct).toBe(0)
    expect(p.sma50!).toBeGreaterThan(p.sma200!)
    expect(p.upDownVolume).toBeNull()
    const short = priceFacts(rising.slice(-120), TODAY)
    expect(short).toMatchObject({ mom12_1: null, sma200: null, high1y: null, fromHighPct: null })
    expect(short.sma50).not.toBeNull()
    expect(priceFacts([], TODAY)).toMatchObject({ asOf: null, last: null, ret6m: null })
  })

  it('up / down volume skips today\'s partial bar and needs enough days', () => {
    // price zig-zags up; rising days trade twice the volume of falling days
    const zig = series(
      (i) => 100 + (i % 2 ? 1 : 0) + i * 0.01,
      (i) => (i === DAYS - 1 ? 9_000_000 : i % 2 ? 200 : 100),
    )
    expect(upDownVolume(zig, TODAY)).toBe(2)
    expect(upDownVolume(zig.slice(-12), TODAY)).toBeNull()
    expect(upDownVolume(rising, TODAY)).toBeNull()
    expect(upDownVolume(series((i) => 100 + (i % 2), () => 0), TODAY)).toBeNull()
  })

  it('relative strength is a rank inside the owner\'s own list — unknown when the list is small', () => {
    const items = [10, 20, 30, 40, null].map((value, i) => ({ id: `i${i}`, value }))
    expect([...rsPercentiles(items, 8).values()]).toEqual([null, null, null, null, null])
    const r = rsPercentiles(items, 3)
    expect(r.get('i0')).toBe(0)
    expect(r.get('i1')).toBe(33)
    expect(r.get('i3')).toBe(100)
    expect(r.get('i4')).toBeNull()
    expect(rsPercentiles([{ id: 'a', value: 1 }], 1).get('a')).toBeNull()
  })

  it('momentum: a steady riser ahead of a flat index passes everything', () => {
    const r = evaluateLens('MOMENTUM', base)
    expect(r).toMatchObject({ lens: 'MOMENTUM', passed: 7, known: 7, total: 7, fit: 'STRONG' })
    const weak = evaluateLens('MOMENTUM', { ...base, bars: falling, rsPercentile: 10 })
    expect(weak.fit).toBe('WEAK')
    expect(weak.passed).toBe(0)
    expect(by(weak.checks, 'MOM_NEAR_HIGH').value).toBeLessThan(-15)
  })

  it('momentum: short history and a small list are unknown, never a fail', () => {
    const r = evaluateLens('MOMENTUM', { ...base, bars: rising.slice(-120), indexBars: [], rsPercentile: null })
    expect(states(r.checks)).toEqual({
      MOM_12_1: 'UNKNOWN',
      MOM_BEATS_INDEX: 'UNKNOWN',
      MOM_6M: 'UNKNOWN',
      MOM_ABOVE_SMA200: 'UNKNOWN',
      MOM_SMA50_ABOVE_200: 'UNKNOWN',
      MOM_NEAR_HIGH: 'UNKNOWN',
      MOM_RS_RANK: 'UNKNOWN',
    })
    expect(r.fit).toBe('NO_DATA')
    expect(by(r.checks, 'MOM_12_1').detail?.th).toContain('ไม่ถึง 1 ปี')
    const noIndex = evaluateLens('MOMENTUM', { ...base, indexBars: [], rsPercentile: null })
    expect(by(noIndex.checks, 'MOM_BEATS_INDEX').detail?.th).toContain('ดัชนี')
    expect(by(noIndex.checks, 'MOM_RS_RANK').detail?.th).toContain('น้อยเกินไป')
    expect(noIndex.fit).toBe('STRONG')
  })

  it('growth: revenue, earnings, ROE and margin against thresholds', () => {
    const r = evaluateLens('GROWTH', base)
    expect(r.fit).toBe('STRONG')
    expect(by(r.checks, 'GRO_REVENUE_YOY').value).toBe(20.93)
    expect(by(r.checks, 'GRO_REVENUE_CAGR').label.th).toContain('3 ปี')
    expect(by(r.checks, 'GRO_QUARTER_YOY')).toMatchObject({ value: 33.33, asOf: '2026-03-31', state: 'PASS' })
    expect(by(r.checks, 'GRO_ROE').value).toBe(35)
    expect(by(r.checks, 'GRO_MARGIN_UP').state).toBe('PASS')
    const strict = evaluateLens('GROWTH', base, { growthRevenuePct: 30 })
    expect(by(strict.checks, 'GRO_REVENUE_YOY')).toMatchObject({ state: 'FAIL', threshold: 30 })
  })

  it('growth: no statements, old statements and a loss-making base are unknown with a reason', () => {
    const none = evaluateLens('GROWTH', { ...base, fundamentals: null })
    expect(none.fit).toBe('NO_DATA')
    expect(by(none.checks, 'GRO_ROE').detail?.th).toContain('ยังไม่มีข้อมูลงบ')
    expect(evaluateLens('GROWTH', { ...base, fundamentals: EMPTY_FUNDAMENTALS }).known).toBe(0)
    const old = evaluateLens('GROWTH', { ...base, today: '2028-06-10', bars: [] })
    expect(by(old.checks, 'GRO_ROE').detail?.th).toContain('เก่าเกินไป')
    const turnaround: Fundamentals = {
      ...strong,
      annual: { ...strong.annual, netIncome: pts(['2024-12-31', -10], ['2025-12-31', 70]), equity: pts(['2025-12-31', -5]) },
      quarterly: { ...strong.quarterly, netIncome: pts(['2025-03-31', -3], ['2025-06-30', 1], ['2025-09-30', 2], ['2025-12-31', 3], ['2026-03-31', 20]) },
    }
    const t = evaluateLens('GROWTH', { ...base, fundamentals: turnaround })
    expect(by(t.checks, 'GRO_EARNINGS_YOY')).toMatchObject({ state: 'UNKNOWN', value: null })
    expect(by(t.checks, 'GRO_EARNINGS_YOY').detail?.th).toContain('ขาดทุน')
    expect(by(t.checks, 'GRO_QUARTER_YOY').state).toBe('UNKNOWN')
    expect(by(t.checks, 'GRO_ROE').detail?.th).toContain('ติดลบ')
  })

  it('value: quarter-end ratios are moved to today\'s price', () => {
    // price rose from 169.6 on 2026-03-31 to 183.8 → P/E 12 becomes 13
    const r = evaluateLens('VALUE', base)
    expect(by(r.checks, 'VAL_PE')).toMatchObject({ value: 13, state: 'PASS', asOf: '2026-03-31' })
    expect(by(r.checks, 'VAL_PE').detail?.th).toContain('ปรับตามราคาล่าสุด')
    expect(by(r.checks, 'VAL_PE_VS_OWN').state).toBe('PASS')
    expect(by(r.checks, 'VAL_PB').value).toBe(1.3)
    expect(by(r.checks, 'VAL_FCF_YIELD').value).toBe(5.32)
    expect(by(r.checks, 'VAL_DEBT_EQUITY')).toMatchObject({ value: 0.5, state: 'PASS' })
    expect(by(r.checks, 'VAL_PROFITABLE').state).toBe('PASS')
    expect(r.fit).toBe('STRONG')
    expect(ratioAtPrice({ asOf: '2026-03-31', value: 18 }, [], 100)).toBe(18)
    expect(ratioAtPrice({ asOf: '2026-03-31', value: -4 }, rising, 100)).toBeNull()
    expect(ratioAtPrice(null, rising, 100)).toBeNull()
  })

  it('value: with a share count the multiples are worked out at today\'s price, and CANSLIM measures real EPS', () => {
    // 10 shares at 183.8 = 1,838 of market value; TTM earnings 75, equity 220, sales 520; a buyback from 12 to 10 shares
    const withShares: Fundamentals = {
      ...strong,
      annual: { ...strong.annual, shares: pts(['2022-12-31', 12], ['2023-12-31', 12], ['2024-12-31', 11], ['2025-12-31', 10]) },
      quarterly: { ...strong.quarterly, shares: pts(['2025-03-31', 12], ['2025-12-31', 10], ['2026-03-31', 10]), pe: [], pb: [], ps: [] },
    }
    const r = evaluateLens('VALUE', { ...base, fundamentals: withShares })
    expect(by(r.checks, 'VAL_PE')).toMatchObject({ value: 24.51, state: 'FAIL', asOf: '2026-03-31' })
    expect(by(r.checks, 'VAL_PE').detail?.th).toContain('ราคาล่าสุดและงบงวดล่าสุด')
    expect(by(r.checks, 'VAL_PB').value).toBe(8.35)
    expect(by(r.checks, 'VAL_FCF_YIELD').value).toBe(3.27) // (60 ÷ 520) ÷ P/S 3.53
    // no provider P/E history → nothing to compare with, said plainly
    expect(by(r.checks, 'VAL_PE_VS_OWN').detail?.th).toContain('ไม่มีประวัติ P/E')
    // the company reports in another currency than it trades in → fall back to the provider ratios (none here)
    const adr = evaluateLens('VALUE', { ...base, currency: 'THB', fundamentals: withShares })
    expect(by(adr.checks, 'VAL_PE').state).toBe('UNKNOWN')

    const c = evaluateLens('CANSLIM', { ...base, fundamentals: withShares })
    // quarter: 20 ÷ 10 against 15 ÷ 12 → +60 %, not the +33 % of net income
    expect(by(c.checks, 'CANSLIM_C')).toMatchObject({ value: 60, proxy: false, detail: null })
    expect(by(c.checks, 'CANSLIM_A')).toMatchObject({ value: 40.95, proxy: false })
    expect(by(c.checks, 'CANSLIM_C').label.th).toContain('กำไรต่อหุ้น')
  })

  it('value: a loss-maker and a bank-like company', () => {
    const loss: Fundamentals = {
      ...strong,
      ttmNetIncome: { asOf: '2026-03-31', value: -4 },
      quarterly: { ...strong.quarterly, pe: [] },
      annual: { ...strong.annual, freeCashFlow: [], equity: pts(['2025-12-31', -1]) },
    }
    const r = evaluateLens('VALUE', { ...base, fundamentals: loss })
    expect(states(r.checks)).toEqual({
      VAL_PROFITABLE: 'FAIL',
      VAL_PE: 'UNKNOWN',
      VAL_PE_VS_OWN: 'UNKNOWN',
      VAL_PB: 'PASS',
      VAL_FCF_YIELD: 'UNKNOWN',
      VAL_DEBT_EQUITY: 'UNKNOWN',
    })
    expect(by(r.checks, 'VAL_FCF_YIELD').detail?.th).toContain('ไม่มีข้อมูลกระแสเงินสดอิสระ')
    expect(r.fit).toBe('NO_DATA')
    // a bank: free cash flow and debt ratios say nothing there, whatever the statements show
    for (const sector of ['Financial Services', 'Financials', 'Banks']) {
      const bank = evaluateLens('VALUE', { ...base, sector })
      expect(by(bank.checks, 'VAL_FCF_YIELD')).toMatchObject({ state: 'UNKNOWN', value: null })
      expect(by(bank.checks, 'VAL_DEBT_EQUITY').detail?.th).toContain('ธนาคาร')
      expect(by(bank.checks, 'VAL_PE').state).toBe('PASS')
      expect(by(evaluateLens('DIVIDEND', { ...base, sector }).checks, 'DIV_FCF_COVER').state).toBe('UNKNOWN')
    }
    expect(by(evaluateLens('VALUE', { ...base, sector: 'Technology' }).checks, 'VAL_FCF_YIELD').state).toBe('PASS')
    // no TTM figure → the latest fiscal year stands in
    const noTtm = evaluateLens('VALUE', { ...base, fundamentals: { ...strong, ttmNetIncome: null } })
    expect(by(noTtm.checks, 'VAL_PROFITABLE')).toMatchObject({ state: 'PASS', asOf: '2025-12-31' })
  })

  it('dividend: yield, years paid, not cut, payout and cash cover', () => {
    const r = evaluateLens('DIVIDEND', base)
    expect(r).toMatchObject({ passed: 5, known: 5, total: 5, fit: 'STRONG' })
    expect(by(r.checks, 'DIV_YIELD').value).toBe(3.26)
    expect(by(r.checks, 'DIV_YEARS_PAID')).toMatchObject({ value: 5, threshold: 5 })
    expect(by(r.checks, 'DIV_PAYOUT').value).toBe(30)
    expect(by(r.checks, 'DIV_FCF_COVER').value).toBe(2.86)
    // skipped the year before last
    const gap = evaluateLens('DIVIDEND', { ...base, dividends: yearly(6, 5).filter((_, k) => k !== 2) })
    expect(by(gap.checks, 'DIV_YEARS_PAID')).toMatchObject({ value: 4, state: 'FAIL' })
    const cut = evaluateLens('DIVIDEND', { ...base, dividends: [{ xdDate: addDays(TODAY, -30), amount: 3 }, { xdDate: addDays(TODAY, -395), amount: 6 }] })
    expect(by(cut.checks, 'DIV_NOT_CUT')).toMatchObject({ value: -50, state: 'FAIL' })
  })

  it('dividend: short history is unknown unless a year was already missed; ETFs skip the statement checks', () => {
    const young = { ...base, historyStart: addDays(TODAY, -365 * 2 - 10), dividends: yearly(6, 2) }
    expect(by(evaluateLens('DIVIDEND', young).checks, 'DIV_YEARS_PAID')).toMatchObject({ state: 'UNKNOWN', value: null })
    expect(by(evaluateLens('DIVIDEND', { ...young, dividends: yearly(6, 1) }).checks, 'DIV_YEARS_PAID')).toMatchObject({ state: 'FAIL', value: 1 })
    const fresh = evaluateLens('DIVIDEND', { ...base, historyStart: null, dividends: [], bars: [] })
    expect(states(fresh.checks)).toMatchObject({ DIV_YIELD: 'UNKNOWN', DIV_YEARS_PAID: 'UNKNOWN', DIV_NOT_CUT: 'UNKNOWN' })
    // a non-payer is a weak fit, not "not enough data"
    const none = evaluateLens('DIVIDEND', { ...base, dividends: [], fundamentals: { ...strong, annual: { ...strong.annual, dividendsPaid: [] } } })
    expect(none).toMatchObject({ fit: 'WEAK', passed: 0, known: 2 })
    expect(by(none.checks, 'DIV_YIELD')).toMatchObject({ value: 0, state: 'FAIL' })
    expect(by(none.checks, 'DIV_YIELD').detail?.th).toContain('ไม่มีปันผล')
    expect(fresh.fit).toBe('NO_DATA')
    const etf = evaluateLens('DIVIDEND', { ...base, assetClass: 'ETF', fundamentals: null })
    expect(etf.checks.map((c) => c.code)).toEqual(['DIV_YIELD', 'DIV_YEARS_PAID', 'DIV_NOT_CUT'])
    const payer = evaluateLens('DIVIDEND', { ...base, fundamentals: { ...strong, annual: { ...strong.annual, freeCashFlow: [], netIncome: pts(['2025-12-31', -1]) } } })
    expect(by(payer.checks, 'DIV_PAYOUT').state).toBe('UNKNOWN')
    expect(by(payer.checks, 'DIV_FCF_COVER').detail?.th).toContain('ไม่มีข้อมูลกระแสเงินสดอิสระ')
  })

  it('CANSLIM: seven letters, proxies are marked, "I" is left to Claude', () => {
    const zig = series((i) => 100 + i * 0.2 + (i % 2 ? 0.5 : 0), (i) => (i % 2 ? 300 : 100))
    const r = evaluateLens('CANSLIM', { ...base, bars: zig })
    expect(r.checks.map((c) => c.code)).toEqual(['CANSLIM_C', 'CANSLIM_A', 'CANSLIM_N', 'CANSLIM_S', 'CANSLIM_L', 'CANSLIM_I', 'CANSLIM_M'])
    expect(by(r.checks, 'CANSLIM_C')).toMatchObject({ value: 33.33, state: 'PASS', proxy: true })
    expect(by(r.checks, 'CANSLIM_C').detail?.th).toContain('แทน EPS')
    expect(by(r.checks, 'CANSLIM_A')).toMatchObject({ value: 32.64, state: 'PASS', proxy: true })
    expect(by(r.checks, 'CANSLIM_S')).toMatchObject({ value: 3, state: 'PASS' })
    expect(by(r.checks, 'CANSLIM_I')).toMatchObject({ state: 'UNKNOWN', value: null })
    expect(by(r.checks, 'CANSLIM_I').detail?.th).toContain('Claude')
    expect(by(r.checks, 'CANSLIM_M').state).toBe('PASS')
    expect(r).toMatchObject({ passed: 6, known: 6, total: 7, fit: 'STRONG' })

    const cold = evaluateLens('CANSLIM', { ...base, regime: 'CAUTION', rsPercentile: 40, fundamentals: null })
    expect(states(cold.checks)).toMatchObject({ CANSLIM_C: 'UNKNOWN', CANSLIM_S: 'UNKNOWN', CANSLIM_L: 'FAIL', CANSLIM_M: 'FAIL', CANSLIM_N: 'PASS' })
    expect(by(evaluateLens('CANSLIM', { ...base, regime: null }).checks, 'CANSLIM_M').state).toBe('UNKNOWN')
    expect(by(evaluateLens('CANSLIM', { ...base, regime: 'NO_DATA' }).checks, 'CANSLIM_M').state).toBe('UNKNOWN')
  })

  it('fit counts known checks only', () => {
    const mk = (states: LensCheck['state'][]) =>
      summarise('VALUE', states.map((state, i) => ({ ...by(evaluateLens('VALUE', base).checks, 'VAL_PE'), code: `C${i}`, state })))
    expect(mk(['PASS', 'PASS', 'PASS', 'FAIL']).fit).toBe('STRONG')
    expect(mk(['PASS', 'PASS', 'FAIL', 'FAIL']).fit).toBe('PARTIAL')
    expect(mk(['PASS', 'FAIL', 'FAIL', 'FAIL']).fit).toBe('WEAK')
    expect(mk(['PASS', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN']).fit).toBe('NO_DATA')
    expect(mk(['PASS', 'PASS', 'UNKNOWN', 'UNKNOWN'])).toMatchObject({ fit: 'STRONG', passed: 2, known: 2, total: 4 })
  })

  it('evaluateLenses returns only the lenses that apply', () => {
    expect(evaluateLenses(base).map((r) => r.lens)).toEqual([...LENSES])
    expect(evaluateLenses({ ...base, assetClass: 'ETF' }).map((r) => r.lens)).toEqual(['MOMENTUM', 'DIVIDEND'])
    expect(evaluateLenses({ ...base, assetClass: 'FUND_EQUITY', market: 'TH_FUND' })).toEqual([])
  })

  it('states facts only — no check ever tells the owner to trade', () => {
    const texts = [...evaluateLenses(base), ...evaluateLenses({ ...base, fundamentals: null, bars: [], indexBars: [], rsPercentile: null })]
      .flatMap((r) => r.checks)
      .concat(marketRegime({ market: 'US', indexSymbol: '^GSPC', today: TODAY, indexBars: rising }).checks)
      .flatMap((c) => [c.label.th, c.label.en, c.detail?.th ?? '', c.detail?.en ?? ''])
    expect(texts.length).toBeGreaterThan(100)
    for (const t of texts) expect(t).not.toMatch(/ซื้อ|ขาย|\bbuy\b|\bsell\b/i)
  })
})

describe('IDEA-04 market regime', () => {
  const us = { market: 'US' as const, indexSymbol: '^GSPC', today: TODAY }

  it('uptrend: above the 200-day and 10-month averages, near the high', () => {
    const r = marketRegime({ ...us, indexBars: rising, vix: { date: TODAY, close: 14 }, breadth: { above: 6, total: 8 } })
    expect(r).toMatchObject({ state: 'UPTREND', asOf: TODAY, passed: 5, known: 5 })
    expect(r.checks.map((c) => c.code)).toEqual(['REG_ABOVE_SMA200', 'REG_ABOVE_10M', 'REG_DRAWDOWN', 'REG_VIX', 'REG_BREADTH'])
    expect(by(r.checks, 'REG_BREADTH').value).toBe(75)
  })

  it('downtrend: below both averages', () => {
    const r = marketRegime({ ...us, indexBars: falling, vix: { date: TODAY, close: 34 }, breadth: { above: 1, total: 8 } })
    expect(r.state).toBe('DOWNTREND')
    expect(r.passed).toBe(0)
    expect(by(r.checks, 'REG_VIX')).toMatchObject({ state: 'FAIL', value: 34, unit: 'pts' })
  })

  it('caution: mixed signals — above the long average but well off the high', () => {
    // long climb, then a 15 % drop in the last three weeks: still above the 200-day average
    const dip = series((i) => (i < DAYS - 20 ? 100 + i * 0.5 : (100 + (DAYS - 20) * 0.5) * 0.85))
    const r = marketRegime({ ...us, indexBars: dip })
    expect(by(r.checks, 'REG_ABOVE_SMA200').state).toBe('PASS')
    expect(by(r.checks, 'REG_DRAWDOWN').state).toBe('FAIL')
    expect(r.state).toBe('CAUTION')
  })

  it('Thai market has no VIX check; short history and a small list are unknown', () => {
    const r = marketRegime({ market: 'TH', indexSymbol: 'TDEX.BK', today: TODAY, indexBars: rising.slice(-100), breadth: { above: 2, total: 3 } })
    expect(r.checks.map((c) => c.code)).toEqual(['REG_ABOVE_SMA200', 'REG_ABOVE_10M', 'REG_DRAWDOWN', 'REG_BREADTH'])
    expect(r).toMatchObject({ state: 'NO_DATA', known: 0 })
    expect(marketRegime({ ...us, indexBars: [] })).toMatchObject({ state: 'NO_DATA', asOf: null })
    expect(by(marketRegime({ ...us, indexBars: rising }).checks, 'REG_VIX').state).toBe('UNKNOWN')
  })

  it('10-month average uses the last close of each calendar month', () => {
    expect(monthEndAverage(rising.slice(-100))).toBeNull()
    const avg = monthEndAverage(rising)!
    expect(avg).toBeGreaterThan(130)
    expect(avg).toBeLessThan(rising.at(-1)!.close)
  })
})
