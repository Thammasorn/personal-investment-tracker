import { describe, expect, it } from 'vitest'
import {
  EMPTY_FUNDAMENTALS,
  multiplesAt,
  normaliseFundamentals,
  perShare,
  ttmSum,
  annualAsOf,
  cagrPct,
  cashConversion,
  debtToEquity,
  fScoreFacts,
  fcfCover,
  fcfYieldPct,
  grossProfitabilityPct,
  growthPct,
  hasCurrentShape,
  hasFundamentals,
  pegRatio,
  profitableYears,
  rocePct,
  shareChangePct,
  worstYearlyChangePct,
  isStale,
  latest,
  netMarginPct,
  payoutPct,
  quarterAsOf,
  roePct,
  valueAt,
  yearBefore,
  yoyPct,
  type FiscalPoint,
  type Fundamentals,
} from '../fundamentals'

const pts = (...rows: [string, number][]): FiscalPoint[] => rows.map(([asOf, value]) => ({ asOf, value }))

/** A September fiscal year, like Apple's — nothing may assume December. */
const f: Fundamentals = {
  currency: 'USD',
  annual: {
    ...EMPTY_FUNDAMENTALS.annual,
    revenue: pts(['2022-09-24', 300], ['2023-09-30', 330], ['2024-09-28', 363], ['2025-09-27', 400]),
    netIncome: pts(['2022-09-24', 60], ['2023-09-30', 66], ['2024-09-28', 70], ['2025-09-27', 88]),
    equity: pts(['2022-09-24', 200], ['2023-09-30', 220], ['2024-09-28', 240], ['2025-09-27', 200]),
    totalDebt: pts(['2024-09-28', 120], ['2025-09-27', 100]),
    freeCashFlow: pts(['2024-09-28', 60], ['2025-09-27', 80]),
    operatingCashFlow: pts(['2025-09-27', 95]),
    dividendsPaid: pts(['2024-09-28', 20], ['2025-09-27', 22]),
    shares: pts(['2024-09-28', 11], ['2025-09-27', 10]),
  },
  quarterly: {
    revenue: pts(['2025-03-29', 95], ['2025-06-28', 98], ['2025-09-27', 102], ['2025-12-27', 125]),
    equity: pts(['2025-12-27', 210]),
    shares: pts(['2024-12-28', 11], ['2025-09-27', 10], ['2025-12-27', 10]),
    netIncome: pts(['2024-12-28', 20], ['2025-03-29', 21], ['2025-06-28', 22], ['2025-09-27', 25], ['2025-12-27', 26]),
    operatingIncome: pts(['2025-12-27', 30]),
    pe: pts(['2025-06-28', 30], ['2025-09-27', 32], ['2025-12-27', 28]),
    pb: pts(['2025-12-27', 8]),
    ps: pts(['2025-12-27', 5]),
  },
  ttmNetIncome: { asOf: '2025-12-27', value: 94 },
}

