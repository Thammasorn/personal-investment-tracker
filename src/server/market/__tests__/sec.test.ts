/**
 * SEC Thailand Open Data parsers against RECORDED real responses (`../__fixtures__/sec-*`,
 * captured 2026-12-08), plus the Finnomena → SEC fallback. Nothing here touches the network.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { mergeFundDetails, providerFor, searchProviders, secEnabled, withBackup } from '../providers'
import {
  candidateFromProfile,
  keyOf,
  parseRiskSpectrum,
  pickProfile,
  parseSecDetails,
  parseSecDividends,
  parseSecNav,
  rankProfiles,
  secAssetClass,
  secFundType,
  symbolOf,
  type SecFundFacts,
  type SecPage,
  type SecProfile,
} from '../providers/sec'
import { ProviderError, type MarketDataProvider, type ProviderInstrument } from '../providers/types'

const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(path.join(__dirname, '..', '__fixtures__', name), 'utf8')) as T

const profiles = fixture<NonNullable<SecPage<SecProfile>>>('sec-profiles.sample.json').items!
const profile = (symbol: string) => {
  const p = profiles.find((x) => symbolOf(x) === symbol)
  if (!p) throw new Error(`no fixture profile ${symbol}`)
  return p
}

describe('MKT-01: SEC Open Data — share classes and NAV', () => {
  it('names a class by its class code, and a single-class fund by its project abbreviation', () => {
    expect(symbolOf({ proj_abbr_name: 'K-USA', fund_class_name: 'K-USA-A(A)' })).toBe('K-USA-A(A)')
    expect(symbolOf({ proj_abbr_name: 'K-USXNDQRMF', fund_class_name: 'main' })).toBe('K-USXNDQRMF')
    expect(keyOf(profile('K-USXNDQRMF'))).toEqual({ projId: 'M0592_2567', className: 'main', symbol: 'K-USXNDQRMF' })
    expect(keyOf({ proj_abbr_name: 'X' })).toBeNull()
  })

  it('picks the exact fund out of a substring match (SCBSFF must not become SCBSFFPLUS)', () => {
    const rows: SecProfile[] = [
      { proj_id: 'M0732_2556', proj_abbr_name: 'SCBSFFPLUS', fund_class_name: 'SCBSFFPLU(SSFE)', fund_status: 'Registered' },
      { proj_id: 'M0732_2556', proj_abbr_name: 'SCBSFFPLUS', fund_class_name: 'SCBSFFPLUS-A', fund_status: 'Registered' },
      { proj_id: 'M0003_2539', proj_abbr_name: 'SCBSFF', fund_class_name: 'main', fund_status: 'Registered' },
    ]
    expect(pickProfile(rows.slice(0, 2), 'SCBSFF')).toBeNull()
    expect(pickProfile(rows, 'scbsff')?.proj_id).toBe('M0003_2539')
    expect(pickProfile(rows, 'SCBSFFPLUS-A')?.fund_class_name).toBe('SCBSFFPLUS-A')
    const old = { proj_id: 'M0001_2550', proj_abbr_name: 'X', fund_class_name: 'main', fund_status: 'Liquidated' }
    expect(pickProfile([old, { ...old, proj_id: 'M0002_2560', fund_status: 'Registered' }], 'X')?.proj_id).toBe('M0002_2560')
  })

  it('reads NAV per unit (last_val) sorted by date, whatever order the API sends', () => {
    const page = fixture<SecPage<never>>('sec-nav-kusa.json')
    const closes = parseSecNav(page, 'K-USA-A(A)')
    const dates = closes.map((c) => c.date)
    expect(dates).toEqual([...dates].sort())
    expect(closes.length).toBeGreaterThan(3)
    expect(closes.every((c) => c.close > 0)).toBe(true)
    // the raw response is NOT sorted — the parser must do it
    const raw = page!.items!.map((i) => (i as { nav_date: string }).nav_date)
    expect(raw).not.toEqual([...raw].sort())
  })

  it('keeps only the requested share class out of a multi-class response, within the range', () => {
    const page = fixture<SecPage<never>>('sec-nav-multiclass.json')
    const a = parseSecNav(page, 'K-USA-A(A)')
    const ssf = parseSecNav(page, 'K-USA-SSF')
    expect(a.length).toBeGreaterThan(0)
    expect(ssf.length).toBeGreaterThan(0)
    expect(a[0]!.close).not.toBe(ssf[0]!.close)
    const cut = parseSecNav(page, 'K-USA-A(A)', { from: '2026-11-24', to: '2026-11-24' })
    expect(cut.map((c) => c.date)).toEqual(['2026-11-24'])
    expect(parseSecNav(null, 'main')).toEqual([]) // HTTP 204 = no rows
  })
})

describe('MKT-03: SEC dividends', () => {
  it('uses the book-closing date as XD and the dividend date as pay date, for the right class only', () => {
    const page = fixture<SecPage<never>>('sec-dividend-kusa.json')
    const d = parseSecDividends(page, { className: 'K-USA-A(D)', symbol: 'K-USA-A(D)' }, { from: '2025-01-01', to: '2026-12-31' })
    expect(d[0]).toEqual({ xdDate: '2025-01-31', payDate: '2025-02-14', amount: 0.3 })
    expect(d.at(-1)).toEqual({ xdDate: '2026-04-30', payDate: '2026-05-15', amount: 0.2 })
    // the accumulating class of the same fund pays nothing
    expect(parseSecDividends(page, { className: 'K-USA-A(A)', symbol: 'K-USA-A(A)' })).toEqual([])
  })
})

describe('MKT-04: SEC fund facts', () => {
  it('parses risk spectrum codes, including the 8+ sub-levels', () => {
    expect(parseRiskSpectrum('RS1')).toBe(1)
    expect(parseRiskSpectrum('RS6')).toBe(6)
    expect(parseRiskSpectrum('RS8+')).toBe(8)
    expect(parseRiskSpectrum('RS81')).toBe(8)
    expect(parseRiskSpectrum('')).toBeNull()
    expect(parseRiskSpectrum(null)).toBeNull()
  })

  it('TAX-01: takes the tax-saving type from the official spec codes of the share class', () => {
    const specs = fixture<NonNullable<SecPage<{ fund_class_name: string; spec_code: string; spec_desc: string }>>>('sec-specs-scbsp500.json').items!
    const ssfClass = specs.filter((s) => s.fund_class_name === 'SCBS&P500-SSF')
    const plainClass = specs.filter((s) => s.fund_class_name === 'SCBS&P500A')
    expect(secFundType(ssfClass, profile('SCBS&P500-SSF'))).toBe('SSF')
    expect(secFundType(plainClass, profile('SCBS&P500A'))).toBeNull()
    expect(secFundType([{ spec_code: 'TESGX', spec_desc: 'กองทุนรวมไทยเพื่อความยั่งยืนแบบพิเศษ' }], profile('K-HDThaiESGX-L'))).toBe('THAIESGX')
  })

  it('maps the SEC policy type to an asset class; a money-market spec wins', () => {
    expect(secAssetClass('ตราสารทุน')).toBe('FUND_EQUITY')
    expect(secAssetClass('ตราสารหนี้')).toBe('FUND_FIXED_INCOME')
    expect(secAssetClass('ผสม')).toBe('FUND_MIXED')
    expect(secAssetClass('ตราสารหนี้', ['MM'])).toBe('MONEY_MARKET')
    expect(secAssetClass('ทรัพย์สินทางเลือก', ['FED', 'GF'])).toBe('FUND_EQUITY')
  })

  it('turns the factsheet responses of an RMF into details + meta.sec', () => {
    const d = parseSecDetails({
      profile: profile('K-USXNDQRMF'),
      specs: fixture('sec-specs-rmf.json'),
      risk: fixture('sec-risk-rmf.json'),
      fees: fixture('sec-fees-rmf.json'),
      dividendPolicy: { items: [] },
      urls: fixture('sec-urls-rmf.json'),
    })
    expect(d).toMatchObject({
      name: 'กองทุนเปิดเค หุ้นยูเอส ดัชนีเอ็นดีคิว 100 เพื่อการเลี้ยงชีพ',
      amc: 'KASIKORN ASSET MANAGEMENT COMPANY LIMITED',
      riskLevel: 6,
      fundType: 'RMF',
      taxEligible: true,
      assetClass: 'FUND_EQUITY',
      providerRef: { secProjId: 'M0592_2567', secClass: 'main' },
    })
    const sec = d.meta!.sec as SecFundFacts
    expect(sec).toMatchObject({
      projId: 'M0592_2567',
      className: 'main',
      specs: ['FED', 'PV3', 'RMF'],
      policyType: 'ตราสารทุน',
      riskLevel: 6,
      feeMgmtPct: 3.21,
      feeBackPct: 2,
      expenseActualPct: 0.6,
      factSheetUrl: 'https://secdocumentstorage.blob.core.windows.net/fundfactsheet/M0592_2567.pdf',
      asOf: '2026-10-30',
    })
    expect(sec.feeFrontPct).toBeUndefined()
    expect(sec.paysDividend).toBeUndefined()
  })

  it('reads the dividend policy of the right share class', () => {
    const base = { specs: null, risk: null, fees: null, urls: null, dividendPolicy: fixture<SecPage<never>>('sec-divpolicy-kusa.json') }
    const acc = parseSecDetails({ ...base, profile: profile('K-USA-A(A)') }).meta!.sec as SecFundFacts
    const dist = parseSecDetails({ ...base, profile: profile('K-USA-A(D)') }).meta!.sec as SecFundFacts
    expect(acc.paysDividend).toBe(false)
    expect(dist.paysDividend).toBe(true)
  })

  it('refuses a profile without a project id', () => {
    expect(() => parseSecDetails({ profile: {}, specs: null, risk: null, fees: null, dividendPolicy: null, urls: null })).toThrow(ProviderError)
  })
})

describe('MKT-01: SEC search', () => {
  it('ranks exact and prefix code matches first and skips liquidated funds', () => {
    const ranked = rankProfiles(
      [...profiles, { proj_id: 'OLD', proj_abbr_name: 'K-USA-OLD', fund_class_name: 'main', fund_status: 'Liquidated' }],
      'k-usa',
    ).map(symbolOf)
    // prefix matches first (shorter codes first), then codes that merely contain the query
    expect(ranked.slice(0, 3)).toEqual(['K-USA-SSF', 'K-USA-A(A)', 'K-USA-A(D)'])
    expect(ranked).not.toContain('K-USA-OLD')
    expect(rankProfiles(profiles, 'k-usa-a(d)').map(symbolOf)[0]).toBe('K-USA-A(D)')
  })

  it('builds a candidate that remembers the SEC ids', () => {
    expect(candidateFromProfile(profile('K-USA-SSF'))).toMatchObject({
      symbol: 'K-USA-SSF',
      market: 'TH_FUND',
      currency: 'THB',
      fundType: 'SSF',
      taxEligible: true,
      assetClass: 'FUND_EQUITY',
      providerRef: { secProjId: 'M0159_2555', secClass: 'K-USA-SSF' },
      source: 'sec',
    })
  })
})

/* ───────────────────────────── fallback ───────────────────────────── */

