/**
 * `npm run seed:demo` — demo owner + realistic data for every module (DoD #3).
 *
 *   npm run seed:demo             create/refresh demo data (keeps the user)
 *   npm run seed:demo -- --reset  wipe the demo user's data first
 *   npm run seed:demo -- --live   use REAL market history (needs network): prices, USD/THB and dividends
 *                                 are fetched first, so every demo trade is booked at the real close of
 *                                 its trade date and dividends follow the real XD calendar.
 *                                 This is the DEFAULT when MARKET_DATA_MODE=live (see below).
 *   npm run seed:demo -- --offline  force the synthetic random walk even in a live environment
 *
 * Login: demo@portracker.local / demo-portracker-2026
 *
 * Without --live prices are a seeded random walk, so the data set is deterministic and works
 * offline. With --live an instrument the provider cannot serve falls back to that random walk.
 *
 * Why live is the default in a live environment: the first live price run replaces the walk with
 * real history from its first day (`refreshPrices`), but the demo trades stay booked at the walk's
 * prices. Cost basis and market prices then disagree — lots show −50 % or +50 % on day one and the
 * TWR jumps on every trade date. Seeding on real history keeps trades and prices consistent.
 * Module seeds live in scripts/seed/<module>.ts and export `seed(ctx)`; they are picked up
 * automatically (see MODULE_SEEDS).
 */
import { and, asc, eq, gte, inArray, ne, notInArray } from 'drizzle-orm'
import { db } from '@/db'
import {
  bucketLadderRules,
  buckets,
  dividendEvents,
  fxRates,
  goalAllocations,
  goals,
  instruments,
  investmentPolicies,
  portfolios,
  priceHistory,
  taxProfiles,
  theses,
  transactions,
  user,
  userSettings,
  watchlistItems,
} from '@/db/schema'
import { DEFAULT_LADDER } from '@/domain/defaults'
import { addDays, addMonths, diffDays, eachDay, toDate, todayBkk, type ISODate } from '@/domain/dates'
import type { GoalPlan } from '@/domain/goal-plan'
import { hash, mulberry32 } from '@/domain/random'
import type { AssetClass, Currency, Market, TransactionType } from '@/domain/enums'
import { auth } from '@/server/auth'
import { seedUserDefaults } from '@/server/core/defaults'
import { rebuildSnapshots } from '@/server/core/snapshots'

export const DEMO_EMAIL = 'demo@portracker.local'
export const DEMO_PASSWORD = 'demo-portracker-2026'

const args = new Set(process.argv.slice(2))
const TODAY = todayBkk()
const START: ISODate = '2024-01-02'
/**
 * --live: book the demo on real market history instead of the synthetic random walk. Default
 * whenever the environment itself runs on live market data (its price jobs would replace the
 * walk anyway); --offline forces the walk.
 */
const LIVE = args.has('--live') || (!args.has('--offline') && process.env.MARKET_DATA_MODE === 'live')
if (!LIVE && process.env.MARKET_DATA_MODE === 'live') {
  console.warn('  ! --offline in a live environment: the next live price run will replace the synthetic prices and the demo trades will no longer match them.')
}
const SYNTHETIC = 'synthetic'
// Without --live nothing may reach the network: any market call a module seed makes is served
// by the deterministic mock provider, whatever .env says.
if (!LIVE) process.env.MARKET_DATA_MODE = 'mock'

/* ───────────── deterministic synthetic market ───────────── */

const isWeekday = (d: ISODate) => {
  const wd = toDate(d).getUTCDay()
  return wd !== 0 && wd !== 6
}

type Def = {
  symbol: string
  market: Market
  name: string
  currency: Currency
  assetClass: AssetClass
  sector?: string
  yahoo?: string
  finnomenaCode?: string
  fundType?: string
  category?: string
  amc?: string
  riskLevel?: number
  /** price at START, annual drift, annual vol */
  p0: number
  mu: number
  vol: number
  /** optional late slump: from `at` fraction of the series, apply extra annual drift */
  slump?: { at: number; mu: number }
}

const US = (symbol: string, name: string, sector: string, p0: number, mu: number, vol: number, assetClass: AssetClass = 'EQUITY', slump?: Def['slump']): Def => ({
  symbol, market: 'US', name, currency: 'USD', assetClass, sector, yahoo: symbol, p0, mu, vol, slump,
})
const TH = (symbol: string, name: string, sector: string, p0: number, mu: number, vol: number): Def => ({
  symbol, market: 'SET', name, currency: 'THB', assetClass: 'EQUITY', sector, yahoo: `${symbol}.BK`, p0, mu, vol,
})
const FUND = (symbol: string, name: string, amc: string, assetClass: AssetClass, category: string, p0: number, mu: number, vol: number, extra: Partial<Def> = {}): Def => ({
  symbol, market: 'TH_FUND', name, currency: 'THB', assetClass, amc, category, finnomenaCode: symbol, p0, mu, vol, ...extra,
})

