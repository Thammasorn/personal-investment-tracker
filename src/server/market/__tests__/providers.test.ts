/**
 * Parser tests against RECORDED real responses (`../__fixtures__`, captured 2026-12-05).
 * Nothing here touches the network.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildCatalogue,
  candidateFromFund,
  navRangeFor,
  parseCategories,
  parseFundDetail,
  parseFundDividends,
  parseFundList,
  parseNav,
  searchFunds,
} from '../providers/finnomena'
import { assetClassFromAimc, deriveFundType, fundTypeFromProvider, isTaxEligibleType } from '../providers/fund-classify'
import { cleanFloat, fetchJson, mapLimit, withTimeout } from '../providers/http'
import { isMarketPriced, marketDataMode, providerFor, searchProviders } from '../providers'
import { MOCK_EPOCH, mockClose, mockDividends, mockFundPeers, mockProvider, mockSearch } from '../providers/mock'
import { ProviderError } from '../providers/types'
import { exchangeDate, parseYahooChart, parseYahooSearch, yahooSymbolFor, type YahooChartResponse } from '../providers/yahoo'

const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(path.join(__dirname, '..', '__fixtures__', name), 'utf8')) as T

describe('MKT-01: Yahoo chart parser', () => {
  it('turns bars into exchange-local dates with clean closes (US stock)', () => {
    const r = parseYahooChart(fixture('yahoo-chart-aapl.json'))
    expect(r.closes.map((c) => c.date)).toEqual([
      '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04',
    ])
    // float32 noise is gone: 349.0799865722656 → 349.08
    expect(r.closes[0]).toEqual({ date: '2026-11-23', close: 349.08, volume: 58_588_700 })
    expect(r.closes.at(-1)).toEqual({ date: '2026-12-04', close: 345.87, volume: 34_364_000 })
    expect(r.info).toEqual({ name: 'Apple Inc.', currency: 'USD' })
    expect(r.dividends).toEqual([])
  })

  it('reads a Thai stock in Bangkok dates and THB', () => {
    const r = parseYahooChart(fixture('yahoo-chart-ptt-bk.json'))
    expect(r.symbol).toBe('PTT.BK')
    expect(r.info?.currency).toBe('THB')
    expect(r.closes).toHaveLength(10)
    expect(r.closes[0]).toEqual({ date: '2026-11-23', close: 37.4, volume: 50_071_200 })
    expect(r.closes.at(-1)).toEqual({ date: '2026-12-04', close: 38.2, volume: 27_940_300 })
  })

  it('trims to the requested range', () => {
    const r = parseYahooChart(fixture('yahoo-chart-aapl.json'), { from: '2026-11-25', to: '2026-12-01' })
    expect(r.closes.map((c) => c.date)).toEqual(['2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01'])
  })

  it('MKT-02: dates a summer USD/THB bar by the London calendar, not by the winter offset', () => {
    const json = fixture<YahooChartResponse>('yahoo-chart-usdthb-summer.json')
    // the bars are stamped 23:00 UTC of the previous day (midnight BST) and gmtoffset says 0
    expect(json.chart!.result![0]!.meta!.gmtoffset).toBe(0)
    expect(new Date(json.chart!.result![0]!.timestamp![0]! * 1000).toISOString()).toBe('2026-07-01T23:00:00.000Z')
    const r = parseYahooChart(json, { from: '2026-07-01', to: '2026-07-10' })
    expect(r.closes.map((c) => c.date)).toEqual(['2026-07-02', '2026-07-03', '2026-07-06', '2026-07-07', '2026-07-08', '2026-07-09'])
    expect(r.closes.every((c) => c.close > 30 && c.close < 40)).toBe(true)
    // without a range the current market price is appended under ITS date, never under an old bar's
    expect(parseYahooChart(json).closes.at(-1)!.date).toBe('2026-12-04')
  })

  it('falls back to the fixed offset when the zone name is missing or unknown', () => {
    expect(exchangeDate(1796394600, undefined, -18000)).toBe('2026-12-04') // 14:30 UTC, New York
    expect(exchangeDate(1796394600, 'Not/AZone', 25200)).toBe('2026-12-04')
    expect(exchangeDate(1796425200, 'Asia/Bangkok')).toBe('2026-12-05') // 23:00 UTC → next day in Bangkok
  })

  it("uses regularMarketPrice as today's provisional close when the last bar has no close", () => {
    const json = fixture<YahooChartResponse>('yahoo-chart-aapl.json')
    const result = json.chart!.result![0]!
    result.indicators!.quote![0]!.close![8] = null // market just opened: bar without a close
    result.meta!.regularMarketPrice = 351.25
    const r = parseYahooChart(json)
    expect(r.closes.at(-1)).toEqual({ date: '2026-12-04', close: 351.25 })
    expect(r.closes).toHaveLength(9)
  })

  it('adds a provisional close when there is no bar for the market date at all', () => {
    const json = fixture<YahooChartResponse>('yahoo-chart-aapl.json')
    const result = json.chart!.result![0]!
    result.timestamp!.pop()
    result.indicators!.quote![0]!.close!.pop()
    const r = parseYahooChart(json)
    expect(r.closes.at(-1)).toEqual({ date: '2026-12-04', close: 345.87 })
  })

  it('does not let the live price leak into a historical range', () => {
    const r = parseYahooChart(fixture('yahoo-chart-aapl.json'), { to: '2026-11-30' })
    expect(r.closes.at(-1)!.date).toBe('2026-11-30')
  })

  it('MKT-03: reads dividend events — XD date and amount, pay date unknown', () => {
    const r = parseYahooChart(fixture('yahoo-chart-ko-dividend.json'))
    expect(r.dividends).toEqual([{ xdDate: '2026-12-01', payDate: null, amount: 0.53 }])
    expect(r.closes.length).toBeGreaterThan(25)
    expect(parseYahooChart(fixture('yahoo-chart-ko-dividend.json'), { to: '2026-11-30' }).dividends).toEqual([])
  })

  it('throws a ProviderError for an unknown symbol', () => {
    expect(() => parseYahooChart(fixture('yahoo-chart-notfound.json'))).toThrow(ProviderError)
    expect(() => parseYahooChart(fixture('yahoo-chart-notfound.json'))).toThrow(/No data found/)
    expect(() => parseYahooChart({})).toThrow(/empty chart response/)
  })

  it('derives the Yahoo ticker from market + symbol unless one is stored', () => {
    const base = { currency: 'THB' as const, providerRef: {} }
    expect(yahooSymbolFor({ ...base, symbol: 'ptt', market: 'SET' })).toBe('PTT.BK')
    expect(yahooSymbolFor({ ...base, symbol: 'AU', market: 'MAI' })).toBe('AU.BK')
    expect(yahooSymbolFor({ ...base, symbol: 'BRK.B', market: 'US' })).toBe('BRK-B')
    expect(yahooSymbolFor({ ...base, symbol: '^GSPC', market: 'INDEX' })).toBe('^GSPC')
    expect(yahooSymbolFor({ ...base, symbol: 'K-USA-A(A)', market: 'TH_FUND' })).toBeNull()
    expect(yahooSymbolFor({ ...base, symbol: 'X', market: 'US', providerRef: { yahoo: 'XX.BK' } })).toBe('XX.BK')
  })
})

describe('MKT-01: Yahoo search parser', () => {
  it('keeps Thai stocks, drops US mutual funds', () => {
    const r = parseYahooSearch(fixture('yahoo-search-ptt.json'))
    expect(r.map((c) => `${c.market}:${c.symbol}`)).toEqual(['SET:PTT', 'SET:PTTEP', 'SET:OR', 'SET:PTTGC'])
    expect(r[0]).toMatchObject({
      name: 'PTT Public Company Limited', currency: 'THB', assetClass: 'EQUITY', sector: 'Energy',
      providerRef: { yahoo: 'PTT.BK' }, source: 'yahoo',
    })
    expect(r.every((c) => c.id === undefined)).toBe(true)
  })

  it('keeps US listings only — no futures, no foreign lines of the same company', () => {
    const r = parseYahooSearch(fixture('yahoo-search-apple.json'))
    expect(r.map((c) => c.symbol)).toEqual(['AAPL', 'APLE'])
    expect(r[0]).toMatchObject({ market: 'US', currency: 'USD', assetClass: 'EQUITY', providerRef: { yahoo: 'AAPL' } })
  })

  it('maps ETFs and indices', () => {
    const r = parseYahooSearch(fixture('yahoo-search-sp500.json'))
    const by = new Map(r.map((c) => [c.symbol, c]))
    expect(by.get('^GSPC')).toMatchObject({ market: 'INDEX', currency: 'USD', assetClass: 'OTHER' })
    expect(by.get('VOO')).toMatchObject({ market: 'US', assetClass: 'ETF', sector: 'ETF' })
    expect(r.some((c) => c.symbol.includes('=F'))).toBe(false)
  })

  it('honours the market filter and the limit', () => {
    expect(parseYahooSearch(fixture('yahoo-search-sp500.json'), { market: 'INDEX' }).every((c) => c.market === 'INDEX')).toBe(true)
    expect(parseYahooSearch(fixture('yahoo-search-ptt.json'), { market: 'US' })).toEqual([])
    expect(parseYahooSearch(fixture('yahoo-search-ptt.json'), { market: 'MAI', limit: 2 })).toHaveLength(2)
    expect(parseYahooSearch({})).toEqual([])
  })
})

describe('MKT-01 / MKT-04: Finnomena parsers', () => {
  const funds = parseFundList(fixture('finnomena-list.sample.json'))
  const categories = parseCategories(fixture('finnomena-categories.json'))
  const catalogue = buildCatalogue(funds, categories)

  it('parses the fund list and the AIMC categories', () => {
    expect(funds).toHaveLength(32)
    expect(catalogue.byCode.get('SCBRMS&P500')).toEqual({
      id: 'F0000146GO', code: 'SCBRMS&P500', nameTh: 'กองทุนเปิดไทยพาณิชย์หุ้นยูเอส เพื่อการเลี้ยงชีพ', categoryId: 'LC00002471',
    })
    expect(categories.get('LC00002471')).toMatchObject({ nameEn: 'US Equity', broadEn: 'Equity' })
    expect(categories.get('LC00002482')).toMatchObject({ nameEn: 'Money Market Government', broadEn: 'Fixed Income' })
    expect(() => parseFundList({ nope: true })).toThrow(ProviderError)
    expect(parseFundList([{ id: 'x' }, { short_code: 'y' }, null])).toEqual([])
  })

  it('builds candidates with category, tax type and asset class', () => {
    const c = (code: string) => candidateFromFund(catalogue.byCode.get(code.toUpperCase())!, categories)
    expect(c('K-USXNDQRMF')).toMatchObject({
      symbol: 'K-USXNDQRMF', market: 'TH_FUND', currency: 'THB', category: 'US Equity', fundType: 'RMF',
      taxEligible: true, assetClass: 'FUND_EQUITY', providerRef: { finnomenaId: 'F00001NJ4V', finnomenaCode: 'K-USXNDQRMF' }, source: 'finnomena',
    })
    expect(c('KFCASH-A')).toMatchObject({ assetClass: 'MONEY_MARKET', fundType: null, taxEligible: false })
    expect(c('SCBSFF')).toMatchObject({ assetClass: 'FUND_SHORT_BOND', category: 'Short Term General Bond' })
    expect(c('K-FIXED-A')).toMatchObject({ assetClass: 'FUND_FIXED_INCOME' })
    expect(c('SCB70-SSFX')).toMatchObject({ assetClass: 'FUND_MIXED', fundType: 'SSF', taxEligible: true })
    expect(c('KT-GOLD')).toMatchObject({ assetClass: 'FUND_EQUITY' })
    expect(c('K-TNZ-ThaiESG')).toMatchObject({ fundType: 'THAIESG', taxEligible: true, category: 'Equity Large Cap' })
  })

  it('ranks search results: exact code, prefix, contains, then Thai name', () => {
    expect(searchFunds(funds, 'scbsff')[0]!.code).toBe('SCBSFF')
    expect(searchFunds(funds, 'k-us').map((f) => f.code)).toEqual(['K-USARMF', 'K-USA-A(A)', 'K-USXNDQRMF'])
    // separators do not matter: "kusa" finds K-USA…
    expect(searchFunds(funds, 'kusa').map((f) => f.code)).toEqual(['K-USARMF', 'K-USA-A(A)'])
    expect(searchFunds(funds, 'ตราสารหนี้ระยะสั้น').map((f) => f.code)).toContain('SCBSFF')
    expect(searchFunds(funds, 'rmf', 3)).toHaveLength(3)
    expect(searchFunds(funds, '   ')).toEqual([])
    expect(searchFunds(funds, 'zzzz-nope')).toEqual([])
  })

  it('parses NAV history and trims it to the range', () => {
    const all = parseNav(fixture('finnomena-nav-1m.json'))
    expect(all[0]).toEqual({ date: '2026-11-03', close: 13.6017 })
    expect(all.at(-1)!.date).toBe('2026-12-03')
    expect(all.every((p, i) => i === 0 || p.date > all[i - 1]!.date)).toBe(true)
    const cut = parseNav(fixture('finnomena-nav-1m.json'), { from: '2026-11-05', to: '2026-11-09' })
    expect(cut.map((p) => p.date)).toEqual(['2026-11-05', '2026-11-06', '2026-11-09'])
  })

  it('MKT-07: an unknown fund is a ProviderError, not a crash', () => {
    expect(() => parseNav(fixture('finnomena-notfound.json'))).toThrow(ProviderError)
    expect(() => parseNav(fixture('finnomena-notfound.json'))).toThrow(/NOPE-XYZ/)
  })

  it('MKT-03: parses fund dividends with XD and pay dates', () => {
    const d = parseFundDividends(fixture('finnomena-dividend.json'), { from: '2025-01-01', to: '2026-12-31' })
    expect(d).toEqual([
      { xdDate: '2025-11-07', payDate: '2025-11-19', amount: 0.45 },
      { xdDate: '2026-05-12', payDate: '2026-05-22', amount: 0.7 },
      { xdDate: '2026-11-10', payDate: '2026-11-20', amount: 0.22 },
    ])
  })

  it('MKT-04: maps fund facts — type, policy, risk level, fees, tax status', () => {
    const d = parseFundDetail(fixture('finnomena-detail-rmf.json'))
    expect(d).toMatchObject({
      name: 'กองทุนเปิดเค หุ้นยูเอส ดัชนีเอ็นดีคิว 100 เพื่อการเลี้ยงชีพ',
      amc: 'KASSET', category: 'US Equity', riskLevel: 6, fundType: 'RMF', taxEligible: true, assetClass: 'FUND_EQUITY',
      providerRef: { finnomenaId: 'F00001NJ4V', finnomenaCode: 'K-USXNDQRMF' },
    })
    expect(d.meta).toMatchObject({
      feeFrontPct: 0, feeBackPct: 2, feeMgmtPct: 3.21, expenseRatioPct: 0.71, dividendPolicy: 'ไม่จ่าย',
      nameEn: 'K US Equity NDQ 100 Index RMF', inceptionDate: '2024-09-18', secActive: true,
    })
    expect(String(d.meta!.policy)).toContain('Invesco NASDAQ 100 ETF')

    const mm = parseFundDetail(fixture('finnomena-detail-mm.json'))
    expect(mm).toMatchObject({ amc: 'KSAM', riskLevel: 1, fundType: null, taxEligible: false, assetClass: 'MONEY_MARKET' })
    expect(() => parseFundDetail(fixture('finnomena-notfound.json'))).toThrow(ProviderError)
  })

  it('picks the smallest NAV range that covers the window', () => {
    const today = '2026-12-05'
    expect(navRangeFor('2026-11-25', today)).toBe('1M')
    expect(navRangeFor('2026-10-01', today)).toBe('3M')
    expect(navRangeFor('2026-07-01', today)).toBe('6M')
    expect(navRangeFor('2026-01-01', today)).toBe('1Y')
    expect(navRangeFor('2024-06-01', today)).toBe('3Y')
    expect(navRangeFor('2021-12-20', today)).toBe('5Y')
    expect(navRangeFor('2015-01-01', today)).toBe('MAX')
  })
})

describe('MKT-04: fund type / asset class derivation', () => {
  it.each([
    ['K-USXNDQRMF', '', 'RMF'],
    ['SCBRMS&P500', 'กองทุนเปิดไทยพาณิชย์หุ้นยูเอส เพื่อการเลี้ยงชีพ', 'RMF'], // SCB codes say "RM", the name decides
    ['KT-US RMF', '', 'RMF'],
    ['K-TNZ-ThaiESG', 'กองทุนเปิดเค Target Net Zero หุ้นไทย', 'THAIESG'],
    ['B-TOP-THAIESG', '', 'THAIESG'],
    ['KKP GB THAI ESG', '', 'THAIESG'],
    ['ONE-THAIESGX-L', '', 'THAIESGX'], // ESGX wins over ESG
    ['HIDIV-ESGXLTF', '', 'THAIESGX'], // a converted LTF class is Thai ESG Extra now
    ['SCBT70X(LTFA)', 'กองทุนเปิดไทยพาณิชย์ ผสม 70 ไทยเพื่อความยั่งยืนแบบพิเศษ ชนิดเงินลงทุนเดิมแบบสะสมมูลค่า', 'THAIESGX'],
    ['KFCASHSSF', '', 'SSF'],
    ['SCB70-SSFX', '', 'SSF'],
    ['KKP SET50 ESG-SSFX', '', 'SSF'], // "ESG" + "SSFX" is not Thai ESG Extra
    ['TDEQFOCUS-A', 'กองทุนเปิด ทิสโก้ หุ้นระยะยาวปันผล', 'LTF'],
    ['KFCASH-A', 'กองทุนเปิดกรุงศรีตราสารเงิน ชนิดสะสมมูลค่า', null],
    ['K-USA-A(A)', '', null],
  ])('%s → %s', (code, name, expected) => {
    expect(deriveFundType(code, name)).toBe(expected)
  })

  it('agrees with the provider on every recorded fund that has a tax type', () => {
    expect(fundTypeFromProvider('RMF')).toBe('RMF')
    expect(fundTypeFromProvider('TESG')).toBe('THAIESG')
    expect(fundTypeFromProvider('TESGX')).toBe('THAIESGX')
    expect(fundTypeFromProvider('SSF')).toBe('SSF')
    expect(fundTypeFromProvider(' ltf ')).toBe('LTF')
    expect(fundTypeFromProvider('')).toBeNull()
    expect(fundTypeFromProvider(null)).toBeNull()
  })

  it('every tax type except the retired LTF counts as a tax-saving class', () => {
    expect(['RMF', 'THAIESG', 'THAIESGX', 'SSF'].every(isTaxEligibleType)).toBe(true)
    expect(isTaxEligibleType('LTF')).toBe(false)
    expect(isTaxEligibleType(null)).toBe(false)
  })

  it.each([
    ['Money Market General', 'Fixed Income', 'MONEY_MARKET'],
    ['Money Market Government', 'Fixed Income', 'MONEY_MARKET'],
    ['Short Term General Bond', 'Fixed Income', 'FUND_SHORT_BOND'],
    ['Short Term Government Bond', 'Fixed Income', 'FUND_SHORT_BOND'],
    ['Mid Term General Bond', 'Fixed Income', 'FUND_FIXED_INCOME'],
    ['Global Bond Fully F/X Hedge', 'Fixed Income', 'FUND_FIXED_INCOME'],
    ['High Yield Bond', undefined, 'FUND_FIXED_INCOME'],
    ['Aggressive Allocation', 'Allocation', 'FUND_MIXED'],
    ['Foreign Investment Allocation', undefined, 'FUND_MIXED'],
    ['US Equity', 'Equity', 'FUND_EQUITY'],
    ['Fund of Property Fund - Thai', 'Property, Infrastructure , REITs', 'FUND_EQUITY'],
    ['Commodities Precious Metals', 'Commodities', 'FUND_EQUITY'],
    ['Miscellaneous', 'Miscellaneous', 'FUND_EQUITY'],
    [null, null, 'FUND_EQUITY'],
  ])('%s (%s) → %s', (category, broad, expected) => {
    expect(assetClassFromAimc(category, broad)).toBe(expected)
  })

  it('classifies every recorded AIMC category into the expected bucket counts', () => {
    const cats = [...parseCategories(fixture('finnomena-categories.json')).values()]
    const count = (cls: string) => cats.filter((c) => assetClassFromAimc(c.nameEn, c.broadEn) === cls).length
    expect(count('MONEY_MARKET')).toBe(2)
    expect(count('FUND_SHORT_BOND')).toBe(2)
    expect(count('FUND_FIXED_INCOME')).toBe(8)
    expect(count('FUND_MIXED')).toBe(4)
    expect(count('FUND_EQUITY')).toBe(cats.length - 16)
  })
})

describe('mock provider (MARKET_DATA_MODE=mock, all tests)', () => {
  const inst = (symbol: string) => ({ symbol, market: 'US' as const, currency: 'USD' as const, providerRef: {} })

  it('is deterministic: the close of a symbol on a date never depends on the range asked', async () => {
    const a = await mockProvider.history(inst('AAPL'), '2026-01-01', '2026-03-31')
    const b = await mockProvider.history(inst('AAPL'), '2026-03-01', '2026-06-30')
    const march = (xs: { date: string; close: number }[]) => xs.filter((c) => c.date.startsWith('2026-03'))
    expect(march(a.closes)).toEqual(march(b.closes))
    expect(a.closes.find((c) => c.date === '2026-03-02')!.close).toBe(mockClose('AAPL', '2026-03-02'))
    expect((await mockProvider.history(inst('MSFT'), '2026-03-02', '2026-03-02')).closes[0]!.close).not.toBe(mockClose('AAPL', '2026-03-02'))
  })

  it('has one close per weekday and none before the epoch', async () => {
    const r = await mockProvider.history(inst('AAPL'), '2026-06-01', '2026-06-14')
    expect(r.closes.map((c) => c.date)).toEqual([
      '2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05', '2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11', '2026-06-12',
    ])
    expect(mockClose('AAPL', '2026-06-06')).toBeUndefined()
    expect((await mockProvider.history(inst('AAPL'), '2018-12-01', '2019-01-04')).closes[0]!.date >= MOCK_EPOCH).toBe(true)
  })

  it('FAIL* throws, EMPTY* has no data', async () => {
    await expect(mockProvider.history(inst('FAILCO'), '2026-06-01', '2026-06-05')).rejects.toThrow(ProviderError)
    await expect(mockProvider.dividends(inst('FAILCO'), '2026-06-01', '2026-06-05')).rejects.toThrow(/unavailable/)
    expect((await mockProvider.history(inst('EMPTYCO'), '2026-06-01', '2026-06-05')).closes).toEqual([])
    expect(await mockProvider.quote(inst('EMPTYCO'))).toBeNull()
  })

  it('pays quarterly dividends for dividend payers only', () => {
    const d = mockDividends('KO', '2026-01-01', '2026-12-31')
    expect(d.map((x) => x.xdDate)).toEqual(['2026-03-16', '2026-06-15', '2026-09-15', '2026-12-15'])
    expect(d[0]!.payDate).toBe('2026-03-30')
    expect(d.every((x) => x.amount > 0)).toBe(true)
    expect(mockDividends('AAPL', '2026-01-01', '2026-12-31')).toEqual([])
    expect(mockDividends('DIVCO', '2026-06-01', '2026-06-30')).toHaveLength(1)
  })

  it('searches its catalogue and knows fund peers', async () => {
    expect(mockSearch('ptt').map((c) => `${c.market}:${c.symbol}`)).toEqual(['SET:PTT'])
    expect(mockSearch('k-us', { market: 'TH_FUND' }).map((c) => c.symbol)).toEqual(['K-USXNDQRMF', 'K-USARMF', 'K-USA-A(A)'])
    expect(mockSearch('apple', { market: 'SET' })).toEqual([])
    expect(await mockProvider.search('')).toEqual([])
    expect(mockFundPeers('K-USXNDQRMF').map((c) => c.symbol)).toEqual(['K-USARMF', 'SCBRMS&P500', 'KFUSRMF'])
    expect(mockFundPeers('NOPE')).toEqual([])
    const usd = await mockProvider.usdThb('2026-06-01', '2026-06-05')
    expect(usd).toHaveLength(5)
    expect(usd.every((p) => p.close >= 31 && p.close <= 38)).toBe(true)
  })

  it('gives fund facts for catalogue funds only', async () => {
    const d = await mockProvider.details({ symbol: 'KFCASH-A', market: 'TH_FUND', currency: 'THB', providerRef: {} })
    expect(d).toMatchObject({ amc: 'KSAM', riskLevel: 1, fundType: null, taxEligible: false })
    expect(await mockProvider.details(inst('AAPL'))).toBeNull()
  })
})

describe('provider registry and plumbing', () => {
  it('uses the mock provider under test and never fetches manual / cash / deposit instruments', () => {
    expect(marketDataMode()).toBe('mock')
    expect(providerFor({ market: 'US' })!.id).toBe('mock')
    expect(providerFor({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })!.id).toBe('mock')
    expect(providerFor({ market: 'US', manualPrice: true })).toBeNull()
    expect(providerFor({ market: 'CASH' })).toBeNull()
    expect(providerFor({ market: 'TH_FUND', assetClass: 'DEPOSIT' })).toBeNull()
    expect(isMarketPriced({ market: 'SET', assetClass: 'EQUITY', manualPrice: false })).toBe(true)
    expect(searchProviders('CASH')).toEqual([])
    expect(searchProviders().map((p) => p.id)).toEqual(['mock'])
  })

  it('routes each market to its live source when MARKET_DATA_MODE=live', () => {
    const before = process.env.MARKET_DATA_MODE
    process.env.MARKET_DATA_MODE = 'live'
    try {
      expect(providerFor({ market: 'US' })!.id).toBe('yahoo')
      expect(providerFor({ market: 'SET' })!.id).toBe('yahoo')
      expect(providerFor({ market: 'INDEX' })!.id).toBe('yahoo')
      expect(providerFor({ market: 'TH_FUND' })!.id).toBe('finnomena')
      expect(providerFor({ market: 'TH_FUND', manualPrice: true })).toBeNull()
      expect(searchProviders().map((p) => p.id)).toEqual(['yahoo', 'finnomena'])
      expect(searchProviders('TH_FUND').map((p) => p.id)).toEqual(['finnomena'])
      expect(searchProviders('SET').map((p) => p.id)).toEqual(['yahoo'])
    } finally {
      if (before === undefined) delete process.env.MARKET_DATA_MODE
      else process.env.MARKET_DATA_MODE = before
    }
  })

  it('refuses to touch the network inside tests', async () => {
    await expect(fetchJson('https://query1.finance.yahoo.com/v8/finance/chart/AAPL')).rejects.toThrow(/network access is disabled in tests/)
  })

  it('cleanFloat removes float32 noise without losing real digits', () => {
    expect(cleanFloat(37.400001525878906)).toBe(37.4)
    expect(cleanFloat(7297.06982421875)).toBe(7297.07)
    expect(cleanFloat(0.53)).toBe(0.53)
    expect(cleanFloat(34.02000045776367)).toBe(34.02)
  })

  it('mapLimit keeps order and never runs more than the limit at once', async () => {
    let running = 0
    let peak = 0
    const out = await mapLimit([5, 1, 4, 2, 3, 6, 7], 3, async (n) => {
      peak = Math.max(peak, ++running)
      await new Promise((r) => setTimeout(r, n))
      running--
      return n * 2
    })
    expect(out).toEqual([10, 2, 8, 4, 6, 12, 14])
    expect(peak).toBeLessThanOrEqual(3)
    expect(await mapLimit([], 4, async (x) => x)).toEqual([])
  })

  it('withTimeout rejects a slow promise and passes a fast one through', async () => {
    await expect(withTimeout(new Promise((r) => setTimeout(r, 200)), 10, 'slow thing')).rejects.toThrow(/slow thing timed out/)
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7)
  })
})
