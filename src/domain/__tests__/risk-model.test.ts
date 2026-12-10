import { describe, expect, it } from 'vitest'
import { addMonths, type ISODate } from '../dates'
import { DEFAULT_CMA } from '../defaults'
import {
  badYearPct,
  blendGroup,
  growthPct,
  isOverCap,
  normalizeMix,
  portfolioMoments,
  resolveCma,
  riskCapPct,
  riskGroupOf,
  shiftAssumptions,
  shiftMix,
  sleeveHistory,
  type SeriesPoint,
} from '../risk-model'

/** month-end closes growing by `r` a month, alternating ±swing */
function series(months: number, r: number, swing = 0, end: ISODate = '2026-11-30'): SeriesPoint[] {
  const out: SeriesPoint[] = []
  let v = 100
  for (let i = months; i >= 0; i--) {
    out.push({ date: addMonths(end, -i), close: v })
    v *= 1 + r + (i % 2 ? swing : -swing)
  }
  return out
}

describe('GOAL-09 (proposed): risk groups', () => {
  it.each([
    [{ assetClass: 'EQUITY', market: 'US', currency: 'USD' }, 'EQUITY_INTL'],
    [{ assetClass: 'EQUITY', market: 'SET', currency: 'THB' }, 'EQUITY_TH'],
    [{ assetClass: 'EQUITY', market: 'SET', currency: 'THB', category: 'Property Fund & REITs' }, 'OTHER'],
    [{ assetClass: 'ETF', market: 'US', currency: 'USD' }, 'EQUITY_INTL'],
    [{ assetClass: 'FUND_EQUITY', market: 'TH_FUND', currency: 'THB', category: 'Equity Large Cap' }, 'EQUITY_TH'],
    [{ assetClass: 'FUND_EQUITY', market: 'TH_FUND', currency: 'THB', category: 'Global Equity' }, 'EQUITY_INTL'],
    [{ assetClass: 'FUND_EQUITY', market: 'TH_FUND', currency: 'THB', category: 'US Equity' }, 'EQUITY_INTL'],
    [{ assetClass: 'FUND_EQUITY', market: 'TH_FUND', currency: 'THB', category: 'Commodities Precious Metals' }, 'OTHER'],
    [{ assetClass: 'FUND_MIXED', market: 'TH_FUND', currency: 'THB' }, 'MIXED'],
    [{ assetClass: 'FUND_FIXED_INCOME', market: 'TH_FUND', currency: 'THB' }, 'BOND'],
    [{ assetClass: 'FUND_SHORT_BOND', market: 'TH_FUND', currency: 'THB' }, 'CASH_LIKE'],
    [{ assetClass: 'MONEY_MARKET', market: 'TH_FUND', currency: 'THB' }, 'CASH_LIKE'],
    [{ assetClass: 'CASH', market: 'CASH', currency: 'THB' }, 'CASH_LIKE'],
    [{ assetClass: 'OTHER', market: 'SET', currency: 'THB' }, 'OTHER'],
  ] as const)('GOAL-09: %o → %s', (i, g) => {
    expect(riskGroupOf(i)).toBe(g)
  })

  it('GOAL-09: user overrides replace the defaults; nonsense is ignored', () => {
    const c = resolveCma({ EQUITY_TH: { returnPct: 6 }, BOND: { volPct: -3 }, OTHER: { returnPct: Number.NaN } })
    expect(c.EQUITY_TH).toEqual({ returnPct: 6, volPct: DEFAULT_CMA.EQUITY_TH.volPct })
    expect(c.BOND).toEqual(DEFAULT_CMA.BOND)
    expect(c.OTHER).toEqual(DEFAULT_CMA.OTHER)
  })
})

describe('GOAL-09: history of a group as held today', () => {
  it('GOAL-09: steady growth → that return, no volatility', () => {
    const h = sleeveHistory([{ weight: 1, points: series(40, 0.01) }], '2026-12-09')
    expect(h.months).toBe(36)
    expect(h.volPct).toBeCloseTo(0, 6)
    expect(h.returnPct!).toBeCloseTo((1.01 ** 12 - 1) * 100, 1)
  })

  it('GOAL-09: swings show up as volatility; members are weighted', () => {
    const calm = series(40, 0.005)
    const wild = series(40, 0.005, 0.05)
    const h1 = sleeveHistory([{ weight: 1, points: wild }], '2026-12-09')
    const h2 = sleeveHistory(
      [
        { weight: 1, points: wild },
        { weight: 1, points: calm },
      ],
      '2026-12-09',
    )
    expect(h1.volPct!).toBeGreaterThan(15)
    expect(h2.volPct!).toBeCloseTo(h1.volPct! / 2, 0)
  })

  it('GOAL-09: too little history is no history', () => {
    const h = sleeveHistory([{ weight: 1, points: series(8, 0.01) }], '2026-12-09')
    expect(h.volPct).toBeNull()
    expect(h.months).toBe(8)
    expect(sleeveHistory([], '2026-12-09').months).toBe(0)
  })

  it('GOAL-09: blending trusts history more with more months, and its return only a little', () => {
    const cma = { returnPct: 7, volPct: 18 }
    expect(blendGroup('EQUITY_TH', cma, null)).toMatchObject({ returnPct: 7, volPct: 18, histWeight: 0 })
    const half = blendGroup('EQUITY_TH', cma, { months: 18, volPct: 30, returnPct: 20 })
    expect(half.histWeight).toBe(0.25)
    expect(half.volPct).toBe(21)
    expect(half.returnPct).toBe(7.38) // +¼·½·3 (the gap is capped at 3 pp)
    const full = blendGroup('EQUITY_TH', cma, { months: 36, volPct: 30, returnPct: 2 })
    expect(full.volPct).toBe(24)
    expect(full.returnPct).toBe(6.25)
  })
})

