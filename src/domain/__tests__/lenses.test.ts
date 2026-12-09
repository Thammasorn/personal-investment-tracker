import { describe, expect, it } from 'vitest'
import { addDays, type ISODate } from '../dates'
import { DEFAULT_LENS_THRESHOLDS } from '../defaults'
import { EMPTY_FUNDAMENTALS, type FiscalPoint, type Fundamentals } from '../fundamentals'
import {
  LENSES,
  applicableLenses,
  betaVs,
  evaluateLens,
  evaluateLenses,
  marketRegime,
  maxDrawdownPct,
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
  volatilityPct,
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
    ...EMPTY_FUNDAMENTALS.annual,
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

/** `strong` with the balance-sheet lines the quality and F-Score lenses read. */
const rich: Fundamentals = {
  ...strong,
  annual: {
    ...strong.annual,
    operatingCashFlow: pts(['2024-12-31', 50], ['2025-12-31', 80]),
    totalAssets: pts(['2022-12-31', 400], ['2023-12-31', 440], ['2024-12-31', 500], ['2025-12-31', 560]),
    currentAssets: pts(['2024-12-31', 150], ['2025-12-31', 180]),
    currentLiabilities: pts(['2024-12-31', 100], ['2025-12-31', 110]),
    grossProfit: pts(['2024-12-31', 172], ['2025-12-31', 218.4]),
    longTermDebt: pts(['2024-12-31', 100], ['2025-12-31', 90]),
    ebit: pts(['2025-12-31', 95]),
    shares: pts(['2024-12-31', 10], ['2025-12-31', 10]),
  },
}
/** A market that goes up 1 % and gives it back, day after day — and a stock that moves `k` times as much. */
const swing = (k: number) => series((i) => 100 * (i % 2 ? 1 + 0.01 * k : 1))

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
    expect(applicableLenses('EQUITY', 'SET')).toHaveLength(9)
    expect(applicableLenses('ETF', 'US')).toEqual(['MOMENTUM', 'DIVIDEND', 'LOW_VOL'])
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
    // the same amount every year: paid, covered, not cut — but not raised
    expect(r).toMatchObject({ passed: 5, known: 6, total: 6, fit: 'STRONG' })
    expect(by(r.checks, 'DIV_GROWTH_STREAK')).toMatchObject({ value: 0, threshold: 3, state: 'FAIL' })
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
    expect(none).toMatchObject({ fit: 'WEAK', passed: 0, known: 3 })
    expect(by(none.checks, 'DIV_YIELD')).toMatchObject({ value: 0, state: 'FAIL' })
    expect(by(none.checks, 'DIV_YIELD').detail?.th).toContain('ไม่มีปันผล')
    expect(fresh.fit).toBe('NO_DATA')
    const etf = evaluateLens('DIVIDEND', { ...base, assetClass: 'ETF', fundamentals: null })
    expect(etf.checks.map((c) => c.code)).toEqual(['DIV_YIELD', 'DIV_YEARS_PAID', 'DIV_NOT_CUT', 'DIV_GROWTH_STREAK'])
    const payer = evaluateLens('DIVIDEND', { ...base, fundamentals: { ...strong, annual: { ...strong.annual, freeCashFlow: [], netIncome: pts(['2025-12-31', -1]) } } })
    expect(by(payer.checks, 'DIV_PAYOUT').state).toBe('UNKNOWN')
    expect(by(payer.checks, 'DIV_FCF_COVER').detail?.th).toContain('ไม่มีข้อมูลกระแสเงินสดอิสระ')
  })

  it('dividend: a run of yearly increases is counted, and unknown when the history is too short to show it', () => {
    const raised = [6, 5, 4, 3, 3].map((amount, k) => ({ xdDate: addDays(TODAY, -30 - 365 * k), amount }))
    expect(by(evaluateLens('DIVIDEND', { ...base, dividends: raised }).checks, 'DIV_GROWTH_STREAK')).toMatchObject({ value: 3, state: 'PASS' })
    // two years of history can show at most one increase — not enough to say "three in a row"
    const young = { ...base, historyStart: addDays(TODAY, -365 * 2 - 10), dividends: raised.slice(0, 2) }
    expect(by(evaluateLens('DIVIDEND', young).checks, 'DIV_GROWTH_STREAK')).toMatchObject({ state: 'UNKNOWN', value: null })
    // …but a streak that already broke inside those years is a fact
    const broke = { ...young, dividends: [...raised.slice(0, 2)].reverse().map((d, k) => ({ ...d, xdDate: addDays(TODAY, -30 - 365 * k) })) }
    expect(by(evaluateLens('DIVIDEND', broke).checks, 'DIV_GROWTH_STREAK')).toMatchObject({ state: 'FAIL', value: 0 })
  })

  it('QUALITY: profitable, steady, cash-backed, lightly indebted, not diluting', () => {
    const r = evaluateLens('QUALITY', { ...base, fundamentals: rich })
    expect(r.checks.map((c) => c.code)).toEqual([
      'QUA_GROSS_PROFITABILITY',
      'QUA_ROE',
      'QUA_ROCE',
      'QUA_PROFIT_EVERY_YEAR',
      'QUA_EARNINGS_STABLE',
      'QUA_CASH_CONVERSION',
      'QUA_DEBT_EQUITY',
      'QUA_NO_DILUTION',
    ])
    expect(r).toMatchObject({ passed: 8, known: 8, total: 8, fit: 'STRONG' })
    expect(by(r.checks, 'QUA_GROSS_PROFITABILITY')).toMatchObject({ value: 39, asOf: '2025-12-31' }) // 218.4 / 560
    expect(by(r.checks, 'QUA_ROE').value).toBe(35) // 70 / avg(220, 180)
    expect(by(r.checks, 'QUA_ROCE').value).toBe(21.11) // 95 / (560 − 110)
    expect(by(r.checks, 'QUA_EARNINGS_STABLE').value).toBe(30) // the slowest of +33 %, +30 %, +35 %
    expect(by(r.checks, 'QUA_CASH_CONVERSION').value).toBe(1.14) // 80 / 70
    expect(by(r.checks, 'QUA_DEBT_EQUITY')).toMatchObject({ value: 0.5, state: 'PASS' })
    expect(by(r.checks, 'QUA_NO_DILUTION')).toMatchObject({ value: 0, state: 'PASS' })

    const shaky = evaluateLens('QUALITY', {
      ...base,
      fundamentals: {
        ...rich,
        annual: {
          ...rich.annual,
          netIncome: pts(['2022-12-31', 30], ['2023-12-31', -5], ['2024-12-31', 60], ['2025-12-31', 40]),
          operatingCashFlow: pts(['2025-12-31', 20]),
          shares: pts(['2024-12-31', 10], ['2025-12-31', 11]),
        },
      },
    })
    expect(states(shaky.checks)).toMatchObject({ QUA_PROFIT_EVERY_YEAR: 'FAIL', QUA_EARNINGS_STABLE: 'FAIL', QUA_CASH_CONVERSION: 'FAIL', QUA_NO_DILUTION: 'FAIL' })
    // the worst year is the one that turned a profit of 30 into a loss of 5
    expect(by(shaky.checks, 'QUA_EARNINGS_STABLE').value).toBe(-116.67)
    expect(by(shaky.checks, 'QUA_NO_DILUTION').value).toBe(10)

    // banks: no gross profit, EBIT, cash-flow or debt reading — the rest still says something
    const bank = evaluateLens('QUALITY', { ...base, fundamentals: rich, sector: 'Financial Services' })
    expect(states(bank.checks)).toMatchObject({ QUA_GROSS_PROFITABILITY: 'UNKNOWN', QUA_ROCE: 'UNKNOWN', QUA_CASH_CONVERSION: 'UNKNOWN', QUA_DEBT_EQUITY: 'UNKNOWN', QUA_ROE: 'PASS' })
    expect(by(bank.checks, 'QUA_ROCE').detail?.th).toContain('ธนาคาร')
    expect(bank).toMatchObject({ known: 4, fit: 'STRONG' })
    // statements from before the balance-sheet lines were stored: unknown, not failed
    const old = evaluateLens('QUALITY', base)
    expect(states(old.checks)).toMatchObject({ QUA_GROSS_PROFITABILITY: 'UNKNOWN', QUA_ROCE: 'UNKNOWN', QUA_NO_DILUTION: 'UNKNOWN', QUA_ROE: 'PASS' })
    expect(evaluateLens('QUALITY', { ...base, fundamentals: null }).fit).toBe('NO_DATA')
  })

  it('GARP: growth in a sane range, Lynch\'s dividend-adjusted PEG, the latest quarter and debt', () => {
    const r = evaluateLens('GARP', { ...base, fundamentals: rich })
    expect(r.checks.map((c) => c.code)).toEqual(['GARP_GROWTH', 'GARP_GROWTH_LASTING', 'GARP_PEG', 'GARP_QUARTER', 'GARP_DEBT_EQUITY'])
    expect(r).toMatchObject({ passed: 5, known: 5, fit: 'STRONG' })
    // two years of share counts are not enough for a growth rate → net income stands in, and says so
    expect(by(r.checks, 'GARP_GROWTH')).toMatchObject({ value: 32.64, proxy: true })
    expect(by(r.checks, 'GARP_GROWTH').label.th).toContain('(3 ปี)')
    // P/E 24.51 (price 183.8 × 10 shares ÷ 75 earned in the last four quarters) ÷ (32.64 % growth + 3.26 % yield)
    expect(by(r.checks, 'GARP_PEG')).toMatchObject({ value: 0.68, threshold: 1, state: 'PASS', proxy: true })
    expect(by(r.checks, 'GARP_QUARTER').value).toBe(33.33)

    // with a share count for every year the growth is per share: buybacks lift it
    const perShare = { ...rich, annual: { ...rich.annual, shares: pts(['2022-12-31', 12], ['2023-12-31', 12], ['2024-12-31', 11], ['2025-12-31', 10]) } }
    expect(by(evaluateLens('GARP', { ...base, fundamentals: perShare }).checks, 'GARP_GROWTH')).toMatchObject({ value: 40.95, proxy: false })

    // growing too fast to last, and an expensive price for slow growth
    const rocket = { ...rich, annual: { ...rich.annual, netIncome: pts(['2022-12-31', 10], ['2023-12-31', 20], ['2024-12-31', 40], ['2025-12-31', 80]) } }
    expect(by(evaluateLens('GARP', { ...base, fundamentals: rocket }).checks, 'GARP_GROWTH_LASTING')).toMatchObject({ value: 100, state: 'FAIL' })
    const slow = { ...rich, annual: { ...rich.annual, netIncome: pts(['2022-12-31', 64], ['2023-12-31', 66], ['2024-12-31', 68], ['2025-12-31', 70]) } }
    const pricey = evaluateLens('GARP', { ...base, dividends: [], fundamentals: slow })
    expect(by(pricey.checks, 'GARP_GROWTH')).toMatchObject({ value: 3.03, state: 'FAIL' })
    expect(by(pricey.checks, 'GARP_PEG')).toMatchObject({ value: 8.09, state: 'FAIL' }) // 24.51 ÷ 3.03
    // shrinking earnings: there is no PEG to speak of
    const shrinking = { ...rich, annual: { ...rich.annual, netIncome: pts(['2022-12-31', 90], ['2023-12-31', 80], ['2024-12-31', 75], ['2025-12-31', 70]) } }
    const none = by(evaluateLens('GARP', { ...base, dividends: [], fundamentals: shrinking }).checks, 'GARP_PEG')
    expect(none.state).toBe('UNKNOWN')
    expect(none.detail?.th).toContain('กำไรไม่โต')
  })

  it('FSCORE: Piotroski\'s nine signals from two years of statements', () => {
    const r = evaluateLens('FSCORE', { ...base, fundamentals: rich })
    expect(r.checks.map((c) => c.code)).toEqual([
      'FS_ROA',
      'FS_CFO',
      'FS_ROA_UP',
      'FS_ACCRUAL',
      'FS_LEVERAGE_DOWN',
      'FS_LIQUIDITY_UP',
      'FS_NO_NEW_SHARES',
      'FS_MARGIN_UP',
      'FS_TURNOVER_UP',
    ])
    expect(r).toMatchObject({ passed: 9, known: 9, total: 9, fit: 'STRONG' })
    expect(by(r.checks, 'FS_ROA')).toMatchObject({ value: 14, asOf: '2025-12-31' }) // 70 / opening assets 500
    expect(by(r.checks, 'FS_CFO').value).toBe(16) // 80 / 500
    expect(by(r.checks, 'FS_ROA_UP').value).toBe(2.18) // 14 % − 52 / 440
    expect(by(r.checks, 'FS_ACCRUAL').value).toBe(2)
    expect(by(r.checks, 'FS_LEVERAGE_DOWN').value).toBe(-4.3) // 90 / 530 − 100 / 470
    expect(by(r.checks, 'FS_LIQUIDITY_UP').value).toBe(0.14) // 180 / 110 − 150 / 100
    expect(by(r.checks, 'FS_MARGIN_UP').value).toBe(2) // 42 % − 40 %
    expect(by(r.checks, 'FS_TURNOVER_UP').value).toBe(0.06) // 520 / 500 − 430 / 440

    const weak = evaluateLens('FSCORE', {
      ...base,
      fundamentals: {
        ...rich,
        annual: {
          ...rich.annual,
          netIncome: pts(['2022-12-31', 30], ['2023-12-31', 40], ['2024-12-31', 52], ['2025-12-31', -10]),
          operatingCashFlow: pts(['2024-12-31', 50], ['2025-12-31', -20]),
          longTermDebt: pts(['2024-12-31', 100], ['2025-12-31', 160]),
          currentAssets: pts(['2024-12-31', 150], ['2025-12-31', 120]),
          grossProfit: pts(['2024-12-31', 172], ['2025-12-31', 150]),
          shares: pts(['2024-12-31', 10], ['2025-12-31', 12]),
          revenue: pts(['2022-12-31', 300], ['2023-12-31', 360], ['2024-12-31', 430], ['2025-12-31', 420]),
        },
      },
    })
    expect(weak).toMatchObject({ passed: 0, known: 9, fit: 'WEAK' })
    // the original paper leaves banks aside — every signal is unknown there, with the reason
    const bank = evaluateLens('FSCORE', { ...base, fundamentals: rich, sector: 'Banks—Regional' })
    expect(bank).toMatchObject({ known: 0, fit: 'NO_DATA' })
    expect(bank.checks.every((c) => c.detail?.th.includes('ธนาคาร'))).toBe(true)
    // a debt-free company has no leverage to reduce: that one signal is unknown, the rest stand
    const debtFree = evaluateLens('FSCORE', { ...base, fundamentals: { ...rich, annual: { ...rich.annual, longTermDebt: [] } } })
    expect(by(debtFree.checks, 'FS_LEVERAGE_DOWN').state).toBe('UNKNOWN')
    expect(debtFree).toMatchObject({ passed: 8, known: 8 })
    expect(evaluateLens('FSCORE', base).fit).toBe('NO_DATA')
  })

  it('LOW_VOL: volatility and beta against the index, the deepest fall, and the calm rank', () => {
    const calm = evaluateLens('LOW_VOL', { ...base, bars: swing(0.5), indexBars: swing(1), calmPercentile: 90 })
    expect(calm.checks.map((c) => c.code)).toEqual(['LV_VOL_VS_INDEX', 'LV_BETA', 'LV_DRAWDOWN', 'LV_CALM_RANK'])
    expect(calm).toMatchObject({ passed: 4, known: 4, fit: 'STRONG' })
    expect(by(calm.checks, 'LV_VOL_VS_INDEX')).toMatchObject({ value: 0.5, threshold: 1.25 })
    expect(by(calm.checks, 'LV_VOL_VS_INDEX').detail?.th).toMatch(/ตัวนี้ .*% ต่อปี · ดัชนี .*%/)
    expect(by(calm.checks, 'LV_BETA').value).toBe(0.5)
    expect(by(calm.checks, 'LV_DRAWDOWN').value).toBe(-0.5)

    const wild = evaluateLens('LOW_VOL', { ...base, bars: swing(3), indexBars: swing(1), calmPercentile: 10 })
    expect(states(wild.checks)).toMatchObject({ LV_VOL_VS_INDEX: 'FAIL', LV_BETA: 'FAIL', LV_DRAWDOWN: 'PASS', LV_CALM_RANK: 'FAIL' })
    expect(by(wild.checks, 'LV_BETA').value).toBeGreaterThan(2.9)
    expect(by(evaluateLens('LOW_VOL', { ...base, bars: falling, indexBars: swing(1) }).checks, 'LV_DRAWDOWN')).toMatchObject({ value: -59.58, state: 'FAIL' })

    // ETFs get this lens too; without an index or a big enough list the relative checks are unknown
    const alone = evaluateLens('LOW_VOL', { ...base, assetClass: 'ETF', bars: swing(1), indexBars: [], calmPercentile: null })
    expect(states(alone.checks)).toMatchObject({ LV_VOL_VS_INDEX: 'UNKNOWN', LV_BETA: 'UNKNOWN', LV_DRAWDOWN: 'PASS', LV_CALM_RANK: 'UNKNOWN' })
    expect(alone.fit).toBe('NO_DATA')
    const young = evaluateLens('LOW_VOL', { ...base, bars: swing(1).slice(-60), indexBars: swing(1) })
    expect(young.checks.every((c) => c.state === 'UNKNOWN')).toBe(true)
  })

  it('risk measures: yearly volatility, beta on shared days, deepest fall within a year', () => {
    // ±1 % every day ≈ 1 % daily standard deviation → about 15.8 % a year
    expect(volatilityPct(swing(1), TODAY)).toBeCloseTo(15.8, 0)
    expect(volatilityPct(flat, TODAY)).toBe(0)
    expect(volatilityPct(swing(1).slice(-100), TODAY)).toBeNull()
    expect(betaVs(swing(2), swing(1), TODAY)).toBeCloseTo(2, 1)
    expect(betaVs(swing(1), flat, TODAY)).toBeNull() // an index that never moves explains nothing
    // only days both traded count — every other index day missing still leaves enough pairs
    expect(betaVs(swing(1), swing(1).filter((_, i) => i % 3 !== 0), TODAY)).not.toBeNull()
    expect(betaVs(swing(1), swing(1).slice(-50), TODAY)).toBeNull()
    expect(maxDrawdownPct(rising, TODAY)).toBe(0)
    expect(maxDrawdownPct(swing(1).slice(-200), TODAY)).toBeNull()
    // a fall and a partial recovery: the depth is measured from the peak before it
    const dip = series((i) => (i < 300 ? 100 : i < 350 ? 70 : 90))
    expect(maxDrawdownPct(dip, TODAY)).toBe(-30)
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
    expect(evaluateLenses({ ...base, assetClass: 'ETF' }).map((r) => r.lens)).toEqual(['MOMENTUM', 'DIVIDEND', 'LOW_VOL'])
    expect(evaluateLenses({ ...base, assetClass: 'FUND_EQUITY', market: 'TH_FUND' })).toEqual([])
  })

  it('states facts only — no check ever tells the owner to trade', () => {
    const texts = [
      ...evaluateLenses(base),
      ...evaluateLenses({ ...base, fundamentals: rich, sector: 'Financial Services' }),
      ...evaluateLenses({ ...base, fundamentals: null, bars: [], indexBars: [], rsPercentile: null }),
    ]
      .flatMap((r) => r.checks)
      .concat(marketRegime({ market: 'US', indexSymbol: '^GSPC', today: TODAY, indexBars: rising }).checks)
      .flatMap((c) => [c.label.th, c.label.en, c.detail?.th ?? '', c.detail?.en ?? ''])
    expect(texts.length).toBeGreaterThan(300)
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