const DEFS: Def[] = [
  US('AAPL', 'Apple Inc.', 'Technology', 185, 0.16, 0.24),
  US('MSFT', 'Microsoft Corporation', 'Technology', 375, 0.15, 0.22),
  US('NVDA', 'NVIDIA Corporation', 'Technology', 48, 0.55, 0.45),
  US('GOOGL', 'Alphabet Inc. Class A', 'Communication Services', 140, 0.2, 0.27),
  US('AMZN', 'Amazon.com, Inc.', 'Consumer Discretionary', 150, 0.18, 0.29),
  US('META', 'Meta Platforms, Inc.', 'Communication Services', 350, 0.25, 0.33),
  US('TSLA', 'Tesla, Inc.', 'Consumer Discretionary', 248, 0.05, 0.55, 'EQUITY', { at: 0.8, mu: -0.9 }),
  US('VOO', 'Vanguard S&P 500 ETF', 'ETF', 436, 0.12, 0.14, 'ETF'),
  US('QQQ', 'Invesco QQQ Trust', 'ETF', 405, 0.15, 0.19, 'ETF'),
  US('KO', 'The Coca-Cola Company', 'Consumer Staples', 59, 0.05, 0.13),
  US('PLTR', 'Palantir Technologies Inc.', 'Technology', 17, 0.6, 0.6),
  US('DIS', 'The Walt Disney Company', 'Communication Services', 90, 0.02, 0.26),
  US('AMD', 'Advanced Micro Devices, Inc.', 'Technology', 138, 0.1, 0.45),
  US('COST', 'Costco Wholesale Corporation', 'Consumer Staples', 655, 0.14, 0.18),
  TH('PTT', 'บริษัท ปตท. จำกัด (มหาชน)', 'Energy', 35, 0.0, 0.16),
  TH('ADVANC', 'บริษัท แอดวานซ์ อินโฟร์ เซอร์วิส จำกัด (มหาชน)', 'Communication Services', 215, 0.12, 0.17),
  TH('KBANK', 'ธนาคารกสิกรไทย จำกัด (มหาชน)', 'Financials', 132, 0.08, 0.2),
  TH('CPALL', 'บริษัท ซีพี ออลล์ จำกัด (มหาชน)', 'Consumer Staples', 56, 0.02, 0.2),
  TH('SCB', 'บริษัท เอสซีบี เอกซ์ จำกัด (มหาชน)', 'Financials', 104, 0.07, 0.18),
  TH('TISCO', 'บริษัท ทิสโก้ไฟแนนเชียลกรุ๊ป จำกัด (มหาชน)', 'Financials', 98, 0.02, 0.1),
  // watch-list only (not held) — WATCH-05 demo
  US('AVGO', 'Broadcom Inc.', 'Technology', 110, 0.35, 0.38),
  TH('BDMS', 'บริษัท กรุงเทพดุสิตเวชการ จำกัด (มหาชน)', 'Health Care', 28, 0.02, 0.16),
  // followed only — "หุ้นที่ติดตาม" demo (scripts/seed/watch.ts)
  US('ASML', 'ASML Holding N.V.', 'Technology', 700, 0.1, 0.35),
  TH('AOT', 'บริษัท ท่าอากาศยานไทย จำกัด (มหาชน)', 'Industrials', 65, -0.12, 0.24),
  FUND('SCBRMS&P500', 'กองทุนเปิดไทยพาณิชย์ หุ้นยูเอส เพื่อการเลี้ยงชีพ', 'SCBAM', 'FUND_EQUITY', 'US Equity', 21.5, 0.12, 0.15, { fundType: 'RMF', riskLevel: 6 }),
  FUND('K-USXNDQRMF', 'กองทุนเปิดเค ยูเอส หุ้นทุน NDQ 100 Index เพื่อการเลี้ยงชีพ', 'KAsset', 'FUND_EQUITY', 'US Equity', 14.2, 0.15, 0.2, { fundType: 'RMF', riskLevel: 6 }),
  FUND('K-TNZ-ThaiESG', 'กองทุนเปิดเค Target Net Zero หุ้นไทยเพื่อความยั่งยืน', 'KAsset', 'FUND_EQUITY', 'Equity Large Cap', 10.0, -0.04, 0.14, { fundType: 'THAIESG', riskLevel: 6, slump: { at: 0.78, mu: -0.45 } }),
  FUND('B-TOP-THAIESG', 'กองทุนเปิดบัวหลวง Top-Ten ไทยเพื่อความยั่งยืน', 'BBLAM', 'FUND_EQUITY', 'Equity Large Cap', 10.0, 0.03, 0.13, { fundType: 'THAIESG', riskLevel: 6 }),
  FUND('KFCASH-A', 'กองทุนเปิดกรุงศรีตราสารเงิน-สะสมมูลค่า', 'Krungsri Asset', 'MONEY_MARKET', 'Money Market General', 13.6, 0.016, 0.001, { riskLevel: 1 }),
  FUND('SCBSFF', 'กองทุนเปิดไทยพาณิชย์ตราสารหนี้ระยะสั้น', 'SCBAM', 'FUND_SHORT_BOND', 'Short Term General Bond', 21.9, 0.021, 0.004, { riskLevel: 4 }),
]

function synthSeries(def: Def): Map<ISODate, number> {
  const rnd = mulberry32(hash(def.symbol))
  const gauss = () => {
    let u = 0
    for (let i = 0; i < 6; i++) u += rnd()
    return (u - 3) / Math.sqrt(0.5)
  }
  const days = eachDay(START, TODAY).filter(isWeekday)
  const out = new Map<ISODate, number>()
  let p = def.p0
  days.forEach((d, i) => {
    const mu = def.slump && i / days.length >= def.slump.at ? def.slump.mu : def.mu
    p = Math.max(0.01, p * (1 + mu / 252 + ((def.vol * 0.55) / Math.sqrt(252)) * gauss()))
    out.set(d, Number(p.toFixed(def.market === 'TH_FUND' ? 4 : 2)))
  })
  return out
}

function synthFx(): Map<ISODate, number> {
  const rnd = mulberry32(4242)
  const out = new Map<ISODate, number>()
  let r = 34.6
  for (const d of eachDay(addDays(START, -5), TODAY).filter(isWeekday)) {
    r = Math.min(37.5, Math.max(31.5, r * (1 + (rnd() - 0.5) * 0.006 - 0.00003)))
    out.set(d, Number(r.toFixed(4)))
  }
  return out
}