const inst: ProviderInstrument = { symbol: 'K-USA-A(A)', market: 'TH_FUND', currency: 'THB', providerRef: {} }

function fake(id: 'finnomena' | 'sec', behaviour: Partial<MarketDataProvider>): MarketDataProvider {
  const fail = () => Promise.reject(new ProviderError(`${id} down`))
  return { id, history: fail, quote: fail, dividends: fail, search: fail, details: fail, ...behaviour } as MarketDataProvider
}

describe('MKT-07: Finnomena first, SEC behind it', () => {
  it('uses the primary source when it answers', async () => {
    const p = withBackup(
      fake('finnomena', { history: async () => ({ closes: [{ date: '2026-12-04', close: 10 }], dividends: [] }) }),
      fake('sec', {}),
    )
    const r = await p.history(inst, '2026-12-01', '2026-12-08')
    expect(r.closes).toHaveLength(1)
    expect(r.source).toBeUndefined()
    expect(p.id).toBe('finnomena')
  })

  it('falls over to SEC when the primary fails or returns nothing, and tags the closes', async () => {
    const sec = fake('sec', { history: async () => ({ closes: [{ date: '2026-11-25', close: 9.9 }], dividends: [] }) })
    const down = withBackup(fake('finnomena', {}), sec)
    expect(await down.history(inst, '2026-11-01', '2026-12-08')).toMatchObject({ source: 'sec', closes: [{ close: 9.9 }] })
    const empty = withBackup(fake('finnomena', { history: async () => ({ closes: [], dividends: [] }) }), sec)
    expect((await empty.history(inst, '2026-11-01', '2026-12-08')).source).toBe('sec')
  })

  it('reports both failures when neither source answers', async () => {
    const p = withBackup(fake('finnomena', {}), fake('sec', {}))
    await expect(p.history(inst, '2026-11-01', '2026-12-08')).rejects.toThrow(/finnomena: finnomena down · sec: sec down/)
    await expect(p.dividends(inst, '2026-01-01', '2026-12-08')).rejects.toThrow(/sec down/)
    await expect(p.details(inst)).rejects.toThrow(ProviderError)
  })

  it('falls back for dividends, quotes and searches with no hits', async () => {
    const p = withBackup(
      fake('finnomena', { search: async () => [], quote: async () => null }),
      fake('sec', {
        dividends: async () => [{ xdDate: '2026-04-30', payDate: '2026-05-15', amount: 0.2 }],
        quote: async () => ({ date: '2026-11-25', close: 9.9 }),
        search: async () => [{ symbol: 'NEWFUND', market: 'TH_FUND', name: 'ใหม่', currency: 'THB', assetClass: 'FUND_EQUITY', source: 'sec' }],
      }),
    )
    expect(await p.dividends(inst, '2026-01-01', '2026-12-08')).toHaveLength(1)
    expect(await p.quote(inst)).toEqual({ date: '2026-11-25', close: 9.9 })
    expect((await p.search('newfund')).map((c) => c.symbol)).toEqual(['NEWFUND'])
  })

  it('merges details: SEC wins on tax type and risk, Finnomena keeps category, AMC short name and asset class', async () => {
    const p = withBackup(
      fake('finnomena', {
        details: async () => ({
          amc: 'KASSET',
          category: 'US Equity',
          riskLevel: 5,
          fundType: null,
          taxEligible: false,
          assetClass: 'FUND_EQUITY',
          providerRef: { finnomenaId: 'F1' },
          meta: { feeMgmtPct: 1 },
        }),
      }),
      fake('sec', {
        details: async () => ({
          amc: 'KASIKORN ASSET MANAGEMENT COMPANY LIMITED',
          category: 'ตราสารทุน',
          riskLevel: 6,
          fundType: 'RMF',
          taxEligible: true,
          assetClass: 'FUND_EQUITY',
          providerRef: { secProjId: 'M1', secClass: 'main' },
          meta: { sec: { projId: 'M1' } },
        }),
      }),
    )
    expect(await p.details(inst)).toEqual({
      amc: 'KASSET',
      category: 'US Equity',
      riskLevel: 6,
      fundType: 'RMF',
      taxEligible: true,
      assetClass: 'FUND_EQUITY',
      providerRef: { finnomenaId: 'F1', secProjId: 'M1', secClass: 'main' },
      meta: { feeMgmtPct: 1, sec: { projId: 'M1' } },
    })
  })

  it('keeps the primary tax type when SEC names none, and survives one side missing', () => {
    expect(mergeFundDetails({ fundType: 'SSF', taxEligible: true }, { fundType: null, riskLevel: 6 })).toMatchObject({
      fundType: 'SSF',
      taxEligible: true,
      riskLevel: 6,
    })
    expect(mergeFundDetails(null, { riskLevel: 3 })).toEqual({ riskLevel: 3 })
    expect(mergeFundDetails({ riskLevel: 4 }, null)).toEqual({ riskLevel: 4 })
  })
})

