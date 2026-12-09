/**
 * Deterministic offline provider — `MARKET_DATA_MODE=mock` and every test. No network, no
 * clock-dependent randomness: the close of a symbol on a date is a pure function of both,
 * so two runs (or two date ranges) always agree.
 *
 *  - one close per weekday, a seeded random walk starting at MOCK_EPOCH;
 *  - a symbol starting with `FAIL` always throws (lets tests exercise MKT-07);
 *  - a symbol starting with `EMPTY` answers with no data;
 *  - quarterly dividends (15 Mar / Jun / Sep / Dec) for every symbol starting with `DIV`
 *    and for the dividend payers in the catalogue.
 */
import { addDays, eachDay, toDate, todayBkk, type ISODate } from '@/domain/dates'
import type { Market } from '@/domain/enums'
import { EMPTY_FUNDAMENTALS, type Fundamentals } from '@/domain/fundamentals'
import type { InstrumentCandidate } from '../index'
import { assetClassFromAimc, deriveFundType, isTaxEligibleType } from './fund-classify'
import {
  ProviderError,
  type ClosePoint,
  type DividendPoint,
  type FundamentalsProvider,
  type FxProvider,
  type InstrumentDetails,
  type MarketDataProvider,
  type ProviderInstrument,
} from './types'

export const MOCK_EPOCH: ISODate = '2019-01-01'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7)
const isWeekday = (d: ISODate) => {
  const wd = toDate(d).getUTCDay()
  return wd !== 0 && wd !== 6
}

type Listing = {
  symbol: string
  market: Market
  name: string
  sector?: string
  etf?: boolean
  /** funds */
  amc?: string
  category?: string
  broad?: string
  riskLevel?: number
  dividend?: boolean
}

/** A small, realistic universe so search / peers work offline. */
export const MOCK_CATALOGUE: Listing[] = [
  { symbol: 'AAPL', market: 'US', name: 'Apple Inc.', sector: 'Technology' },
  { symbol: 'MSFT', market: 'US', name: 'Microsoft Corporation', sector: 'Technology' },
  { symbol: 'NVDA', market: 'US', name: 'NVIDIA Corporation', sector: 'Technology' },
  { symbol: 'KO', market: 'US', name: 'The Coca-Cola Company', sector: 'Consumer Defensive', dividend: true },
  { symbol: 'VOO', market: 'US', name: 'Vanguard S&P 500 ETF', etf: true, dividend: true },
  { symbol: 'QQQ', market: 'US', name: 'Invesco QQQ Trust', etf: true },
  { symbol: 'PTT', market: 'SET', name: 'PTT Public Company Limited', sector: 'Energy', dividend: true },
  { symbol: 'KBANK', market: 'SET', name: 'Kasikornbank Public Company Limited', sector: 'Financial Services', dividend: true },
  { symbol: 'ADVANC', market: 'SET', name: 'Advanced Info Service Public Company Limited', sector: 'Communication Services', dividend: true },
  { symbol: '^GSPC', market: 'INDEX', name: 'S&P 500' },
  { symbol: '^SET.BK', market: 'INDEX', name: 'SET Index' },
  { symbol: 'K-USXNDQRMF', market: 'TH_FUND', name: 'กองทุนเปิดเค หุ้นยูเอส ดัชนีเอ็นดีคิว 100 เพื่อการเลี้ยงชีพ', amc: 'KASSET', category: 'US Equity', broad: 'Equity', riskLevel: 6 },
  { symbol: 'K-USARMF', market: 'TH_FUND', name: 'กองทุนเปิดเค ยูเอสเอ หุ้นทุนเพื่อการเลี้ยงชีพ', amc: 'KASSET', category: 'US Equity', broad: 'Equity', riskLevel: 6 },
  { symbol: 'SCBRMS&P500', market: 'TH_FUND', name: 'กองทุนเปิดไทยพาณิชย์หุ้นยูเอส เพื่อการเลี้ยงชีพ', amc: 'SCBAM', category: 'US Equity', broad: 'Equity', riskLevel: 6 },
  { symbol: 'KFUSRMF', market: 'TH_FUND', name: 'กองทุนเปิดกรุงศรียูเอสอิควิตี้เพื่อการเลี้ยงชีพ', amc: 'KSAM', category: 'US Equity', broad: 'Equity', riskLevel: 6 },
  { symbol: 'K-USA-A(A)', market: 'TH_FUND', name: 'กองทุนเปิดเค ยูเอสเอ หุ้นทุน-A ชนิดสะสมมูลค่า', amc: 'KASSET', category: 'US Equity', broad: 'Equity', riskLevel: 6 },
  { symbol: 'K-TNZ-ThaiESG', market: 'TH_FUND', name: 'กองทุนเปิดเค Target Net Zero หุ้นไทย', amc: 'KASSET', category: 'Equity Large Cap', broad: 'Equity', riskLevel: 6 },
  { symbol: 'B-TOP-THAIESG', market: 'TH_FUND', name: 'กองทุนรวมบัวหลวงทศพลไทยเพื่อความยั่งยืน', amc: 'BBLAM', category: 'Equity Large Cap', broad: 'Equity', riskLevel: 6 },
  { symbol: 'KFCASH-A', market: 'TH_FUND', name: 'กองทุนเปิดกรุงศรีตราสารเงิน ชนิดสะสมมูลค่า', amc: 'KSAM', category: 'Money Market Government', broad: 'Fixed Income', riskLevel: 1 },
  { symbol: 'SCBSFF', market: 'TH_FUND', name: 'กองทุนเปิดไทยพาณิชย์ตราสารหนี้ระยะสั้น', amc: 'SCBAM', category: 'Short Term General Bond', broad: 'Fixed Income', riskLevel: 4 },
]