const onOrBefore = (series: Map<ISODate, number>, date: ISODate): number => {
  for (let d = date, i = 0; i < 10; i++, d = addDays(d, -1)) {
    const v = series.get(d)
    if (v !== undefined) return v
  }
  return [...series.values()][0]!
}

async function writeSynthetic(instrumentId: string, s: Map<ISODate, number>) {
  await db.delete(priceHistory).where(and(eq(priceHistory.instrumentId, instrumentId), eq(priceHistory.source, SYNTHETIC)))
  const rows = [...s].map(([date, close]) => ({ instrumentId, date, close: String(close), source: SYNTHETIC }))
  for (let i = 0; i < rows.length; i += 1000) await db.insert(priceHistory).values(rows.slice(i, i + 1000)).onConflictDoNothing()
}

async function writeSyntheticFx(fxSeries: Map<ISODate, number>) {
  const fxRows = [...fxSeries].map(([date, rate]) => ({ pair: 'USDTHB', date, rate: String(rate), source: SYNTHETIC }))
  for (let i = 0; i < fxRows.length; i += 1000) await db.insert(fxRates).values(fxRows.slice(i, i + 1000)).onConflictDoNothing()
}

type LiveDividend = { xdDate: ISODate; payDate: ISODate | null; amountPerUnit: number }

/** A real series must reach back to (about) the first demo trade to be usable for pricing it. */
const MIN_LIVE_POINTS = 60

/**
 * --live: fetches real prices, USD/THB, dividends and fund facts through the MKT module, then
 * swaps the real series into `series` / `fxSeries` (the maps the rest of the seed prices with).
 * Whatever a provider cannot serve keeps its synthetic walk, so the seed never fails half-way.
 * Returns the real dividend events per symbol.
 */
async function loadLiveMarket(
  defs: Def[],
  ids: Map<string, string>,
  series: Map<string, Map<ISODate, number>>,
  fxSeries: Map<ISODate, number>,
): Promise<Map<string, LiveDividend[]>> {
  process.env.MARKET_DATA_MODE = 'live'
  const { refreshDividends, refreshFundDetails, refreshFx, refreshPrices } = await import('@/server/market')
  const from = addDays(START, -14)
  const backfillDays = diffDays(from, TODAY)
  const instrumentIds = [...ids.values()]
  console.log(`  --live: fetching real history since ${from} for ${instrumentIds.length} instruments…`)

  const fxResult = await refreshFx({ backfillDays })
  const fxRows = await db
    .select({ date: fxRates.date, rate: fxRates.rate })
    .from(fxRates)
    .where(and(eq(fxRates.pair, 'USDTHB'), ne(fxRates.source, SYNTHETIC), gte(fxRates.date, from)))
    .orderBy(asc(fxRates.date))
  if (fxRows.length >= MIN_LIVE_POINTS) {
    fxSeries.clear()
    for (const r of fxRows) fxSeries.set(r.date, Number(r.rate))
    await db.delete(fxRates).where(and(eq(fxRates.pair, 'USDTHB'), eq(fxRates.source, SYNTHETIC)))
    console.log(`  ✓ USD/THB: ${fxRows.length} real rates (${fxRows[0]!.date} → ${fxRows.at(-1)!.date})`)
  } else {
    console.warn(`  ! USD/THB: no real rates (${fxResult.error ?? 'empty'}) — using the synthetic series`)
    await writeSyntheticFx(fxSeries)
  }

  const prices = await refreshPrices({ instrumentIds, backfillDays })
  const failed = new Map(prices.failed.map((f) => [f.instrumentId, f.error]))
  let real = 0
  for (const def of defs) {
    const id = ids.get(def.symbol)!
    const rows = await db
      .select({ date: priceHistory.date, close: priceHistory.close })
      .from(priceHistory)
      .where(and(eq(priceHistory.instrumentId, id), ne(priceHistory.source, SYNTHETIC), gte(priceHistory.date, from)))
      .orderBy(asc(priceHistory.date))
    if (rows.length >= MIN_LIVE_POINTS) {
      series.set(def.symbol, new Map(rows.map((r) => [r.date, Number(r.close)])))
      await db.delete(priceHistory).where(and(eq(priceHistory.instrumentId, id), eq(priceHistory.source, SYNTHETIC)))
      real += 1
      if (failed.has(id)) console.warn(`  ! ${def.symbol}: refresh failed (${failed.get(id)}) — using real history already stored`)
    } else {
      console.warn(`  ! ${def.symbol}: no real history (${failed.get(id) ?? `${rows.length} closes`}) — using the synthetic series`)
      await db.delete(priceHistory).where(eq(priceHistory.instrumentId, id))
      await writeSynthetic(id, series.get(def.symbol)!)
    }
  }
  console.log(`  ✓ prices: ${real}/${defs.length} instruments on real history (${prices.pricesWritten} closes fetched)`)

  const div = await refreshDividends({ instrumentIds, backfill: true })
  const facts = await refreshFundDetails({ instrumentIds, force: true })
  console.log(`  ✓ dividends: ${div.written} events${div.failed ? ` (${div.failed.length} instruments failed)` : ''} · fund facts: ${facts.updated} funds`)

  const out = new Map<string, LiveDividend[]>()
  const symbolOf = new Map([...ids].map(([symbol, id]) => [id, symbol]))
  const events = await db
    .select()
    .from(dividendEvents)
    .where(and(inArray(dividendEvents.instrumentId, instrumentIds), notInArray(dividendEvents.source, ['manual', 'demo']), gte(dividendEvents.xdDate, START)))
    .orderBy(asc(dividendEvents.xdDate))
  for (const e of events) {
    const symbol = symbolOf.get(e.instrumentId)!
    if (!out.has(symbol)) out.set(symbol, [])
    out.get(symbol)!.push({ xdDate: e.xdDate, payDate: e.payDate, amountPerUnit: Number(e.amountPerUnit) })
  }
  return out
}