describe('MKT-01: registry with SEC_API_KEY', () => {
  const before = { mode: process.env.MARKET_DATA_MODE, key: process.env.SEC_API_KEY }
  afterEach(() => {
    for (const [k, v] of [
      ['MARKET_DATA_MODE', before.mode],
      ['SEC_API_KEY', before.key],
    ] as const) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })

  it('stays off without a key, and in mock mode even with one', () => {
    process.env.MARKET_DATA_MODE = 'live'
    delete process.env.SEC_API_KEY
    expect(secEnabled()).toBe(false)
    process.env.SEC_API_KEY = 'k'
    process.env.MARKET_DATA_MODE = 'mock'
    expect(secEnabled()).toBe(false)
    expect(providerFor({ market: 'TH_FUND' })!.id).toBe('mock')
  })

  it('puts SEC behind Finnomena for Thai funds once the key is set (live)', async () => {
    process.env.MARKET_DATA_MODE = 'live'
    process.env.SEC_API_KEY = 'k'
    expect(secEnabled()).toBe(true)
    const p = providerFor({ market: 'TH_FUND' })!
    expect(p.id).toBe('finnomena')
    expect(searchProviders('TH_FUND')).toEqual([p])
    expect(providerFor({ market: 'US' })!.id).toBe('yahoo')
    // the composite reaches the network only through fetchJson, which refuses under test
    await expect(p.history(inst, '2026-12-01', '2026-12-08')).rejects.toThrow(/network access is disabled in tests/)
  })
})