function candidateOf(l: Listing): InstrumentCandidate {
  if (l.market === 'TH_FUND') {
    const fundType = deriveFundType(l.symbol, l.name)
    return {
      symbol: l.symbol,
      market: l.market,
      name: l.name,
      currency: 'THB',
      assetClass: assetClassFromAimc(l.category, l.broad),
      amc: l.amc ?? null,
      category: l.category ?? null,
      fundType,
      taxEligible: isTaxEligibleType(fundType),
      riskLevel: l.riskLevel ?? null,
      providerRef: { finnomenaCode: l.symbol },
      source: 'mock',
    }
  }
  const thai = l.market === 'SET' || l.market === 'MAI' || l.symbol.endsWith('.BK')
  return {
    symbol: l.symbol,
    market: l.market,
    name: l.name,
    currency: thai ? 'THB' : 'USD',
    assetClass: l.market === 'INDEX' ? 'OTHER' : l.etf ? 'ETF' : 'EQUITY',
    sector: l.etf ? 'ETF' : (l.sector ?? null),
    providerRef: { yahoo: l.market === 'SET' ? `${l.symbol}.BK` : l.symbol },
    source: 'mock',
  }
}

export function mockSearch(query: string, opts: { market?: Market; limit?: number } = {}): InstrumentCandidate[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return MOCK_CATALOGUE.filter((l) => !opts.market || l.market === opts.market)
    .filter((l) => l.symbol.toLowerCase().includes(q) || l.name.toLowerCase().includes(q))
    .slice(0, opts.limit ?? 20)
    .map(candidateOf)
}

/** Catalogue funds in the same category with the same tax fund type (for `findPeerCandidates`). */
export function mockFundPeers(symbol: string): InstrumentCandidate[] {
  const self = MOCK_CATALOGUE.find((l) => l.symbol === symbol && l.market === 'TH_FUND')
  if (!self) return []
  const type = deriveFundType(self.symbol, self.name)
  return MOCK_CATALOGUE.filter(
    (l) => l.market === 'TH_FUND' && l.symbol !== symbol && l.category === self.category && deriveFundType(l.symbol, l.name) === type,
  ).map(candidateOf)
}

/* ───────────────────────────── deterministic series ───────────────────────────── */

const seriesCache = new Map<string, { through: ISODate; closes: Map<ISODate, number> }>()

/** The whole walk of a symbol from MOCK_EPOCH through `through` (memoised, extended on demand). */
function walk(symbol: string, through: ISODate): Map<ISODate, number> {
  const hit = seriesCache.get(symbol)
  if (hit && hit.through >= through) return hit.closes
  const seed = hash(symbol)
  const rnd = mulberry32(seed)
  const fund = /RMF|ESG|SSF|CASH|SFF|-A\b/i.test(symbol)
  const vol = /CASH|SFF/i.test(symbol) ? 0.0003 : fund ? 0.008 : 0.014
  const dp = fund ? 4 : 2
  let p = symbol === 'USDTHB' ? 34 : symbol === '^VIX' ? 18 : 10 + (seed % 290)
  const closes = new Map<ISODate, number>()
  for (const d of eachDay(MOCK_EPOCH, through)) {
    if (!isWeekday(d)) continue
    p = Math.max(0.05, p * (1 + 0.0003 + vol * (rnd() + rnd() + rnd() - 1.5)))
    if (symbol === 'USDTHB') p = Math.min(38, Math.max(31, p - (p - 34) * 0.01))
    // a fear gauge hovers around the high teens instead of drifting like a price
    if (symbol === '^VIX') p = Math.min(45, Math.max(11, p - (p - 18) * 0.05))
    closes.set(d, Number(p.toFixed(dp)))
  }
  if (seriesCache.size > 500) seriesCache.clear()
  seriesCache.set(symbol, { through, closes })
  return closes
}