export type SeedContext = {
  userId: string
  today: ISODate
  instrumentId: (symbol: string) => string
  portfolioId: (key: 'us' | 'th' | 'tax' | 'bucketTax' | 'bucketInsurance') => string
  price: (symbol: string, date: ISODate) => number
  fx: (date: ISODate) => number
}

/** Optional per-module seeds, loaded if the file exists. */
const MODULE_SEEDS = ['settings', 'portfolio', 'goals', 'watch', 'tax', 'buckets', 'alerts', 'notes', 'notes-database', 'ai', 'review', 'ideas']

async function main() {
  /* ── user ── */
  let [owner] = await db.select().from(user).where(eq(user.email, DEMO_EMAIL))
  if (owner && args.has('--reset')) {
    await db.delete(user).where(eq(user.id, owner.id))
    owner = undefined
  }
  if (!owner) {
    const others = await db.select({ id: user.id }).from(user)
    if (others.length > 0) throw new Error('Another owner already exists — refusing to seed demo data over a real account.')
    await auth.api.signUpEmail({ body: { name: 'คุณเดโม', email: DEMO_EMAIL, password: DEMO_PASSWORD } })
    ;[owner] = await db.select().from(user).where(eq(user.email, DEMO_EMAIL))
  }
  const userId = owner!.id
  await seedUserDefaults(userId)
  await db.update(userSettings).set({ riskLevel: 4, birthYear: 1995, onboardingDone: true }).where(eq(userSettings.userId, userId))

  // idempotent: drop the user's ledger-ish data and rebuild
  await db.delete(portfolios).where(eq(portfolios.userId, userId))
  await db.delete(goals).where(eq(goals.userId, userId))
  await db.delete(buckets).where(eq(buckets.userId, userId))
  await db.delete(theses).where(eq(theses.userId, userId))
  await db.delete(watchlistItems).where(eq(watchlistItems.userId, userId))

  /* ── instruments + prices ── */
  const fxSeries = synthFx()
  const series = new Map<string, Map<ISODate, number>>()
  const ids = new Map<string, string>()
  for (const def of DEFS) {
    const [row] = await db
      .insert(instruments)
      .values({
        symbol: def.symbol,
        market: def.market,
        name: def.name,
        currency: def.currency,
        assetClass: def.assetClass,
        sector: def.sector ?? null,
        fundType: def.fundType ?? null,
        taxEligible: !!def.fundType,
        riskLevel: def.riskLevel ?? null,
        amc: def.amc ?? null,
        category: def.category ?? null,
        providerRef: { yahoo: def.yahoo, finnomenaCode: def.finnomenaCode },
      })
      .onConflictDoUpdate({
        target: [instruments.symbol, instruments.market],
        set: { name: def.name, assetClass: def.assetClass, sector: def.sector ?? null, fundType: def.fundType ?? null, taxEligible: !!def.fundType, category: def.category ?? null, amc: def.amc ?? null },
      })
      .returning({ id: instruments.id })
    ids.set(def.symbol, row!.id)
    const s = synthSeries(def)
    series.set(def.symbol, s)
    if (LIVE) continue // real history is fetched below; the walk above is only the fallback
    // offline: trades are priced on the walk, so the stored history must be exactly the walk —
    // real closes left by an earlier --live run would value the demo on a different series.
    await db.delete(priceHistory).where(eq(priceHistory.instrumentId, row!.id))
    await writeSynthetic(row!.id, s)
  }
  if (!LIVE) {
    await db.delete(fxRates).where(eq(fxRates.pair, 'USDTHB'))
    await writeSyntheticFx(fxSeries)
  }

  /* ── --live: real history FIRST, so trades below are priced at real closes ── */
  let liveDividends: Map<string, LiveDividend[]> | null = null
  if (LIVE) liveDividends = await loadLiveMarket(DEFS, ids, series, fxSeries)

  const price = (symbol: string, date: ISODate) => onOrBefore(series.get(symbol)!, date)
  const fx = (date: ISODate) => onOrBefore(fxSeries, date)
  const iid = (symbol: string) => ids.get(symbol)!

  /* ── goals ── */
  // GOAL-07: the plan changes over time — a bonus soon (shows the inbox reminder), a car in two years, the mortgage ending in four
  const retirePlan: GoalPlan = {
    contributionGrowthPct: 3,
    events: [
      { id: crypto.randomUUID(), name: 'โบนัสปลายปี', kind: 'WINDFALL', date: addDays(TODAY, 20), lumpSum: 60_000, monthly: 0 },
      { id: crypto.randomUUID(), name: 'ซื้อรถ', kind: 'PURCHASE', date: addMonths(TODAY, 24), lumpSum: -250_000, monthly: -12_000, monthlyFrom: addMonths(TODAY, 25), monthlyCount: 60 },
      { id: crypto.randomUUID(), name: 'หนี้บ้านหมด', kind: 'DEBT_END', date: addMonths(TODAY, 48), lumpSum: 0, monthly: 15_000 },
    ],
  }
  const [retire] = await db.insert(goals).values({ userId, name: 'เกษียณอายุ 55', category: 'RETIREMENT', icon: '🏝️', targetAmount: '15000000', targetDate: '2050-12-31', priority: 1, expectedReturnPct: '7', monthlyContribution: '20000', plan: retirePlan }).returning()
  const [home] = await db.insert(goals).values({ userId, name: 'ดาวน์คอนโด', category: 'HOME', icon: '🏠', targetAmount: '800000', targetDate: '2029-06-30', priority: 2, expectedReturnPct: '5', monthlyContribution: '8000' }).returning()
  const [wedding] = await db.insert(goals).values({ userId, name: 'แต่งงาน', category: 'OTHER', icon: '💍', targetAmount: '600000', targetDate: '2028-11-30', priority: 2, expectedReturnPct: '5', monthlyContribution: '10000' }).returning()

  /* ── portfolios ── */
  const mkPf = async (v: typeof portfolios.$inferInsert) => (await db.insert(portfolios).values(v).returning())[0]!
  const us = await mkPf({ userId, type: 'US_STOCK', name: 'หุ้น US เติบโต', institution: 'Dime!', currency: 'USD', benchmarkSymbol: 'VOO', color: 'sky', position: 0 })
  const th = await mkPf({ userId, type: 'TH_STOCK', name: 'หุ้นไทยปันผล', institution: 'InnovestX', accountLast4: '4821', currency: 'THB', color: 'mint', position: 1 })
  const tax = await mkPf({ userId, type: 'TAX_FUND', name: 'กองทุนลดหย่อนภาษี', institution: 'K-My Funds / SCB Easy', currency: 'THB', color: 'butter', position: 2 })
  const bTax = await mkPf({ userId, type: 'SINKING_FUND', name: 'เงินพัก: ลดหย่อนปลายปี', institution: 'KKP Savvy', currency: 'THB', trackCash: true, color: 'peach', position: 3 })
  const bIns = await mkPf({ userId, type: 'SINKING_FUND', name: 'เงินพัก: ประกันชีวิต+สุขภาพ', institution: 'KKP Savvy', currency: 'THB', trackCash: true, color: 'pink', position: 4 })
  // GOAL-08: a goal owns a share of a portfolio — the US portfolio holds money for two goals
  await db.insert(goalAllocations).values([
    { userId, portfolioId: us.id, goalId: retire!.id, sharePct: '70' },
    { userId, portfolioId: us.id, goalId: wedding!.id, sharePct: '30' },
    { userId, portfolioId: th.id, goalId: home!.id, sharePct: '100' },
    { userId, portfolioId: tax.id, goalId: retire!.id, sharePct: '100' },
  ])

  /* ── transactions ── */
  const txs: (typeof transactions.$inferInsert)[] = []
  const add = (portfolioId: string, type: TransactionType, date: ISODate, f: Partial<typeof transactions.$inferInsert> & { symbol?: string } = {}) => {
    const { symbol, ...rest } = f
    const usd = portfolioId === us.id
    txs.push({ userId, portfolioId, type, tradeDate: date, instrumentId: symbol ? iid(symbol) : null, currency: usd ? 'USD' : 'THB', fxRate: usd ? String(fx(date)) : '1', ...rest })
  }
  const buy = (pf: string, symbol: string, date: ISODate, quantity: number, fee = 0) =>
    add(pf, 'BUY', date, { symbol, quantity: String(quantity), price: String(price(symbol, date)), fee: String(fee) })

  // US: 10 core names + 4 tiny "forgotten" positions (WATCH-03 hygiene)
  const usPlan: [string, ISODate, number][] = [
    ['VOO', '2024-01-15', 6], ['VOO', '2024-07-15', 5], ['VOO', '2025-02-18', 5], ['VOO', '2025-09-15', 4], ['VOO', '2026-04-15', 4],
    ['QQQ', '2024-02-12', 5], ['QQQ', '2025-01-21', 4], ['QQQ', '2026-02-17', 3],
    ['AAPL', '2024-01-22', 12], ['AAPL', '2025-03-10', 8],
    ['MSFT', '2024-03-04', 6], ['MSFT', '2025-06-16', 4],
    ['NVDA', '2024-02-05', 40], ['NVDA', '2024-09-09', 20],
    ['GOOGL', '2024-04-08', 15], ['AMZN', '2024-05-13', 12], ['META', '2024-06-10', 5],
    ['TSLA', '2025-01-13', 14], ['TSLA', '2025-11-10', 10],
    ['KO', '2024-08-12', 30],
    ['PLTR', '2025-04-14', 12], ['DIS', '2024-10-14', 5], ['AMD', '2025-07-14', 4], ['COST', '2025-08-11', 1],
  ]
  for (const [s, d, q] of usPlan) buy(us.id, s, d, q, 0.99)
  add(us.id, 'SELL', '2025-10-06', { symbol: 'NVDA', quantity: '15', price: String(price('NVDA', '2025-10-06')), fee: '0.99', note: 'ลดน้ำหนักหลังขึ้นแรง' })
  // dividends: with --live they come from the real XD calendar (see bookLiveDividends below)
  const scriptedDividends = !liveDividends || liveDividends.size === 0
  if (scriptedDividends) {
    for (const d of ['2024-12-16', '2025-04-01', '2025-07-01', '2025-10-01', '2026-04-01', '2026-07-01', '2026-10-01'] as ISODate[]) {
      add(us.id, 'DIVIDEND', d, { symbol: 'KO', amount: '14.55', tax: '4.37' })
      add(us.id, 'DIVIDEND', d, { symbol: 'VOO', amount: d < '2025-06-01' ? '19.80' : '34.20', tax: d < '2025-06-01' ? '5.94' : '10.26' })
    }
  }

  // Thai dividend stocks
  const thPlan: [string, ISODate, number][] = [
    ['PTT', '2024-02-01', 3000], ['PTT', '2025-05-06', 2000],
    ['ADVANC', '2024-03-01', 400], ['KBANK', '2024-05-02', 700], ['KBANK', '2025-08-04', 300],
    ['CPALL', '2024-06-04', 1500], ['SCB', '2024-09-02', 800], ['SCB', '2026-03-03', 400],
  ]
  for (const [s, d, q] of thPlan) buy(th.id, s, d, q, Math.round(price(s, d) * q * 0.0017))
  const thDiv: [string, ISODate, number, number][] = [
    ['PTT', '2024-04-30', 3000, 1.25], ['PTT', '2024-10-25', 3000, 0.8], ['PTT', '2025-04-30', 3000, 1.3], ['PTT', '2025-10-24', 5000, 0.9], ['PTT', '2026-04-30', 5000, 1.3], ['PTT', '2026-10-23', 5000, 0.9],
    ['ADVANC', '2024-08-28', 400, 4.87], ['ADVANC', '2025-04-22', 400, 5.26], ['ADVANC', '2025-08-27', 400, 6.1], ['ADVANC', '2026-04-22', 400, 6.5], ['ADVANC', '2026-08-26', 400, 6.9],
    ['KBANK', '2025-05-09', 700, 8], ['KBANK', '2026-05-08', 1000, 9.5],
    ['CPALL', '2025-05-23', 1500, 1.35], ['CPALL', '2026-05-22', 1500, 1.45],
    ['SCB', '2025-04-25', 800, 8.44], ['SCB', '2026-04-24', 1200, 8.6],
  ]
  if (scriptedDividends) for (const [s, d, q, dps] of thDiv) add(th.id, 'DIVIDEND', d, { symbol: s, amount: String(+(q * dps).toFixed(2)), tax: String(+(q * dps * 0.1).toFixed(2)) })

  // Tax funds: year-end lump sums
  const fundBuy = (pf: string, symbol: string, date: ISODate, amount: number) => {
    const p = price(symbol, date)
    add(pf, 'BUY', date, { symbol, quantity: (amount / p).toFixed(4), price: String(p) })
  }
  fundBuy(tax.id, 'SCBRMS&P500', '2024-12-18', 100_000)
  fundBuy(tax.id, 'K-TNZ-ThaiESG', '2024-12-18', 100_000)
  fundBuy(tax.id, 'SCBRMS&P500', '2025-12-17', 80_000)
  fundBuy(tax.id, 'K-USXNDQRMF', '2025-12-17', 60_000)
  fundBuy(tax.id, 'K-TNZ-ThaiESG', '2025-12-17', 80_000)
  fundBuy(tax.id, 'B-TOP-THAIESG', '2025-12-17', 40_000)
  fundBuy(tax.id, 'K-USXNDQRMF', '2026-06-25', 30_000)

  // Sinking fund 1: 18,000 / month for year-end tax funds (due 20 Dec)
  const taxDue: ISODate = `${TODAY.slice(0, 4)}-12-20`
  for (let d: ISODate = `${TODAY.slice(0, 4)}-01-25`; d <= TODAY; d = addMonths(d, 1)) {
    add(bTax.id, 'DEPOSIT', d, { amount: '18000', note: 'โอนอัตโนมัติรายเดือน' })
    if (d <= `${TODAY.slice(0, 4)}-06-30`) fundBuy(bTax.id, 'KFCASH-A', addDays(d, 1), 12_000)
  }
  buy(bTax.id, 'TISCO', `${TODAY.slice(0, 4)}-03-03`, 300, 50) // dividend stock still held close to the due date → glide-down alert
  if (scriptedDividends) add(bTax.id, 'DIVIDEND', `${TODAY.slice(0, 4)}-05-06`, { symbol: 'TISCO', amount: '1725', tax: '172.5' })

  // Sinking fund 2: 3,000 / month for insurance premiums (paid 30 Nov, next cycle running)
  const insPaid: ISODate = `${TODAY.slice(0, 4)}-11-28`
  for (let d: ISODate = addMonths(`${TODAY.slice(0, 4)}-12-25`, -12); d <= TODAY; d = addMonths(d, 1)) {
    add(bIns.id, 'DEPOSIT', d, { amount: '3000', note: 'โอนอัตโนมัติรายเดือน' })
  }
  if (insPaid <= TODAY) add(bIns.id, 'WITHDRAW', insPaid, { amount: '34500', note: 'จ่ายเบี้ยประกันชีวิต + สุขภาพ' })

  /**
   * --live: one DIVIDEND per real event for every stock position held before its XD date —
   * quantity held × real amount per share, booked on the pay date (≈ 3 weeks after XD when the
   * source does not publish it), withholding 30 % on US and 10 % on Thai dividends.
   */
  if (!scriptedDividends) {
    const symbolOf = new Map([...ids].map(([symbol, id]) => [id, symbol]))
    const trades = txs.filter((t) => (t.type === 'BUY' || t.type === 'SELL') && t.instrumentId)
    const positions = new Map<string, { portfolioId: string; symbol: string }>()
    for (const t of trades) positions.set(`${t.portfolioId}:${t.instrumentId}`, { portfolioId: t.portfolioId, symbol: symbolOf.get(t.instrumentId!)! })
    let booked = 0
    for (const { portfolioId, symbol } of positions.values()) {
      for (const ev of liveDividends!.get(symbol) ?? []) {
        const held = trades
          .filter((t) => t.portfolioId === portfolioId && t.instrumentId === iid(symbol) && t.tradeDate < ev.xdDate)
          .reduce((q, t) => q + (t.type === 'BUY' ? 1 : -1) * Number(t.quantity), 0)
        const payDate = ev.payDate ?? addDays(ev.xdDate, 21)
        if (held <= 0 || payDate > TODAY) continue
        const gross = +(held * ev.amountPerUnit).toFixed(2)
        const rate = portfolioId === us.id ? 0.3 : 0.1
        add(portfolioId, 'DIVIDEND', payDate, { symbol, amount: String(gross), tax: String(+(gross * rate).toFixed(2)), note: `XD ${ev.xdDate}` })
        booked += 1
      }
    }
    console.log(`  ✓ booked ${booked} dividends from the real XD calendar`)
  }

  for (let i = 0; i < txs.length; i += 200) await db.insert(transactions).values(txs.slice(i, i + 200))

  /* ── buckets ── */
  const mkBucket = async (v: typeof buckets.$inferInsert) => {
    const [b] = await db.insert(buckets).values(v).returning()
    await db.insert(bucketLadderRules).values(DEFAULT_LADDER.map((r, position) => ({
      bucketId: b!.id, position, minMonths: r.minMonths, maxMonths: r.maxMonths, allowedAssetClasses: r.allowedAssetClasses,
      maxRiskyPct: String(r.maxRiskyPct), expectedSafeYieldPct: String(r.expectedSafeYieldPct), expectedRiskyYieldPct: String(r.expectedRiskyYieldPct),
    })))
    return b!
  }
  await mkBucket({ userId, portfolioId: bTax.id, name: 'ลดหย่อนปลายปี', icon: '🌿', purpose: 'TAX_FUND', targetAmount: '216000', dueDate: taxDue < TODAY ? addMonths(taxDue, 12) : taxDue, recurrence: 'YEARLY', monthlyContribution: '18000', contributionDay: 25, startDate: `${TODAY.slice(0, 4)}-01-01`, accountName: 'KKP Savvy', linkedTaxYear: Number(TODAY.slice(0, 4)), linkedGoalId: retire!.id })
  await mkBucket({ userId, portfolioId: bIns.id, name: 'ประกันชีวิต + สุขภาพ', icon: '🛡️', purpose: 'INSURANCE', targetAmount: '36000', dueDate: addMonths(`${TODAY.slice(0, 4)}-11-30`, insPaid <= TODAY ? 12 : 0), recurrence: 'YEARLY', monthlyContribution: '3000', contributionDay: 25, startDate: addMonths(`${TODAY.slice(0, 4)}-12-01`, insPaid <= TODAY ? 0 : -12), accountName: 'KKP Savvy',
    policies: [{ name: 'ประกันชีวิตสะสมทรัพย์', premium: 22000, dueDate: addMonths(`${TODAY.slice(0, 4)}-11-30`, 12), kind: 'LIFE' }, { name: 'ประกันสุขภาพเหมาจ่าย', premium: 12500, dueDate: addMonths(`${TODAY.slice(0, 4)}-11-30`, 12), kind: 'HEALTH' }] })

  /* ── strategy (IPS), theses, watchlist, tax profile ── */
  await db.insert(investmentPolicies).values([
    { portfolioId: us.id, templateKey: 'CORE_SATELLITE_US', objective: 'เติบโตระยะยาวเพื่อเกษียณ — แกนหลักเป็น ETF ดัชนี เสริมด้วยหุ้นรายตัวที่เข้าใจธุรกิจ', horizonMonths: 240, rebalanceBandPct: '5', maxHoldings: 10, drawdownLimitPct: '25', monthlyDca: '10000', dcaDay: 5,
      targetAllocation: [
        { kind: 'INSTRUMENT', key: iid('VOO'), label: 'VOO', targetPct: 35 }, { kind: 'INSTRUMENT', key: iid('QQQ'), label: 'QQQ', targetPct: 15 },
        { kind: 'INSTRUMENT', key: iid('AAPL'), label: 'AAPL', targetPct: 8 }, { kind: 'INSTRUMENT', key: iid('MSFT'), label: 'MSFT', targetPct: 8 },
        { kind: 'INSTRUMENT', key: iid('NVDA'), label: 'NVDA', targetPct: 8 }, { kind: 'INSTRUMENT', key: iid('GOOGL'), label: 'GOOGL', targetPct: 7 },
        { kind: 'INSTRUMENT', key: iid('AMZN'), label: 'AMZN', targetPct: 7 }, { kind: 'INSTRUMENT', key: iid('META'), label: 'META', targetPct: 6 },
        { kind: 'INSTRUMENT', key: iid('KO'), label: 'KO', targetPct: 3 }, { kind: 'INSTRUMENT', key: iid('TSLA'), label: 'TSLA', targetPct: 3 },
      ] },
    { portfolioId: th.id, templateKey: 'TH_DIVIDEND', objective: 'กระแสเงินสดจากปันผล 4–5% ต่อปี ถือยาว', horizonMonths: 60, rebalanceBandPct: '7', maxHoldings: 8, drawdownLimitPct: '20', monthlyDca: '5000', dcaDay: 5, targetAllocation: [] },
    { portfolioId: tax.id, templateKey: 'TAX_LONG_TERM', objective: 'ใช้สิทธิลดหย่อนเต็มทุกปี กระจาย RMF หุ้นโลก + Thai ESG', horizonMonths: 300, rebalanceBandPct: '10', drawdownLimitPct: '20', targetAllocation: [] },
  ])
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000)
  await db.insert(theses).values([
    { userId, instrumentId: iid('VOO'), role: 'CORE', reason: 'แกนหลักของพอร์ต ตามตลาดสหรัฐทั้งกระดาน ค่าธรรมเนียมต่ำ', exitCondition: 'ไม่ขาย เว้นแต่เปลี่ยนเป้าหมายชีวิต', nextReviewDate: addMonths(TODAY, 5), lastReviewedAt: ago(30) },
    { userId, instrumentId: iid('NVDA'), role: 'GROWTH', reason: 'ผู้นำชิป AI — data center ยังโตแรง', targetPrice: String((price('NVDA', TODAY) * 1.25).toFixed(2)), exitCondition: 'รายได้ data center โตต่ำกว่า 20% YoY สองไตรมาสติด หรือน้ำหนักเกิน 12% ของพอร์ต', nextReviewDate: addDays(TODAY, 20), lastReviewedAt: ago(70) },
    { userId, instrumentId: iid('TSLA'), role: 'SPECULATIVE', reason: 'เก็งเรื่อง robotaxi / energy storage', targetPrice: String((price('TSLA', TODAY) * 1.5).toFixed(2)), exitCondition: 'ส่วนแบ่งตลาด EV ลดต่อเนื่อง หรือ drawdown เกิน 35%', nextReviewDate: addDays(TODAY, -45), lastReviewedAt: ago(200) },
    { userId, instrumentId: iid('KO'), role: 'DIVIDEND', reason: 'ปันผลสม่ำเสมอ ขึ้นปันผลทุกปี', exitCondition: 'ลดปันผล', nextReviewDate: addDays(TODAY, -10), lastReviewedAt: ago(130) },
    { userId, instrumentId: iid('PTT'), role: 'DIVIDEND', reason: 'ปันผล 5–6% กระแสเงินสดมั่นคง', exitCondition: 'ปันผลต่ำกว่า 4% หรือกำไรลดลง 3 ปีติด', nextReviewDate: addMonths(TODAY, 2), lastReviewedAt: ago(45) },
  ])
  await db.insert(watchlistItems).values([
    { userId, instrumentId: iid('AVGO'), targetBuyPrice: String((price('AVGO', TODAY) * 0.9).toFixed(2)), note: 'ชิป AI อีกตัว — รอย่อ 10% ค่อยเริ่มซื้อ' },
    { userId, instrumentId: iid('BDMS'), targetBuyPrice: String((price('BDMS', TODAY) * 1.02).toFixed(2)), note: 'หุ้นโรงพยาบาล ปันผลสม่ำเสมอ สำหรับพอร์ตไทย' },
  ])
  const year = Number(TODAY.slice(0, 4))
  await db.insert(taxProfiles).values({ userId, taxYear: year, estIncome: '1080000',
    otherDeductions: [
      { key: 'SOCIAL_SECURITY', label: 'ประกันสังคม', amount: 9000 },
      { key: 'PVD', label: 'กองทุนสำรองเลี้ยงชีพ', amount: 54000, groupCapKey: 'RETIREMENT' },
      { key: 'LIFE_INSURANCE', label: 'ประกันชีวิต', amount: 22000 },
      { key: 'HEALTH_INSURANCE', label: 'ประกันสุขภาพ', amount: 12500 },
    ],
    plan: { method: 'MIXED', targets: { RMF: 150000, THAIESG: 120000 }, cutoffDate: `${year}-12-26` },
  }).onConflictDoUpdate({ target: [taxProfiles.userId, taxProfiles.taxYear], set: { estIncome: '1080000' } })

  await rebuildSnapshots(userId)

  /* ── module seeds ── */
  const ctx: SeedContext = {
    userId, today: TODAY, instrumentId: iid, price, fx,
    portfolioId: (k) => ({ us: us.id, th: th.id, tax: tax.id, bucketTax: bTax.id, bucketInsurance: bIns.id })[k],
  }
  for (const name of MODULE_SEEDS) {
    try {
      const mod = (await import(`./seed/${name}.ts`)) as { seed?: (c: SeedContext) => Promise<void> }
      if (mod.seed) {
        await mod.seed(ctx)
        console.log(`  ✓ seed/${name}`)
      }
    } catch (err) {
      const code = (err as { code?: string }).code
      if (code !== 'ERR_MODULE_NOT_FOUND' && code !== 'MODULE_NOT_FOUND') console.warn(`  ! seed/${name} failed:`, err)
    }
  }

  await finishDemo(userId)

  console.log(`\nDemo data ready (${txs.length} transactions, ${LIVE ? 'real market history' : 'synthetic prices'}).\n  login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`)
  process.exit(0)
}

