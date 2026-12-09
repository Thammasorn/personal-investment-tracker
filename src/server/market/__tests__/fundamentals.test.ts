/**
 * Fundamentals parser tests against RECORDED real responses (`../__fixtures__`, captured
 * 2026-12-09). Nothing here touches the network.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { EMPTY_FUNDAMENTALS, debtToEquity, hasFundamentals, multiplesAt, payoutPct, perShare, roePct, ttmSum, yoyPct } from '@/domain/fundamentals'
import { fundamentalsProviderFor } from '../providers'
import { mockFundamentals, mockFundamentalsProvider, mockVolume } from '../providers/mock'
import { ProviderError } from '../providers/types'
import { YAHOO_FUNDAMENTAL_TYPES, parseYahooFundamentals, yahooFundamentalsProvider, type YahooTimeseriesResponse } from '../providers/yahoo-fundamentals'

const fixture = (name: string): YahooTimeseriesResponse =>
  JSON.parse(readFileSync(path.join(__dirname, '..', '__fixtures__', name), 'utf8')) as YahooTimeseriesResponse

describe('IDEA-02: Yahoo fundamentals parser', () => {
  it('reads a US company: ascending fiscal periods, reporting currency, dividends as a positive number', () => {
    const f = parseYahooFundamentals(fixture('yahoo-timeseries-aapl.json'))
    expect(f.currency).toBe('USD')
    expect(f.annual.revenue.map((p) => p.asOf)).toEqual(['2023-09-30', '2024-09-30', '2025-09-30', '2026-09-30'])
    expect(f.annual.revenue.at(-1)).toEqual({ asOf: '2026-09-30', value: 478_834_000_000 })
    expect(f.annual.dividendsPaid.at(-1)).toEqual({ asOf: '2026-09-30', value: 15_721_000_000 })
    expect(f.quarterly.netIncome).toHaveLength(5)
    expect(f.quarterly.pe.at(-1)).toEqual({ asOf: '2026-09-30', value: 38.190367 })
    expect(f.ttmNetIncome).toEqual({ asOf: '2026-09-30', value: 132_175_000_000 })
    // the ratios the lenses read come out sensible
    expect(yoyPct(f.annual.revenue)).toBe(15.06)
    expect(yoyPct(f.quarterly.netIncome)).toBe(11.81)
    expect(payoutPct(f)).toBe(11.89)
    expect(roePct(f)).toBe(142.26)
    expect(debtToEquity(f)).toBe(0.71)
    // share count → trailing figures, per-share growth and multiples at any price
    expect(f.quarterly.shares.at(-1)).toEqual({ asOf: '2026-09-30', value: 14_532_259_000 })
    expect(ttmSum(f.quarterly.netIncome)).toEqual({ asOf: '2026-09-30', value: 132_175_000_000 })
    expect(ttmSum(f.quarterly.revenue)?.value).toBe(478_834_000_000)
    expect(yoyPct(perShare(f.quarterly.netIncome, f.quarterly.shares))).toBe(13.67)
    expect(multiplesAt(f, 345.87, 'USD')).toEqual({ pe: 38.03, pb: 44.84, ps: 10.5, asOf: '2026-09-30' })
  })

  it('a company the source gives no ratios for (Costco) still gets multiples from its share count', () => {
    const f = parseYahooFundamentals(fixture('yahoo-timeseries-cost.json'))
    expect(f.quarterly.pe).toEqual([])
    expect(f.quarterly.shares).toHaveLength(5)
    // fiscal quarters of 12 / 12 / 12 / 16 weeks ending in August
    expect(ttmSum(f.quarterly.netIncome)).toEqual({ asOf: '2026-08-31', value: 9_226_000_000 })
    const m = multiplesAt(f, 900, 'USD')!
    expect(m).toMatchObject({ pe: 43.24, pb: 11.14, asOf: '2026-08-31' })
    expect(m.ps).toBe(1.32)
  })

  it('reads a Thai company in THB with a December year end', () => {
    const f = parseYahooFundamentals(fixture('yahoo-timeseries-ptt-bk.json'))
    expect(f.currency).toBe('THB')
    expect(f.annual.netIncome.at(-1)).toEqual({ asOf: '2025-12-31', value: 90_166_372_857 })
    expect(f.quarterly.pb.at(-1)).toEqual({ asOf: '2026-09-30', value: 0.966523 })
    expect(yoyPct(f.annual.revenue)).toBe(-13.98)
    expect(payoutPct(f)).toBe(92.37)
  })

  it('a symbol without statements (an ETF) parses to empty fundamentals', () => {
    const f = parseYahooFundamentals(fixture('yahoo-timeseries-empty.json'))
    expect(f).toEqual(EMPTY_FUNDAMENTALS)
    expect(hasFundamentals(f)).toBe(false)
  })

  it('skips malformed points and unknown series; an error body throws', () => {
    const f = parseYahooFundamentals({
      timeseries: {
        result: [
          { meta: { type: ['annualNetIncome'] }, annualNetIncome: [null, { asOfDate: 'nope', reportedValue: { raw: 1 } }, { asOfDate: '2025-12-31', reportedValue: {} }, { asOfDate: '2025-12-31', currencyCode: 'EUR', reportedValue: { raw: 7 } }] },
          { meta: { type: ['annualSomethingElse'] }, annualSomethingElse: [{ asOfDate: '2025-12-31', reportedValue: { raw: 1 } }] },
          { meta: {} },
        ],
      },
    })
    expect(f.annual.netIncome).toEqual([{ asOf: '2025-12-31', value: 7 }])
    expect(f.currency).toBe('EUR')
    expect(() => parseYahooFundamentals({ timeseries: { result: null, error: { code: 'Not Found', description: 'No data found' } } })).toThrow('No data found')
    expect(() => parseYahooFundamentals({})).toThrow(ProviderError)
  })

  it('asks only for the series that come back, and never reaches the network in tests', async () => {
    expect(YAHOO_FUNDAMENTAL_TYPES).toHaveLength(17)
    expect(YAHOO_FUNDAMENTAL_TYPES.some((t) => /EPS/i.test(t))).toBe(false)
    const inst = { symbol: 'AAPL', market: 'US' as const, currency: 'USD' as const, providerRef: {} }
    await expect(yahooFundamentalsProvider.fundamentals(inst)).rejects.toThrow(/network access is disabled/)
    await expect(yahooFundamentalsProvider.fundamentals({ ...inst, market: 'TH_FUND' })).rejects.toThrow(/no Yahoo symbol/)
  })
})

describe('IDEA-02: who has fundamentals, and the mock source', () => {
  it('only listed single stocks have statements to fetch', () => {
    expect(fundamentalsProviderFor({ market: 'US', assetClass: 'EQUITY' })?.id).toBe('mock')
    expect(fundamentalsProviderFor({ market: 'SET', assetClass: 'EQUITY' })).not.toBeNull()
    expect(fundamentalsProviderFor({ market: 'US', assetClass: 'ETF' })).toBeNull()
    expect(fundamentalsProviderFor({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })).toBeNull()
    expect(fundamentalsProviderFor({ market: 'INDEX', assetClass: 'OTHER' })).toBeNull()
    expect(fundamentalsProviderFor({ market: 'US', assetClass: 'EQUITY', manualPrice: true })).toBeNull()
  })

  it('mock statements are deterministic and cover the special symbols', async () => {
    const a = mockFundamentals('AAPL', '2026-06-10')
    expect(a).toEqual(mockFundamentals('AAPL', '2026-06-10'))
    expect(a.annual.revenue.map((p) => p.asOf)).toEqual(['2022-12-31', '2023-12-31', '2024-12-31', '2025-12-31'])
    expect(a.quarterly.netIncome.map((p) => p.asOf)).toEqual(['2025-03-31', '2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31'])
    expect(yoyPct(a.annual.revenue)).toBeGreaterThan(0)
    expect(a.annual.dividendsPaid).toEqual([])
    expect(a.quarterly.shares).toHaveLength(5)
    expect(multiplesAt(a, 100, 'USD')?.pe).toBeGreaterThan(0)
    expect(mockFundamentals('PTT', '2026-06-10', 'THB').currency).toBe('THB')
    expect(mockFundamentals('KO', '2026-06-10').annual.dividendsPaid).toHaveLength(4)
    expect(mockFundamentals('LOSSCO', '2026-06-10').ttmNetIncome!.value).toBeLessThan(0)
    expect(mockFundamentals('LOSSCO', '2026-06-10').quarterly.pe).toEqual([])
    expect(mockFundamentals('EMPTYCO')).toEqual(EMPTY_FUNDAMENTALS)
    expect(() => mockFundamentals('FAILCO')).toThrow(ProviderError)
    const viaProvider = await mockFundamentalsProvider.fundamentals({ symbol: 'MSFT', market: 'US', currency: 'USD', providerRef: {} })
    expect(hasFundamentals(viaProvider)).toBe(true)
  })

  it('MKT-01: mock bars carry a volume for listed names only', () => {
    expect(mockVolume('AAPL', '2026-06-10')).toBeGreaterThanOrEqual(500_000)
    expect(mockVolume('AAPL', '2026-06-10')).toBe(mockVolume('AAPL', '2026-06-10'))
    expect(mockVolume('USDTHB', '2026-06-10')).toBeNull()
    expect(mockVolume('^GSPC', '2026-06-10')).toBeNull()
    expect(mockVolume('KFAFIX-A', '2026-06-10')).toBeNull()
  })
})