/** The mock close of `symbol` on `date` (undefined on weekends) — handy for test expectations. */
export function mockClose(symbol: string, date: ISODate): number | undefined {
  return walk(symbol, date > todayBkk() ? date : todayBkk()).get(date)
}

function closesBetween(symbol: string, from: ISODate, to: ISODate): ClosePoint[] {
  if (/^FAIL/i.test(symbol)) throw new ProviderError(`mock provider: ${symbol} is unavailable`, { provider: 'mock', retryable: true })
  if (/^EMPTY/i.test(symbol)) return []
  const start = from < MOCK_EPOCH ? MOCK_EPOCH : from
  const all = walk(symbol, to)
  const out: ClosePoint[] = []
  for (const d of eachDay(start, to)) {
    const close = all.get(d)
    if (close === undefined) continue
    const volume = mockVolume(symbol, d)
    out.push(volume === null ? { date: d, close } : { date: d, close, volume })
  }
  return out
}

const tradesVolume = (symbol: string) => symbol !== 'USDTHB' && !symbol.startsWith('^') && !/RMF|ESG|SSF|CASH|SFF|-A\b/i.test(symbol)

/** Units traded on a day — listed stocks / ETFs only (funds, indices and FX report none). */
export function mockVolume(symbol: string, date: ISODate): number | null {
  if (!tradesVolume(symbol)) return null
  return 500_000 + (hash(`${symbol}:${date}`) % 4_500_000)
}

function paysDividends(symbol: string): boolean {
  return /^DIV/i.test(symbol) || MOCK_CATALOGUE.some((l) => l.symbol === symbol && l.dividend)
}

export function mockDividends(symbol: string, from: ISODate, to: ISODate): DividendPoint[] {
  if (/^FAIL/i.test(symbol)) throw new ProviderError(`mock provider: ${symbol} is unavailable`, { provider: 'mock', retryable: true })
  if (!paysDividends(symbol)) return []
  const out: DividendPoint[] = []
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) {
    for (const month of ['03', '06', '09', '12']) {
      let xd: ISODate = `${year}-${month}-15`
      while (!isWeekday(xd)) xd = addDays(xd, 1)
      if (xd < from || xd > to || xd < MOCK_EPOCH) continue
      const close = walk(symbol, xd).get(xd) ?? 0
      out.push({ xdDate: xd, payDate: addDays(xd, 14), amount: Number((close * 0.008).toFixed(4)) })
    }
  }
  return out
}

const keyOf = (inst: ProviderInstrument) => inst.symbol

/* ───────────────────────────── fundamentals ───────────────────────────── */

/**
 * Deterministic statements for a symbol: four fiscal years to last December and five quarters,
 * growing at a per-symbol rate. `FAIL…` throws, `EMPTY…` has no lines, `LOSS…` loses money.
 */