/**
 * Runs every module's rule evaluator once (the same pass the daily job makes), then gives the
 * inbox one snoozed and one rejected example and puts today's digest in the notification centre.
 */
async function finishDemo(userId: string) {
  const { runRules } = await import('@/server/core/rules')
  const { listActions, decideAction } = await import('@/server/core/inbox')
  const { sendDigest } = await import('@/server/alerts/digest')
  const results = await runRules(userId)
  const failed = results.filter((r) => !r.ok)
  console.log(
    `  ✓ rules (${results.length - failed.length}/${results.length} modules)${failed.length ? ` — failed: ${failed.map((f) => `${f.module}: ${f.error}`).join('; ')}` : ''}`,
  )
  const open = await listActions(userId)
  const toSnooze = open.find((a) => a.kind === 'THESIS_REVIEW')
  if (toSnooze) await decideAction(userId, toSnooze.id, 'SNOOZE', { snoozeUntil: addDays(TODAY, 7) })
  const toReject = open.find((a) => a.kind === 'HYGIENE')
  if (toReject) await decideAction(userId, toReject.id, 'REJECT', { note: 'ตั้งใจถือไว้ก่อน ยังไม่อยากขาย ขอดูงบไตรมาสหน้า', mood: 'CONFIDENT' })
  await sendDigest(userId)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