describe('IDEA-02 fundamentals ratios', () => {
  it('finds the year-ago period by date — 52/53-week and non-December years', () => {
    const last = latest(f.annual.revenue)
    expect(yearBefore(f.annual.revenue, last)).toEqual({ asOf: '2024-09-28', value: 363 })
    expect(yearBefore(f.quarterly.netIncome, latest(f.quarterly.netIncome))?.asOf).toBe('2024-12-28')
    // a gap in the series → no comparison rather than the wrong year
    expect(yearBefore(pts(['2022-12-31', 1], ['2025-12-31', 2]), { asOf: '2025-12-31', value: 2 })).toBeNull()
    expect(yearBefore(f.annual.revenue, null)).toBeNull()
    expect(valueAt(f.annual.equity, last)).toBe(200)
    expect(valueAt(f.annual.equity, null)).toBeNull()
    expect(valueAt(f.annual.totalDebt, { asOf: '2020-01-01', value: 1 })).toBeNull()
  })

  it('growth is a % only from a positive base', () => {
    expect(growthPct(110, 100)).toBe(10)
    expect(growthPct(50, 100)).toBe(-50)
    expect(growthPct(50, 0)).toBeNull()
    expect(growthPct(50, -10)).toBeNull()
    expect(growthPct(null, 10)).toBeNull()
    expect(growthPct(10, undefined)).toBeNull()
    expect(yoyPct(f.annual.revenue)).toBe(10.19)
    expect(yoyPct(f.quarterly.netIncome)).toBe(30)
    expect(yoyPct(pts(['2024-12-31', -5], ['2025-12-31', 10]))).toBeNull()
    expect(yoyPct([])).toBeNull()
  })

  it('compound growth needs two years and positive ends', () => {
    expect(cagrPct(f.annual.revenue)).toEqual({ pct: 10.06, years: 3 })
    expect(cagrPct(pts(['2024-12-31', 100], ['2025-12-31', 120]))).toBeNull()
    expect(cagrPct(pts(['2024-12-31', 100], ['2025-12-31', 120]), 1)).toEqual({ pct: 20, years: 1 })
    expect(cagrPct(pts(['2022-12-31', -1], ['2025-12-31', 120]))).toBeNull()
    expect(cagrPct(pts(['2022-12-31', 10], ['2025-12-31', -1]))).toBeNull()
    expect(cagrPct([])).toBeNull()
  })

  it('ROE uses average equity and is unknown on negative equity', () => {
    expect(roePct(f)).toBe(40) // 88 ÷ ((200 + 240) / 2)
    const oneYear = { ...f, annual: { ...f.annual, equity: pts(['2025-09-27', 200]) } }
    expect(roePct(oneYear)).toBe(44)
    const negative = { ...f, annual: { ...f.annual, equity: pts(['2025-09-27', -50]) } }
    expect(roePct(negative)).toBeNull()
    expect(debtToEquity(negative)).toBeNull()
    expect(roePct(EMPTY_FUNDAMENTALS)).toBeNull()
  })

  it('debt, margin, payout and cash cover', () => {
    expect(debtToEquity(f)).toBe(0.5)
    expect(debtToEquity(EMPTY_FUNDAMENTALS)).toBeNull()
    expect(netMarginPct(f)).toBe(22)
    expect(netMarginPct(f, 1)).toBe(19.28)
    expect(netMarginPct(f, 9)).toBeNull()
    expect(netMarginPct({ ...f, annual: { ...f.annual, revenue: [] } })).toBeNull()
    expect(payoutPct(f)).toBe(25)
    expect(fcfCover(f)).toBe(3.64)
    const loss = { ...f, annual: { ...f.annual, netIncome: pts(['2025-09-27', -10]) } }
    expect(payoutPct(loss)).toBeNull()
    expect(payoutPct(EMPTY_FUNDAMENTALS)).toBeNull()
    expect(fcfCover({ ...f, annual: { ...f.annual, dividendsPaid: pts(['2025-09-27', 0]) } })).toBeNull()
    expect(fcfCover({ ...f, annual: { ...f.annual, freeCashFlow: [] } })).toBeNull()
  })

  it('free-cash-flow yield is unit-less: FCF margin ÷ P/S', () => {
    expect(fcfYieldPct(f, 5)).toBe(4) // (80 ÷ 400) ÷ 5
    expect(fcfYieldPct(f, null)).toBeNull()
    expect(fcfYieldPct(f, 0)).toBeNull()
    expect(fcfYieldPct(EMPTY_FUNDAMENTALS, 5)).toBeNull()
  })

  it('trailing twelve months = four consecutive quarters, nothing else', () => {
    expect(ttmSum(f.quarterly.netIncome)).toEqual({ asOf: '2025-12-27', value: 94 })
    expect(ttmSum(f.quarterly.revenue)).toEqual({ asOf: '2025-12-27', value: 420 })
    expect(ttmSum(f.quarterly.netIncome.slice(0, 3))).toBeNull()
    // a missing quarter in between → not a year
    expect(ttmSum(pts(['2024-12-31', 1], ['2025-06-30', 1], ['2025-09-30', 1], ['2025-12-31', 1]))).toBeNull()
    // a 16-week fourth quarter (Costco) still counts
    expect(ttmSum(pts(['2025-11-30', 2], ['2026-02-28', 2], ['2026-05-31', 2], ['2026-08-31', 3]))?.value).toBe(9)
  })

  it('per-share figures use the share count of the same period end', () => {
    expect(perShare(f.annual.netIncome, f.annual.shares)).toEqual([
      { asOf: '2024-09-28', value: 70 / 11 },
      { asOf: '2025-09-27', value: 8.8 },
    ])
    // buybacks make earnings per share grow faster than net income: 26 ÷ 10 against 20 ÷ 11
    expect(yoyPct(perShare(f.quarterly.netIncome, f.quarterly.shares))).toBe(43)
    expect(perShare(f.annual.netIncome, [])).toEqual([])
    expect(perShare(f.annual.netIncome, pts(['2025-09-27', 0]))).toEqual([])
  })

  it('multiples at a price come from the share count — only in the reporting currency', () => {
    // market value 100 × 10 = 1,000 against TTM earnings 94, equity 210, TTM sales 420
    expect(multiplesAt(f, 100, 'USD')).toEqual({ pe: 10.64, pb: 4.76, ps: 2.38, asOf: '2025-12-27' })
    expect(multiplesAt(f, 100, 'THB')).toBeNull() // reports in USD, trades in THB → no mixing
    expect(multiplesAt(f, null, 'USD')).toBeNull()
    expect(multiplesAt(f, 0, 'USD')).toBeNull()
    expect(multiplesAt({ ...f, quarterly: { ...f.quarterly, shares: [] }, annual: { ...f.annual, shares: [] } }, 100, 'USD')).toBeNull()
    // no quarterly lines → the trailing figure / fiscal year stands in; a loss or negative equity gives no multiple
    const thin = { ...f, quarterly: { ...f.quarterly, netIncome: [], revenue: [], equity: [], shares: [] } }
    expect(multiplesAt(thin, 100, 'USD')).toEqual({ pe: 10.64, pb: 5, ps: 2.5, asOf: '2025-09-27' })
    const loss = { ...thin, ttmNetIncome: { asOf: '2025-12-27', value: -5 }, annual: { ...thin.annual, equity: pts(['2025-09-27', -1]) } }
    expect(multiplesAt(loss, 100, 'USD')).toMatchObject({ pe: null, pb: null, ps: 2.5 })
    expect(multiplesAt({ ...thin, ttmNetIncome: null }, 100, 'USD')?.pe).toBe(11.36)
  })

  it('rows stored before a series existed are filled in on read', () => {
    const old = { currency: 'THB', annual: { revenue: pts(['2025-12-31', 5]) }, quarterly: { pe: pts(['2025-12-31', 9]) }, ttmNetIncome: { asOf: '2025-12-31', value: 3 } }
    const n = normaliseFundamentals(old)
    expect(n.annual.revenue).toEqual(pts(['2025-12-31', 5]))
    expect(n.annual.shares).toEqual([])
    expect(n.quarterly.shares).toEqual([])
    expect(n.quarterly.pe).toHaveLength(1)
    expect(n).toMatchObject({ currency: 'THB', ttmNetIncome: { value: 3 } })
    expect(normaliseFundamentals(null)).toEqual(EMPTY_FUNDAMENTALS)
    expect(normaliseFundamentals({ ttmNetIncome: 'x', annual: { revenue: 'nope' } })).toEqual(EMPTY_FUNDAMENTALS)
  })

  /** `f` with the balance-sheet lines of the same September fiscal years. */
  const g: Fundamentals = {
    ...f,
    annual: {
      ...f.annual,
      totalAssets: pts(['2023-09-30', 500], ['2024-09-28', 550], ['2025-09-27', 600]),
      currentAssets: pts(['2024-09-28', 200], ['2025-09-27', 210]),
      currentLiabilities: pts(['2024-09-28', 160], ['2025-09-27', 150]),
      grossProfit: pts(['2024-09-28', 145.2], ['2025-09-27', 168]),
      longTermDebt: pts(['2024-09-28', 110], ['2025-09-27', 92]),
      ebit: pts(['2025-09-27', 108]),
    },
  }

  it('IDEA-01: quality ratios — gross profitability, ROCE, cash conversion, dilution, steadiness', () => {
    expect(grossProfitabilityPct(g)).toBe(28) // 168 / 600
    expect(rocePct(g)).toBe(24) // 108 / (600 − 150)
    expect(cashConversion(g)).toBe(1.08) // 95 / 88
    expect(shareChangePct(g)).toBe(-9.09) // 11 → 10
    expect(profitableYears(g)).toEqual({ years: 4, profitable: 4 })
    expect(worstYearlyChangePct(g.annual.netIncome)).toBe(6.06) // +10 %, +6.06 %, +25.71 %
    // a year that fell into a loss is the worst year; a year that starts from one has no %
    expect(worstYearlyChangePct(pts(['2023-12-31', 50], ['2024-12-31', -10], ['2025-12-31', 40]))).toBe(-120)
    expect(worstYearlyChangePct(pts(['2025-12-31', 40]))).toBeNull()
    // missing lines are unknown, never zero
    expect(grossProfitabilityPct(f)).toBeNull()
    expect(rocePct(f)).toBeNull()
    expect(rocePct({ ...g, annual: { ...g.annual, currentLiabilities: pts(['2025-09-27', 700]) } })).toBeNull()
    expect(cashConversion({ ...g, annual: { ...g.annual, netIncome: pts(['2025-09-27', -5]) } })).toBeNull()
    expect(shareChangePct(EMPTY_FUNDAMENTALS)).toBeNull()
    expect(profitableYears(EMPTY_FUNDAMENTALS)).toBeNull()
  })

  it('IDEA-01: PEG is P/E over growth plus dividend yield, and needs both to be positive', () => {
    expect(pegRatio(20, 10)).toBe(2)
    expect(pegRatio(20, 10, 5)).toBe(1.33)
    expect(pegRatio(20, -5, 10)).toBe(4)
    expect(pegRatio(20, 0)).toBeNull()
    expect(pegRatio(20, -5, 2)).toBeNull()
    expect(pegRatio(null, 10)).toBeNull()
    expect(pegRatio(-3, 10)).toBeNull()
    expect(pegRatio(20, null, 4)).toBeNull()
  })

  it('IDEA-01: F-Score figures use opening assets, average assets for leverage, and period ends found by date', () => {
    expect(fScoreFacts(g)).toEqual({
      asOf: '2025-09-27',
      roa: 16, // 88 / 550
      cfo: 17.27, // 95 / 550
      dRoa: 2, // 16 % − 70 / 500
      accrual: 1.27,
      dLeverage: -4.95, // 92 / 575 − 110 / 525
      dLiquidity: 0.15, // 210 / 150 − 200 / 160
      dShares: -9.09,
      dMargin: 2, // 42 % − 40 %
      dTurnover: 0, // 400 / 550 − 363 / 500 = 0.001
    })
    // without the balance sheet nothing is guessed
    expect(fScoreFacts(f)).toMatchObject({ asOf: '2025-09-27', roa: null, cfo: null, dRoa: null, dLeverage: null, dLiquidity: null, dMargin: null, dTurnover: null, dShares: -9.09 })
    expect(fScoreFacts(EMPTY_FUNDAMENTALS)).toBeNull()
  })

  it('IDEA-02: tells a row stored before a series was added from one in today\'s shape', () => {
    expect(hasCurrentShape(g)).toBe(true)
    expect(hasCurrentShape(EMPTY_FUNDAMENTALS)).toBe(true)
    const { totalAssets: _dropped, ...before } = g.annual
    expect(hasCurrentShape({ ...g, annual: before })).toBe(false)
    expect(hasCurrentShape(null)).toBe(false)
    expect(hasCurrentShape({ annual: {}, quarterly: {} })).toBe(false)
  })

  it('knows how old the statements are', () => {
    expect(annualAsOf(f)).toBe('2025-09-27')
    expect(quarterAsOf(f)).toBe('2025-12-27')
    expect(annualAsOf(EMPTY_FUNDAMENTALS)).toBeNull()
    expect(quarterAsOf(EMPTY_FUNDAMENTALS)).toBeNull()
    expect(hasFundamentals(f)).toBe(true)
    expect(hasFundamentals(EMPTY_FUNDAMENTALS)).toBe(false)
    expect(hasFundamentals(null)).toBe(false)
    expect(isStale(f, '2026-06-10')).toBe(false)
    expect(isStale(f, '2028-01-01')).toBe(true)
    expect(isStale(EMPTY_FUNDAMENTALS, '2026-06-10')).toBe(true)
  })
})