export function mockFundamentals(symbol: string, today: ISODate = todayBkk(), currency = 'USD'): Fundamentals {
  if (/^FAIL/i.test(symbol)) throw new ProviderError(`mock provider: ${symbol} is unavailable`, { provider: 'mock', retryable: true })
  if (/^EMPTY/i.test(symbol)) return structuredClone(EMPTY_FUNDAMENTALS)
  const seed = hash(symbol)
  const growth = 1 + (4 + (seed % 22)) / 100
  const margin = /^LOSS/i.test(symbol) ? -0.05 : (8 + (seed % 18)) / 100
  const lastYear = Number(today.slice(0, 4)) - 1
  const revenueNow = 1_000_000_000 * (1 + (seed % 40))
  const years = [3, 2, 1, 0].map((back) => ({ asOf: `${lastYear - back}-12-31`, revenue: revenueNow / growth ** back }))
  const line = (f: (y: (typeof years)[number]) => number) => years.map((y) => ({ asOf: y.asOf, value: Math.round(f(y)) }))
  // quarter ends on or before today, newest last
  const quarterEnds: ISODate[] = []
  for (let y = lastYear + 1; y >= lastYear - 1 && quarterEnds.length < 5; y--) {
    for (const md of ['12-31', '09-30', '06-30', '03-31']) {
      const d = `${y}-${md}`
      if (d <= today && quarterEnds.length < 5) quarterEnds.push(d)
    }
  }
  quarterEnds.reverse()
  const quarters = quarterEnds.map((asOf, i) => ({ asOf, k: i - (quarterEnds.length - 1) }))
  const pe = 10 + (seed % 25)
  const shares = 100_000_000 * (1 + (seed % 9))
  return {
    currency,
    annual: {
      revenue: line((y) => y.revenue),
      netIncome: line((y) => y.revenue * margin),
      equity: line((y) => y.revenue * 0.6),
      totalDebt: line((y) => y.revenue * 0.3),
      freeCashFlow: line((y) => y.revenue * margin * 0.9),
      operatingCashFlow: line((y) => y.revenue * margin * 1.2),
      dividendsPaid: line((y) => (paysDividends(symbol) ? Math.abs(y.revenue * margin) * 0.45 : 0)).filter((p) => p.value > 0),
      shares: line(() => shares),
      totalAssets: line((y) => y.revenue * 1.2),
      currentAssets: line((y) => y.revenue * 0.4),
      currentLiabilities: line((y) => y.revenue * 0.25),
      grossProfit: line((y) => y.revenue * (Math.max(margin, 0) + 0.25)),
      longTermDebt: line((y) => y.revenue * 0.25),
      ebit: line((y) => y.revenue * margin * 1.3),
    },
    quarterly: {
      revenue: quarters.map((q) => ({ asOf: q.asOf, value: Math.round((revenueNow / 4) * growth ** (q.k / 4)) })),
      equity: quarters.map((q) => ({ asOf: q.asOf, value: Math.round(revenueNow * 0.6) })),
      shares: quarters.map((q) => ({ asOf: q.asOf, value: shares })),
      netIncome: quarters.map((q) => ({ asOf: q.asOf, value: Math.round(((revenueNow * margin) / 4) * growth ** (q.k / 4)) })),
      operatingIncome: quarters.map((q) => ({ asOf: q.asOf, value: Math.round(((revenueNow * margin * 1.3) / 4) * growth ** (q.k / 4)) })),
      pe: margin > 0 ? quarters.map((q) => ({ asOf: q.asOf, value: pe + q.k })) : [],
      pb: quarters.map((q) => ({ asOf: q.asOf, value: Number((1 + (seed % 50) / 10).toFixed(2)) })),
      ps: quarters.map((q) => ({ asOf: q.asOf, value: Number((0.5 + (seed % 60) / 10).toFixed(2)) })),
    },
    ttmNetIncome: { asOf: quarterEnds.at(-1) ?? `${lastYear}-12-31`, value: Math.round(revenueNow * margin) },
  }
}

export const mockFundamentalsProvider: FundamentalsProvider = {
  id: 'mock',
  async fundamentals(inst) {
    return mockFundamentals(keyOf(inst), todayBkk(), inst.currency)
  },
}

export const mockProvider: MarketDataProvider & FxProvider = {
  id: 'mock',

  async history(inst, from, to) {
    const closes = closesBetween(keyOf(inst), from, to)
    return { closes, dividends: mockDividends(keyOf(inst), from, to), info: {} }
  },

  async quote(inst) {
    const today = todayBkk()
    return closesBetween(keyOf(inst), addDays(today, -7), today).at(-1) ?? null
  },

  async dividends(inst, from, to) {
    return mockDividends(keyOf(inst), from, to)
  },

  async search(query, opts = {}) {
    return mockSearch(query, opts)
  },

  async details(inst): Promise<InstrumentDetails | null> {
    const l = MOCK_CATALOGUE.find((x) => x.symbol === inst.symbol && x.market === inst.market)
    if (!l || l.market !== 'TH_FUND') return null
    const c = candidateOf(l)
    return {
      amc: c.amc,
      category: c.category,
      riskLevel: c.riskLevel,
      fundType: c.fundType,
      taxEligible: c.taxEligible,
      meta: { policy: 'นโยบายตัวอย่างจากข้อมูลจำลอง', feeFrontPct: 0.5, feeBackPct: 0, feeMgmtPct: 0.8, dividendPolicy: 'ไม่จ่าย' },
    }
  },

  async usdThb(from, to) {
    return closesBetween('USDTHB', from, to)
  },
}