describe('GOAL-09: mixes', () => {
  const groups = resolveCma()

  it('GOAL-09: one group → its own numbers; two groups diversify', () => {
    expect(portfolioMoments([{ group: 'EQUITY_TH', weightPct: 100 }], groups)).toEqual(DEFAULT_CMA.EQUITY_TH)
    const m = portfolioMoments(
      [
        { group: 'EQUITY_TH', weightPct: 50 },
        { group: 'EQUITY_INTL', weightPct: 50 },
      ],
      groups,
    )
    expect(m.returnPct).toBe(7.5)
    // √(.25·18² + .25·17² + 2·.25·.55·18·17)
    expect(m.volPct).toBeCloseTo(Math.sqrt(0.25 * 324 + 0.25 * 289 + 0.5 * 0.55 * 306), 2)
    expect(portfolioMoments([], groups)).toEqual({ returnPct: 0, volPct: 0 })
  })

  it('GOAL-09: normalising merges and scales to 100', () => {
    expect(
      normalizeMix([
        { group: 'BOND', weightPct: 10 },
        { group: 'EQUITY_TH', weightPct: 20 },
        { group: 'BOND', weightPct: 10 },
        { group: 'CASH_LIKE', weightPct: 0 },
      ]),
    ).toEqual([
      { group: 'EQUITY_TH', weightPct: 50 },
      { group: 'BOND', weightPct: 50 },
    ])
  })

  it('GOAL-09: shifting the mix keeps the proportions inside each side', () => {
    const mix = [
      { group: 'EQUITY_TH', weightPct: 30 },
      { group: 'EQUITY_INTL', weightPct: 30 },
      { group: 'BOND', weightPct: 40 },
    ] as const
    const s = shiftMix(mix, 80)
    expect(s).toEqual([
      { group: 'EQUITY_TH', weightPct: 40 },
      { group: 'EQUITY_INTL', weightPct: 40 },
      { group: 'BOND', weightPct: 20 },
    ])
    expect(growthPct(s)).toBe(80)
    const allStocks = shiftMix([{ group: 'EQUITY_INTL', weightPct: 100 }], 40)
    expect(allStocks.reduce((a, m) => a + m.weightPct, 0)).toBeCloseTo(100, 9)
    expect(growthPct(allStocks)).toBe(40)
    expect(growthPct(shiftMix([{ group: 'CASH_LIKE', weightPct: 100 }], 60))).toBe(60)
  })

  it('GOAL-09: the risk cap is the lower of profile and time left', () => {
    expect(riskCapPct(5, 240)).toBe(19)
    expect(riskCapPct(1, 240)).toBe(4)
    expect(riskCapPct(null, 240)).toBe(11)
    expect(riskCapPct(5, 30)).toBe(7)
    expect(riskCapPct(5, 6)).toBe(3)
    expect(riskCapPct(2, 50)).toBe(7)
  })

  it('GOAL-09: a 1-in-20 bad year', () => {
    expect(badYearPct({ returnPct: 7, volPct: 18 })).toBeLessThan(-15)
    expect(badYearPct({ returnPct: 7, volPct: 18 })).toBeGreaterThan(-30)
    expect(badYearPct({ returnPct: 2, volPct: 0 })).toBeCloseTo(2, 6)
  })
})

describe('GOAL-09: over the cap', () => {
  it('GOAL-09: a mix within a point of the cap still counts as within it', () => {
    expect(isOverCap(15.3, 15)).toBe(false)
    expect(isOverCap(16.2, 15)).toBe(true)
  })
})

describe('GOAL-02/GOAL-09: one return assumption per goal', () => {
  it('GOAL-09: shifting every group by the same offset moves the mix return by exactly that, volatility unchanged', () => {
    const groups = resolveCma()
    const mix = normalizeMix([
      { group: 'EQUITY_INTL', weightPct: 70 },
      { group: 'BOND', weightPct: 30 },
    ])
    const base = portfolioMoments(mix, groups)
    const shifted = portfolioMoments(mix, shiftAssumptions(groups, 7 - base.returnPct))
    expect(shifted.returnPct).toBeCloseTo(7, 6)
    expect(shifted.volPct).toBeCloseTo(base.volPct, 6)
    // a different mix keeps the model's difference to the current one
    const other = normalizeMix([{ group: 'BOND', weightPct: 100 }])
    const diff = portfolioMoments(other, groups).returnPct - base.returnPct
    expect(portfolioMoments(other, shiftAssumptions(groups, 7 - base.returnPct)).returnPct - 7).toBeCloseTo(diff, 6)
  })
})
