import { describe, expect, it } from 'vitest'
import type { Composition } from '../ai-research'
import { computeExposure, normaliseWeights, type ExposureHolding } from '../exposure'

const T = { maxSingleNamePct: 15, maxSectorPct: 35, maxCountryPct: 70, maxCurrencyPct: 70 }

const h = (over: Partial<ExposureHolding> & Pick<ExposureHolding, 'instrumentId' | 'symbol' | 'valueThb'>): ExposureHolding => ({
  name: over.symbol,
  market: 'US',
  currency: 'USD',
  assetClass: 'EQUITY',
  sector: 'Technology',
  ...over,
})

describe('exposure (WATCH-04 / AI-15)', () => {
  it('WATCH-04: looks through an ETF — a company held directly and inside the ETF adds up to one weight', () => {
    const holdings = [
      h({ instrumentId: 'nvda', symbol: 'NVDA', valueThb: 100 }),
      h({ instrumentId: 'qqq', symbol: 'QQQ', assetClass: 'ETF', sector: null, valueThb: 400 }),
      h({ instrumentId: 'ptt', symbol: 'PTT', market: 'SET', currency: 'THB', sector: 'Energy', valueThb: 500 }),
    ]
    const comp: Composition = {
      top_holdings: [{ symbol: 'NVDA', weight_pct: 10 }, { symbol: 'MSFT', weight_pct: 8 }],
      sectors: [{ key: 'Technology', weight_pct: 60 }],
      countries: [{ key: 'us', weight_pct: 100 }],
    }
    const e = computeExposure(holdings, new Map([['qqq', comp]]), T)
    const nvda = e.dimensions.SINGLE_NAME.find((s) => s.key === 'NVDA')!
    expect(nvda.weightPct).toBe(14) // 100 + 40 of 1000
    expect(nvda.viaPct).toBe(4)
    expect(e.lookThrough[0]).toMatchObject({ key: 'NVDA', directPct: 10, viaPct: 4, totalPct: 14, via: [{ symbol: 'QQQ', pct: 4 }] })
    // the ETF itself is not a "single company"; its uncovered part is not either
    expect(e.dimensions.SINGLE_NAME.map((s) => s.key)).toEqual(['PTT', 'NVDA', 'MSFT'])
    // sectors: 100 tech direct + 240 tech via QQQ; the rest of QQQ is "อื่น ๆ ใน QQQ"
    expect(e.dimensions.SECTOR.find((s) => s.key === 'Technology')?.weightPct).toBe(34)
    expect(e.dimensions.SECTOR.find((s) => s.key === 'อื่น ๆ ใน QQQ')?.weightPct).toBe(16)
    expect(e.dimensions.COUNTRY).toHaveLength(2)
    expect(e.dimensions.COUNTRY).toEqual(
      expect.arrayContaining([
        { key: 'US', valueThb: 500, weightPct: 50, viaPct: 40 },
        { key: 'TH', valueThb: 500, weightPct: 50, viaPct: 0 },
      ]),
    )
    expect(e.unknownComposition).toEqual([])
    expect(e.flags.map((f) => `${f.dimension}:${f.key}`)).toEqual(['SINGLE_NAME:PTT', 'SECTOR:Energy'])
  })

  it('WATCH-04: thresholds come from the caller (settings) and the home currency is never flagged', () => {
    const holdings = [
      h({ instrumentId: 'a', symbol: 'AAA', market: 'SET', currency: 'THB', sector: 'Banks', valueThb: 900 }),
      h({ instrumentId: 'b', symbol: 'BBB', valueThb: 100 }),
    ]
    const strict = computeExposure(holdings, new Map(), { maxSingleNamePct: 5, maxSectorPct: 50, maxCountryPct: 80, maxCurrencyPct: 5 })
    expect(strict.flags.map((f) => `${f.dimension}:${f.key}`)).toEqual(['SINGLE_NAME:AAA', 'SINGLE_NAME:BBB', 'SECTOR:Banks', 'COUNTRY:TH', 'CURRENCY:USD'])
    const loose = computeExposure(holdings, new Map(), { maxSingleNamePct: 95, maxSectorPct: 95, maxCountryPct: 95, maxCurrencyPct: 95 })
    expect(loose.flags).toEqual([])
    const portfolioLevel = computeExposure(holdings, new Map(), { maxSingleNamePct: 5, maxSectorPct: 50, maxCountryPct: 80, maxCurrencyPct: 5 }, { flagDimensions: ['SECTOR'] })
    expect(portfolioLevel.flags.map((f) => f.key)).toEqual(['Banks'])
  })

  it('AI-15: a fund without a known composition is listed, keeps its own sector, and the same instrument in two portfolios is merged', () => {
    const holdings = [
      h({ instrumentId: 'f', symbol: 'K-FUND', market: 'TH_FUND', currency: 'THB', assetClass: 'FUND_EQUITY', sector: null, valueThb: 300 }),
      h({ instrumentId: 'x', symbol: 'XOM', sector: 'Energy', valueThb: 100 }),
      h({ instrumentId: 'x', symbol: 'XOM', sector: 'Energy', valueThb: 100 }),
      h({ instrumentId: 'cash:THB', symbol: 'เงินสด THB', market: 'CASH', currency: 'THB', assetClass: 'CASH', sector: null, valueThb: 400 }),
      h({ instrumentId: 'mmf', symbol: 'K-CASH', market: 'TH_FUND', currency: 'THB', assetClass: 'MONEY_MARKET', sector: null, valueThb: 100 }),
    ]
    const e = computeExposure(holdings, new Map(), T)
    expect(e.positions).toBe(4)
    expect(e.unknownComposition).toEqual([{ instrumentId: 'f', symbol: 'K-FUND', weightPct: 30 }])
    expect(e.dimensions.SECTOR.map((s) => s.key)).toEqual(['เงินสด/ตลาดเงิน', 'ไม่ทราบ', 'Energy'])
    expect(e.dimensions.COUNTRY.find((s) => s.key === 'TH')?.weightPct).toBe(50)
    expect(e.dimensions.ASSET_CLASS.map((s) => s.key)).toEqual(['CASH', 'FUND_EQUITY', 'EQUITY', 'MONEY_MARKET'])
    expect(e.top1Pct).toBe(40)
    expect(e.effectiveHoldings).toBeCloseTo(1 / (0.16 + 0.09 + 0.04 + 0.01), 2)
  })

  it('AI-15: composition weights given as fractions or adding up to more than 100 are normalised', () => {
    expect(normaliseWeights([{ weight_pct: 0.5 }, { weight_pct: 0.25 }]).map((x) => x.pct)).toEqual([50, 25])
    expect(normaliseWeights([{ weight_pct: 120 }, { weight_pct: 80 }]).map((x) => x.pct)).toEqual([60, 40])
    expect(normaliseWeights([{ weight_pct: 0 }, {}])).toEqual([])
  })
})
