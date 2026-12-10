/** FRED and FMP response parsing — fixtures copied from real answers (2026-12-10), no network. */
import { describe, expect, it } from 'vitest'
import { parseFredCsv, parseFredJson } from '../providers/fred'
import { fmpSymbolFor, isFmpPlanError, parseFmpDividends, parseFmpEarnings, parseFmpEod } from '../providers/fmp'
import { ProviderError } from '../providers/types'

describe('FRED parsing', () => {
  it('MKT-08: the public CSV download — empty cells are missing days', () => {
    const csv = 'observation_date,DGS10\n2026-11-25,4.85\n2026-11-26,\n2026-11-27,4.94\r\n2026-11-30,4.93\n'
    expect(parseFredCsv(csv)).toEqual([
      { date: '2026-11-25', value: 4.85 },
      { date: '2026-11-27', value: 4.94 },
      { date: '2026-11-30', value: 4.93 },
    ])
    expect(() => parseFredCsv('<html>busy</html>')).toThrow(ProviderError)
  })

  it('MKT-08: the API answer — "." is a missing day', () => {
    expect(
      parseFredJson({
        observations: [
          { date: '2026-11-01', value: '337.476' },
          { date: '2026-10-01', value: '.' },
          { date: 'bad', value: '1' },
          { date: '2026-09-01' },
        ],
      }),
    ).toEqual([{ date: '2026-11-01', value: 337.476 }])
    expect(parseFredJson({})).toEqual([])
  })
})

describe('FMP parsing', () => {
  it('MKT-01: index closes ascending; volume 0 is "not reported"', () => {
    const rows = [
      { symbol: '^VIX', date: '2026-12-10', price: 23.98, volume: 0 },
      { symbol: '^GSPC', date: '2026-12-09', price: 7258.07, volume: 5412050000 },
      { symbol: '^VIX', date: '2026-12-08', price: 0 },
      { symbol: '^VIX', date: 'x', price: 20 },
    ]
    expect(parseFmpEod(rows)).toEqual([
      { date: '2026-12-09', close: 7258.07, volume: 5412050000 },
      { date: '2026-12-10', close: 23.98 },
    ])
    expect(parseFmpEod('Premium Query Parameter')).toEqual([])
  })

  it('MKT-05: earnings releases — actuals null until reported', () => {
    expect(
      parseFmpEarnings([
        { symbol: 'TSM', date: '2027-01-21', epsActual: null, epsEstimated: 5.17, revenueActual: null, revenueEstimated: 52645250000 },
        { symbol: 'TSM', date: '2026-10-15', epsActual: 4.6, epsEstimated: 4.45, revenueActual: 46059610000, revenueEstimated: 45667070000 },
        { symbol: 'TSM' },
      ]),
    ).toEqual([
      { date: '2027-01-21', epsActual: null, epsEstimated: 5.17, revenueActual: null, revenueEstimated: 52645250000 },
      { date: '2026-10-15', epsActual: 4.6, epsEstimated: 4.45, revenueActual: 46059610000, revenueEstimated: 45667070000 },
    ])
    expect(parseFmpEarnings(null)).toEqual([])
  })

  it('MKT-03: dividends — ex-date, pay date (blank = unknown) and the declared amount', () => {
    expect(
      parseFmpDividends([
        { symbol: 'MSFT', date: '2027-02-18', paymentDate: '2027-03-11', dividend: 0.98, adjDividend: 0.98 },
        { symbol: 'X', date: '2026-11-19', paymentDate: '', adjDividend: 0.5 },
        { symbol: 'X', date: '2026-08-19', paymentDate: '2026-09-01', dividend: 0 },
      ]),
    ).toEqual([
      { xdDate: '2027-02-18', payDate: '2027-03-11', amount: 0.98 },
      { xdDate: '2026-11-19', payDate: null, amount: 0.5 },
    ])
    expect(parseFmpDividends({})).toEqual([])
  })

  it('MKT-05: symbols use Yahoo’s spelling; a 402 means "not in your plan"', () => {
    expect(fmpSymbolFor({ symbol: 'BRK.B', market: 'US', currency: 'USD', providerRef: {} })).toBe('BRK-B')
    expect(fmpSymbolFor({ symbol: '^VIX', market: 'INDEX', currency: 'USD', providerRef: { yahoo: '^VIX' } })).toBe('^VIX')
    expect(fmpSymbolFor({ symbol: 'PTT', market: 'SET', currency: 'THB', providerRef: {} })).toBeNull()
    expect(isFmpPlanError(new ProviderError('HTTP 402', { status: 402 }))).toBe(true)
    expect(isFmpPlanError(new ProviderError('HTTP 500', { status: 500 }))).toBe(false)
    expect(isFmpPlanError(new Error('x'))).toBe(false)
  })
})

describe('index backup wiring', () => {
  it('MKT-01: indices fall back to FMP only when live and FMP_API_KEY is set', async () => {
    const { providerFor } = await import('../providers')
    const { yahooProvider } = await import('../providers/yahoo')
    const env = { ...process.env }
    try {
      process.env.MARKET_DATA_MODE = 'live'
      delete process.env.FMP_API_KEY
      expect(providerFor({ market: 'INDEX' })).toBe(yahooProvider)
      process.env.FMP_API_KEY = 'k'
      const backed = providerFor({ market: 'INDEX' })!
      expect(backed).not.toBe(yahooProvider)
      expect(backed.id).toBe('yahoo')
      expect(providerFor({ market: 'US' })).toBe(yahooProvider)
    } finally {
      process.env = env
    }
  })
})
