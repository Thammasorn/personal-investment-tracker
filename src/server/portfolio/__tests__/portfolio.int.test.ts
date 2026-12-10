import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { actionItems, apiTokens, importBatches, instruments, priceHistory, transactions } from '@/db/schema'
import { buildTemplateCsv, detectMapping, parseCsvText, type CsvColumnMapping } from '@/domain/csv'
import { addDays, todayBkk } from '@/domain/dates'
import { createTransaction, createTransactions } from '@/server/core/ledger-write'
import { listActions } from '@/server/core/inbox'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import type { InstrumentCandidate } from '@/server/market'
import type { SellWarning } from '@/server/tax'
import { buildExportBundle, buildTransactionsCsv } from '../export'
import { getPortfolioInsights } from '../insights'
import { getInstrumentPageData } from '../instrument'
import { commitImport, listImportBatches, listMappings, previewImport, undoImport } from '../import'
import { createPortfolio, deletePortfolio, getPortfolioListData, setPortfolioArchived, updatePortfolio } from '../portfolios'
import { evaluate } from '../rules'
import { applySnapshotUpdate, saveManualPrice } from '../snapshot-update'
import {
  getPortfolioIncome,
  getMonthlyNet,
  getPrefill,
  getQuickAddData,
  listPendingTransactions,
  listTransactions,
  parseTxFilters,
  parseTxSort,
  removeTransaction,
  saveSwitch,
  saveTransaction,
  type TxSort,
} from '../transactions'

/** provider stand-in: tests decide what the outside world knows (no network in tests) */
const market = vi.hoisted(() => ({ candidates: [] as InstrumentCandidate[] }))
vi.mock('@/server/market', () => ({
  searchInstruments: vi.fn(async (q: string) => market.candidates.filter((c) => c.symbol.toLowerCase().includes(q.toLowerCase()))),
  ensureInstrument: vi.fn(async (c: InstrumentCandidate) => {
    const { db } = await import('@/db')
    const { instruments } = await import('@/db/schema')
    const [row] = await db
      .insert(instruments)
      .values({ symbol: c.symbol, market: c.market, name: c.name, currency: c.currency, assetClass: c.assetClass })
      .returning()
    return row
  }),
  quoteOn: vi.fn(async () => null),
}))
const tax = vi.hoisted(() => ({ warnings: [] as SellWarning[] }))
vi.mock('@/server/tax', () => ({ checkSellWarning: vi.fn(async () => tax.warnings) }))

const t = useTestDb()
const TODAY = todayBkk()
const identity = (csv: string): { records: Record<string, string>[]; mapping: CsvColumnMapping } => {
  const parsed = parseCsvText(csv)
  return { records: parsed.records, mapping: { columns: detectMapping(parsed.headers) } }
}

beforeEach(() => {
  market.candidates = []
  tax.warnings = []
})

describe('portfolios (PORT-01)', () => {
  it('PORT-01 / D-09: creates every portfolio type with the right cash-tracking and currency defaults', async () => {
    const userId = await t.user()
    const us = await createPortfolio(userId, { type: 'US_STOCK', name: 'หุ้น US', institution: ' Dime! ' })
    const sink = await createPortfolio(userId, { type: 'SINKING_FUND', name: 'เงินพัก' })
    const cash = await createPortfolio(userId, { type: 'CASH', name: 'เงินสด' })
    const fund = await createPortfolio(userId, { type: 'TAX_FUND', name: 'RMF', trackCash: true })
    expect([us.currency, us.trackCash, us.institution]).toEqual(['USD', false, 'Dime!'])
    expect([sink.currency, sink.trackCash]).toEqual(['THB', true])
    expect(cash.trackCash).toBe(true)
    expect(fund.trackCash).toBe(true) // explicit choice wins over the default
    expect([us.position, sink.position, cash.position, fund.position]).toEqual([0, 1, 2, 3])
    for (const type of ['TH_STOCK', 'MUTUAL_FUND', 'OTHER'] as const) {
      expect((await createPortfolio(userId, { type, name: type })).trackCash).toBe(false)
    }
  })

  it('SET-02: stores only the last 4 digits of an account number', async () => {
    const userId = await t.user()
    await expect(createPortfolio(userId, { type: 'TH_STOCK', name: 'x', accountLast4: '1234567890' })).rejects.toThrow()
    await expect(createPortfolio(userId, { type: 'TH_STOCK', name: 'x', accountLast4: '12a4' })).rejects.toThrow()
    const ok = await createPortfolio(userId, { type: 'TH_STOCK', name: 'x', accountLast4: '4821' })
    expect(ok.accountLast4).toBe('4821')
  })

  it('PORT-01: edit, archive and delete respect ownership and existing transactions', async () => {
    const userId = await t.user()
    const other = await t.user()
    const inst = await makeInstrument()
    const pf = await createPortfolio(userId, { type: 'TH_STOCK', name: 'ไทย' })
    await expect(updatePortfolio(other, pf.id, { type: 'TH_STOCK', name: 'hack' })).rejects.toThrow(/ไม่พบพอร์ต/)
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: inst.id, quantity: 10, price: 5 })
    await expect(updatePortfolio(userId, pf.id, { type: 'TH_STOCK', name: 'ไทย', currency: 'USD' })).rejects.toThrow(/สกุลเงิน/)
    const renamed = await updatePortfolio(userId, pf.id, { type: 'TH_STOCK', name: 'ไทยปันผล', benchmarkSymbol: '^SET.BK', trackCash: true })
    expect([renamed.name, renamed.benchmarkSymbol, renamed.trackCash]).toEqual(['ไทยปันผล', '^SET.BK', true])
    await expect(deletePortfolio(userId, pf.id)).rejects.toThrow(/archive/)

    await setPortfolioArchived(userId, pf.id, true)
    let list = await getPortfolioListData(userId)
    expect(list.cards).toHaveLength(0)
    expect(list.archived.map((a) => a.name)).toEqual(['ไทยปันผล'])
    await setPortfolioArchived(userId, pf.id, false)
    list = await getPortfolioListData(userId)
    expect(list.cards.map((c) => [c.view.name, c.status, c.spark.length > 0])).toEqual([['ไทยปันผล', 'GREEN', true]])

    const empty = await createPortfolio(userId, { type: 'OTHER', name: 'ว่าง' })
    await deletePortfolio(userId, empty.id)
    expect((await getPortfolioListData(userId)).cards).toHaveLength(1)
  })

  it('PORT-01 / DASH-06: the overview adds up — trend, mix, ranking and watch list describe the same money', async () => {
    const userId = await t.user()
    const stocks = await createPortfolio(userId, { type: 'TH_STOCK', name: 'หุ้นไทย' })
    const savings = await createPortfolio(userId, { type: 'CASH', name: 'เงินสำรอง' })
    await createPortfolio(userId, { type: 'OTHER', name: 'ว่าง' })
    const win = await makeInstrument()
    const lose = await makeInstrument()
    const from = addDays(TODAY, -10)
    await setPrice(win.id, from, 10)
    await setPrice(win.id, TODAY, 14)
    await setPrice(lose.id, from, 20)
    await setPrice(lose.id, TODAY, 15)
    await createTransaction(userId, { portfolioId: stocks.id, type: 'BUY', tradeDate: from, instrumentId: win.id, quantity: 100, price: 10 })
    await createTransaction(userId, { portfolioId: stocks.id, type: 'BUY', tradeDate: from, instrumentId: lose.id, quantity: 100, price: 20 })
    await createTransaction(userId, { portfolioId: savings.id, type: 'DEPOSIT', tradeDate: addDays(TODAY, -5), amount: 5000 })

    const o = await getPortfolioInsights(userId)
    const v = await computeValuation(userId)
    expect(v.total.valueThb).toBe(7900)

    // where the money is: cash counted by default, and the invested mix without it
    expect(o.allocation).toMatchObject({ totalThb: 7900, cashThb: 5000 })
    const byClass = o.allocation.modes.find((m) => m.mode === 'assetClass')!
    expect(byClass.all.map((s) => [s.key, s.valueThb])).toEqual([
      ['CASH', 5000],
      ['EQUITY', 2900],
    ])
    expect(byClass.all[0]!.members).toEqual([{ kind: 'CASH', id: savings.id, label: 'เงินสำรอง', valueThb: 5000, pct: 63.2911 }])
    expect(byClass.noCash).toMatchObject([{ key: 'EQUITY', valueThb: 2900, pct: 100 }])

    // trend: starts with the first purchase, ends on today's live value; the empty portfolio has no line
    expect(o.trend.parts.map((p) => p.name)).toEqual(['หุ้นไทย', 'เงินสำรอง'])
    expect(o.trend.points[0]).toEqual({ date: from, value: 3000, cost: 3000 })
    expect(o.trend.points.at(-1)).toEqual({ date: TODAY, value: 7900, cost: 8000 })
    expect(o.trend.partValues.map((values) => values.at(-1))).toEqual([2900, 5000])
    o.trend.points.forEach((p, i) => expect(o.trend.partValues.reduce((a, values) => a + values[i]!, 0)).toBeCloseTo(p.value, 2))

    // PORT-04: one winner, one loser
    expect(o.performers.byAmount.up).toMatchObject([{ symbol: win.symbol, unrealizedThb: 400, unrealizedPct: 40 }])
    expect(o.performers.byPct.down).toMatchObject([{ symbol: lose.symbol, unrealizedThb: -500, unrealizedPct: -25 }])

    // WATCH-02: the holding that fell 25 % from its peak is flagged, with a reason, and nothing graded "good" is listed
    expect(o.watch!.rows.every((r) => r.grade === 'WATCH' || r.grade === 'WEAK')).toBe(true)
    expect(o.watch!.rows.find((r) => r.symbol === lose.symbol)).toMatchObject({ portfolioName: 'หุ้นไทย', reason: expect.any(Object) })
    expect(o.watch!.counts.WATCH + o.watch!.counts.WEAK).toBeGreaterThanOrEqual(o.watch!.rows.length)
  })
})

describe('transactions (PORT-03 / PORT-07 / BR-08 / TAX-08)', () => {
  it('PORT-03: type chips filter by group and month headers carry the net cash flow per currency', async () => {
    const userId = await t.user()
    const th = await makePortfolio(userId, { trackCash: true })
    const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', trackCash: true })
    const a = await makeInstrument()
    const b = await makeInstrument({ market: 'US', currency: 'USD' })
    await setFx('2026-01-01', 35)
    await createTransaction(userId, { portfolioId: th.id, type: 'DEPOSIT', tradeDate: '2026-01-02', amount: 10000 })
    await createTransaction(userId, { portfolioId: th.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: a.id, quantity: 100, price: 50, fee: 10 })
    await createTransaction(userId, { portfolioId: th.id, type: 'DIVIDEND', tradeDate: '2026-02-05', instrumentId: a.id, amount: 200, tax: 20 })
    await createTransaction(userId, { portfolioId: us.id, type: 'DEPOSIT', tradeDate: '2026-01-03', amount: 500 })

    const trades = await listTransactions(userId, parseTxFilters({ kind: 'trade' }))
    expect(trades.rows.map((r) => r.type)).toEqual(['BUY'])
    const cash = await listTransactions(userId, parseTxFilters({ kind: 'cash' }))
    expect(cash.rows.map((r) => r.type).sort()).toEqual(['DEPOSIT', 'DEPOSIT'])
    expect(parseTxFilters({ kind: 'nope' }).kind).toBeUndefined()

    const all = await getMonthlyNet(userId, {}, ['2026-01', '2026-02', 'bad'])
    expect(all['2026-01']).toEqual([
      { currency: 'THB', net: '4990' },
      { currency: 'USD', net: '500' },
    ])
    expect(all['2026-02']).toEqual([{ currency: 'THB', net: '180' }])
    expect(await getMonthlyNet(userId, { kind: 'cash', portfolioId: th.id }, ['2026-01'])).toEqual({ '2026-01': [{ currency: 'THB', net: '10000' }] })
  })

  it('PORT-03: a fund switch is one action that writes a linked SWITCH_OUT + SWITCH_IN pair and deletes as a pair', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    const a = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    const b = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2025-12-17', instrumentId: a.id, quantity: 1000, price: 10 })
    await expect(
      saveSwitch(userId, { portfolioId: pf.id, tradeDate: '2026-06-01', fromInstrumentId: a.id, fromQuantity: 1, fromPrice: 1, toInstrumentId: a.id, toQuantity: 1, toPrice: 1 }),
    ).rejects.toThrow(/กองเดียวกัน/)
    const res = await saveSwitch(userId, {
      portfolioId: pf.id, tradeDate: '2026-06-01', fromInstrumentId: a.id, fromQuantity: '400', fromPrice: 12, toInstrumentId: b.id, toQuantity: 240, toPrice: 20,
      fee: 10, journalNote: 'ย้ายไปกองที่ค่าธรรมเนียมถูกกว่า',
    })
    expect(res.saved).toBe(true)
    const rows = (await listTransactions(userId, { portfolioId: pf.id })).rows
    const out = rows.find((r) => r.type === 'SWITCH_OUT')!
    const into = rows.find((r) => r.type === 'SWITCH_IN')!
    expect(out.linkGroupId).toBeTruthy()
    expect(out.linkGroupId).toBe(into.linkGroupId)
    expect([out.fee, into.fee]).toEqual(['10.0000', '0.0000'])
    const v = await computeValuation(userId, { today: '2026-06-02' })
    const holdings = v.portfolios[0]!.holdings
    expect(holdings.map((h) => h.quantity).sort((x, y) => x - y)).toEqual([240, 600])
    // the new lot keeps the original purchase date (TAX-04)
    expect(holdings.find((h) => h.instrumentId === b.id)!.lots[0]!.originDate).toBe('2025-12-17')

    expect(await removeTransaction(userId, into.id)).toBe(2)
    expect((await listTransactions(userId, { portfolioId: pf.id })).total).toBe(1)
  })

  it('TAX-08: a SELL / switch with tax warnings is not saved until the user acknowledges them', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    const a = await makeInstrument({ market: 'TH_FUND' })
    const b = await makeInstrument({ market: 'TH_FUND' })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2025-12-17', instrumentId: a.id, quantity: 1000, price: 10 })
    tax.warnings = [{ code: 'HOLDING_PERIOD', severity: 'WARN', message: 'ยังถือไม่ครบ 5 ปี', unitsAffected: 100 }]
    const sell = { portfolioId: pf.id, type: 'SELL' as const, tradeDate: '2026-06-01', instrumentId: a.id, quantity: 100, price: 11 }

    const first = await saveTransaction(userId, sell)
    expect(first).toEqual({ saved: false, warnings: tax.warnings })
    expect((await listTransactions(userId, { portfolioId: pf.id })).total).toBe(1)
    const sw = await saveSwitch(userId, { portfolioId: pf.id, tradeDate: '2026-06-01', fromInstrumentId: a.id, fromQuantity: 100, fromPrice: 11, toInstrumentId: b.id, toQuantity: 55, toPrice: 20 })
    expect(sw.saved).toBe(false)

    const second = await saveTransaction(userId, { ...sell, acknowledgeWarnings: true })
    expect(second.saved).toBe(true)
    // buys are never checked
    expect((await saveTransaction(userId, { ...sell, type: 'BUY' })).saved).toBe(true)
    expect((await listTransactions(userId, { portfolioId: pf.id })).total).toBe(3)
  })

  it('PORT-03: edit keeps the portfolio and status; filters, text search and paging work', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { name: 'A' })
    const pf2 = await makePortfolio(userId, { name: 'B' })
    const ptt = await makeInstrument({ symbol: `PTTX${Date.now()}`, name: 'ปตท ทดสอบ' })
    const buy = await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: ptt.id, quantity: 100, price: 30, note: 'รอบแรก' })
    await createTransaction(userId, { portfolioId: pf.id, type: 'DIVIDEND', tradeDate: '2026-04-30', instrumentId: ptt.id, amount: 130, tax: 13 })
    await createTransaction(userId, { portfolioId: pf2.id, type: 'DEPOSIT', tradeDate: '2026-02-01', amount: 5000 })
    await addTx(userId, pf.id, 'BUY', '2026-05-01', { instrumentId: ptt.id, quantity: 5, price: 31, status: 'CANCELLED' })

    const edited = await saveTransaction(userId, { id: buy.id, portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-06', instrumentId: ptt.id, quantity: 120, price: 30 })
    expect(edited.saved).toBe(true)
    await expect(saveTransaction(userId, { id: buy.id, portfolioId: pf2.id, type: 'BUY', tradeDate: '2026-01-06', instrumentId: ptt.id, quantity: 120, price: 30 })).rejects.toThrow(/ข้ามพอร์ต/)

    const all = await listTransactions(userId)
    expect(all.total).toBe(3) // cancelled drafts are hidden by default
    expect(all.rows.map((r) => r.type)).toEqual(['DIVIDEND', 'DEPOSIT', 'BUY'])
    expect(all.rows[2]).toMatchObject({ tradeDate: '2026-01-06', quantity: '120.00000000', cashEffect: -3600, portfolioName: 'A' })
    expect(all.rows[0]!.cashEffect).toBe(117)
    expect((await listTransactions(userId, { portfolioId: pf2.id })).rows.map((r) => r.type)).toEqual(['DEPOSIT'])
    expect((await listTransactions(userId, { type: 'DIVIDEND' })).total).toBe(1)
    expect((await listTransactions(userId, { status: 'CANCELLED' })).total).toBe(1)
    expect((await listTransactions(userId, { from: '2026-02-01', to: '2026-04-30' })).total).toBe(2)
    expect((await listTransactions(userId, { q: 'ปตท' })).total).toBe(2)
    expect((await listTransactions(userId, { q: '100%' })).total).toBe(0)
    expect((await listTransactions(userId, {}, { page: 2, pageSize: 2 })).rows).toHaveLength(1)

    // sorting happens in the query (the list is paged); rows without a value in that column come last
    const sorted = async (key: TxSort['key'], dir: TxSort['dir']) => (await listTransactions(userId, {}, { sort: { key, dir } })).rows.map((r) => r.type)
    expect(await sorted('amount', 'desc')).toEqual(['DEPOSIT', 'DIVIDEND', 'BUY'])
    expect(await sorted('amount', 'asc')).toEqual(['BUY', 'DIVIDEND', 'DEPOSIT'])
    expect(await sorted('date', 'asc')).toEqual(['BUY', 'DEPOSIT', 'DIVIDEND'])
    expect(await sorted('qty', 'asc')).toEqual(['BUY', 'DIVIDEND', 'DEPOSIT'])
    expect(await sorted('symbol', 'desc')).toEqual(['DIVIDEND', 'BUY', 'DEPOSIT'])
    expect(await sorted('portfolio', 'desc')).toEqual(['DEPOSIT', 'DIVIDEND', 'BUY'])
    expect(await sorted('type', 'asc')).toEqual(['BUY', 'DEPOSIT', 'DIVIDEND'])
    expect((await listTransactions(userId, {}, { sort: { key: 'amount', dir: 'desc' }, page: 2, pageSize: 2 })).rows.map((r) => r.type)).toEqual(['BUY'])
    expect(parseTxSort({ sort: 'amount', dir: 'asc' })).toEqual({ key: 'amount', dir: 'asc' })
    expect(parseTxSort({ sort: ['price', 'x'] })).toEqual({ key: 'price', dir: 'desc' })
    expect(parseTxSort({ sort: 'id; drop table', dir: 'asc' })).toBeNull()
    expect(parseTxSort({})).toBeNull()

    expect(parseTxFilters({ portfolioId: pf.id, type: 'BUY', status: 'nope', from: '2026-13-01', q: ' ptt ', instrumentId: 'x' })).toEqual({
      portfolioId: pf.id, instrumentId: undefined, type: 'BUY', status: undefined, from: undefined, to: undefined, q: 'ptt', importBatchId: undefined,
    })

    const income = await getPortfolioIncome(userId, pf.id)
    expect(income).toMatchObject({ totalNetThb: 117, byYear: [{ year: 2026, netThb: 117 }] })
    expect(income.rows[0]).toMatchObject({ amount: 130, tax: 13, net: 117 })
  })

  it('PORT-03 / PORT-07: prefill gives the close and USD/THB of the trade date and the units held; quick-add lists holdings most recent first', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', name: 'US' })
    const aapl = await makeInstrument({ market: 'US', currency: 'USD' })
    const msft = await makeInstrument({ market: 'US', currency: 'USD' })
    await setFx('2026-01-02', 34.5)
    await setFx('2026-03-02', 35.25)
    await setPrice(aapl.id, '2026-01-05', 180)
    await setPrice(aapl.id, '2026-03-03', 200)
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: aapl.id, quantity: 10, price: 180 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-02-05', instrumentId: msft.id, quantity: 2, price: 400 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'DIVIDEND', tradeDate: '2026-03-01', instrumentId: aapl.id, amount: 5 })

    expect(await getPrefill(userId, { instrumentId: aapl.id, portfolioId: pf.id, date: '2026-01-20' })).toEqual({
      price: 180, priceDate: '2026-01-05', usdThb: 34.5, usdThbDate: '2026-01-02', held: 10,
    })
    expect(await getPrefill(userId, { instrumentId: aapl.id, date: '2026-03-10' })).toMatchObject({ price: 200, usdThb: 35.25, held: null })
    expect(await getPrefill(userId, { instrumentId: msft.id, portfolioId: pf.id, date: '2026-01-01' })).toMatchObject({ price: null, held: 2 })

    const quick = await getQuickAddData(userId)
    // AAPL had the latest activity (a dividend), so it comes first
    expect(quick.holdings.map((h) => [h.instrumentId, h.quantity, h.lastTradeDate])).toEqual([
      [aapl.id, 10, '2026-03-01'],
      [msft.id, 2, '2026-02-05'],
    ])
    expect(quick.holdings[0]).toMatchObject({ price: 200, portfolioName: 'US', currency: 'USD' })
    expect(quick.portfolios).toEqual([{ id: pf.id, name: 'US', currency: 'USD' }])
    // no fee recorded yet on a BUY → 0; no SELL yet → nothing (the dialog falls back to 0)
    expect(quick.lastFees[pf.id]).toEqual({ BUY: '0' })
  })

  it('PORT-07: quick add prefills the fee last used in that portfolio, per side', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const other = await makePortfolio(userId)
    const a = await makeInstrument()
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: a.id, quantity: 100, price: 10, fee: 15 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-02-05', instrumentId: a.id, quantity: 100, price: 10, fee: 12.5 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'SELL', tradeDate: '2026-03-05', instrumentId: a.id, quantity: 50, price: 11, fee: 8 })
    await createTransaction(userId, { portfolioId: other.id, type: 'BUY', tradeDate: '2026-03-06', instrumentId: a.id, quantity: 1, price: 10, fee: 99 })
    const quick = await getQuickAddData(userId)
    expect(quick.lastFees[pf.id]).toEqual({ BUY: '12.5', SELL: '8' })
    expect(quick.lastFees[other.id]).toEqual({ BUY: '99' })
  })
})

describe('instrument page (PORT-04 / PORT-05)', () => {
  it('PORT-04: trade markers, open lots, dividends and yield on cost of one instrument', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TH_STOCK', currency: 'THB', name: 'TH' })
    const ins = await makeInstrument({ market: 'SET', currency: 'THB' })
    await setPrice(ins.id, '2026-01-05', 10)
    await setPrice(ins.id, '2026-02-05', 12)
    await setPrice(ins.id, '2026-03-05', 15)
    await setPrice(ins.id, '2026-03-20', 14)
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: ins.id, quantity: 100, price: 10 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-02-05', instrumentId: ins.id, quantity: 100, price: 12 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'SELL', tradeDate: '2026-03-05', instrumentId: ins.id, quantity: 50, price: 15 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'DIVIDEND', tradeDate: '2026-03-10', instrumentId: ins.id, amount: 30, tax: 3 })
    // a draft never shows up as a trade (BR-08)
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-03-11', instrumentId: ins.id, quantity: 999, price: 14, status: 'PENDING_CONFIRM' })

    const data = (await getInstrumentPageData(userId, ins.id))!
    expect(data.markers.map((m) => [m.date, m.side, m.quantity, m.price])).toEqual([
      ['2026-01-05', 'BUY', 100, 10],
      ['2026-02-05', 'BUY', 100, 12],
      ['2026-03-05', 'SELL', 50, 15],
    ])
    expect(data.price).toBe(14)
    expect(data.holdings).toHaveLength(1)
    expect(data.holdings[0]).toMatchObject({ portfolioName: 'TH', quantity: 150 })
    // open lots keep their buy date; together they hold what is left
    expect(data.lots.reduce((a, l) => a + l.remaining, 0)).toBe(150)
    expect(data.lots.every((l) => l.portfolioId === pf.id)).toBe(true)
    expect(data.dividends).toEqual([expect.objectContaining({ date: '2026-03-10', amount: 30, tax: 3, net: 27, netThb: 27 })])
    // 30 of dividends ÷ 2,200 ever paid for it
    expect(data.totals).toMatchObject({ quantity: 150, valueNative: 2100, dividendsNative: 30, yieldOnCostPct: 1.36 })
    expect(data.portfolioIds).toEqual([pf.id])

    expect(await getInstrumentPageData(userId, '00000000-0000-4000-8000-000000000000')).toBeNull()
  })
})

describe('snapshot update (PORT-08)', () => {
  it('PORT-08: typing the current units books ADJUSTMENT transactions with source SNAPSHOT', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'MUTUAL_FUND' })
    const a = await makeInstrument({ market: 'TH_FUND' })
    const b = await makeInstrument({ market: 'TH_FUND' })
    const c = await makeInstrument({ market: 'TH_FUND' })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: a.id, quantity: 1000, price: 10 })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: b.id, quantity: 500, price: 20 })
    await setPrice(a.id, '2026-06-01', 12)
    await setPrice(b.id, '2026-06-01', 25)

    const res = await applySnapshotUpdate(userId, {
      portfolioId: pf.id,
      date: '2026-06-02',
      items: [
        { instrumentId: a.id, quantity: '1,250.5' }, // bought more without recording it
        { instrumentId: b.id, quantity: 300 }, // sold some
        { instrumentId: c.id, quantity: 40, price: 50 }, // a holding the app did not know about
      ],
    })
    expect(res.transactions.map((r) => [r.type, r.source, r.status, r.instrumentId, r.quantity, r.price])).toEqual([
      ['ADJUSTMENT', 'SNAPSHOT', 'CONFIRMED', a.id, '250.50000000', '12.000000'],
      ['ADJUSTMENT', 'SNAPSHOT', 'CONFIRMED', b.id, '-200.00000000', '25.000000'],
      ['ADJUSTMENT', 'SNAPSHOT', 'CONFIRMED', c.id, '40.00000000', '50.000000'],
    ])
    const v = await computeValuation(userId, { today: '2026-06-03' })
    const qty = Object.fromEntries(v.portfolios[0]!.holdings.map((h) => [h.instrumentId, h.quantity]))
    expect(qty).toEqual({ [a.id]: 1250.5, [b.id]: 300, [c.id]: 40 })

    // running it again with the same numbers changes nothing
    const again = await applySnapshotUpdate(userId, { portfolioId: pf.id, date: '2026-06-02', items: [{ instrumentId: a.id, quantity: 1250.5 }, { instrumentId: b.id, quantity: null }] })
    expect(again).toMatchObject({ transactions: [], unchanged: 1 })
  })

  it('PORT-08: typing the current value derives the units from the latest price; cash is adjusted where it is tracked', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true })
    const mm = await makeInstrument({ market: 'TH_FUND', assetClass: 'MONEY_MARKET' })
    await createTransactions(userId, [
      { portfolioId: pf.id, type: 'DEPOSIT', tradeDate: '2026-01-05', amount: 20000 },
      { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-06', instrumentId: mm.id, quantity: 1000, price: 10 },
    ])
    await setPrice(mm.id, '2026-06-01', 10.5)
    const res = await applySnapshotUpdate(userId, { portfolioId: pf.id, date: '2026-06-02', items: [{ instrumentId: mm.id, value: 12600 }], cash: '10,250.75' })
    expect(res.transactions.map((r) => [r.instrumentId, r.quantity, r.amount, r.source])).toEqual([
      [mm.id, '200.00000000', null, 'SNAPSHOT'], // 12,600 ÷ 10.5 = 1,200 units → +200
      [null, null, '250.7500', 'SNAPSHOT'], // cash was 10,000
    ])
    const v = await computeValuation(userId, { today: '2026-06-03' })
    expect(v.portfolios[0]).toMatchObject({ cash: 10250.75, valueThb: 22850.75 })

    const noCash = await makePortfolio(userId)
    await expect(applySnapshotUpdate(userId, { portfolioId: noCash.id, items: [], cash: 5 })).rejects.toThrow(/เงินสด/)
    await expect(applySnapshotUpdate(userId, { portfolioId: pf.id, items: [{ instrumentId: mm.id, quantity: -1 }] })).rejects.toThrow(/ติดลบ/)
    await expect(applySnapshotUpdate(userId, { portfolioId: pf.id, date: addDays(TODAY, 2), items: [] })).rejects.toThrow(/อนาคต/)
    await expect(applySnapshotUpdate(await t.user(), { portfolioId: pf.id, items: [] })).rejects.toThrow(/ไม่พบพอร์ต/)
  })

  it('PORT-08: for a manual-price holding the typed value updates the price, not the units', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'OTHER' })
    const deposit = await makeInstrument({ market: 'CASH', assetClass: 'DEPOSIT', manualPrice: true })
    const listed = await makeInstrument()
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: deposit.id, quantity: 100, price: 1000 })
    const res = await applySnapshotUpdate(userId, { portfolioId: pf.id, date: '2026-06-02', items: [{ instrumentId: deposit.id, value: 101500 }] })
    expect(res).toMatchObject({ transactions: [], pricesUpdated: 1 })
    const [price] = await db.select().from(priceHistory).where(eq(priceHistory.instrumentId, deposit.id))
    expect(price).toMatchObject({ date: '2026-06-02', close: '1015.000000', source: 'manual' })
    expect((await computeValuation(userId, { today: '2026-06-03' })).portfolios[0]!.valueThb).toBe(101500)

    await saveManualPrice(userId, { instrumentId: deposit.id, date: '2026-06-10', price: '1,020' })
    expect((await computeValuation(userId, { today: '2026-06-11' })).portfolios[0]!.valueThb).toBe(102000)
    await expect(saveManualPrice(userId, { instrumentId: listed.id, date: '2026-06-10', price: 5 })).rejects.toThrow(/อัตโนมัติ/)
    await expect(saveManualPrice(userId, { instrumentId: deposit.id, date: '2026-06-10', price: 'abc' })).rejects.toThrow(/มากกว่า 0/)
    // a value without any price to convert with is refused for a listed instrument
    await expect(applySnapshotUpdate(userId, { portfolioId: pf.id, items: [{ instrumentId: listed.id, value: 500 }] })).rejects.toThrow(/จำนวนหน่วย/)
  })
})

describe('CSV import (PORT-06 / D-14)', () => {
  it('PORT-06: preview reports per-row errors (bad cells, unknown symbol, wrong currency) and writes nothing', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { name: 'ไทย' })
    const ptt = await makeInstrument({ symbol: `PTT_${Date.now()}` })
    const usd = await makeInstrument({ symbol: `USX_${Date.now()}`, market: 'US', currency: 'USD' })
    market.candidates = [{ symbol: 'NEWCO', market: 'SET', name: 'New Co', currency: 'THB', assetClass: 'EQUITY', source: 'mock' }]
    const csv = [
      'date,type,symbol,quantity,price,amount,currency,portfolio',
      `05/01/2569,ซื้อ,${ptt.symbol.toLowerCase()},"1,000",34.25,,,`, // ok (Thai type, Buddhist date, case-insensitive symbol)
      '2026-01-06,BUY,NEWCO,10,5,,,', // ok — known to the provider, created on confirm
      '2026-01-07,BUY,NOPE,10,5,,,', // unknown symbol
      `2026-01-08,BUY,${usd.symbol},1,100,,,`, // USD instrument in a THB portfolio
      '2026-01-09,DEPOSIT,,,,500,USD,', // currency column disagrees with the portfolio
      '2026-01-10,BUY,NEWCO,abc,5,,,', // bad number
      '2026-01-11,DEPOSIT,,,,100,,ไม่มีพอร์ตนี้', // unknown portfolio
      '2026-01-12,DEPOSIT,,,,100,,ไทย', // ok, by portfolio name
    ].join('\n')
    const preview = await previewImport(userId, { portfolioId: pf.id, ...identity(csv) })
    expect(preview).toMatchObject({ total: 8, valid: 3, invalid: 5, newInstruments: ['NEWCO'] })
    expect(preview.rows.map((r) => r.errors.map((e) => `${e.field}:${e.code}`))).toEqual([
      [],
      [],
      ['symbol:SYMBOL_NOT_FOUND'],
      ['symbol:CURRENCY_MISMATCH'],
      ['currency:CURRENCY_MISMATCH'],
      ['quantity:NUMBER_INVALID', 'quantity:QUANTITY_REQUIRED'].slice(0, 1),
      ['portfolio:PORTFOLIO_NOT_FOUND'],
      [],
    ])
    expect(preview.rows[0]).toMatchObject({ line: 2, date: '2026-01-05', type: 'BUY', quantity: '1000', instrumentName: ptt.name, portfolioName: 'ไทย', isNewInstrument: false })
    expect(preview.rows[1]).toMatchObject({ isNewInstrument: true, instrumentName: 'New Co' })
    expect((await listTransactions(userId)).total).toBe(0)

    // without a default portfolio every row needs the portfolio column
    const noPf = await previewImport(userId, identity('date,type,amount\n2026-01-12,DEPOSIT,100'))
    expect(noPf.rows[0]!.errors).toEqual([{ field: 'portfolio', code: 'PORTFOLIO_REQUIRED' }])
    await expect(previewImport(userId, { portfolioId: pf.id, records: [{ a: '1' }], mapping: { columns: {} } })).rejects.toThrow(/จับคู่คอลัมน์/)
    await expect(previewImport(await t.user(), { portfolioId: pf.id, ...identity(csv) })).rejects.toThrow(/ไม่พบพอร์ต/)
  })

  it('PORT-06: confirm saves the valid rows as one batch, remembers the broker mapping, and undo removes the batch', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { name: 'ไทย' })
    const ptt = await makeInstrument({ symbol: `PTTB_${Date.now()}` })
    market.candidates = [{ symbol: 'NEWCO2', market: 'SET', name: 'New Co 2', currency: 'THB', assetClass: 'EQUITY', source: 'mock' }]
    const parsed = parseCsvText(
      [
        'Trade Date,Action,Ticker,Shares,Price,Commission,Memo',
        `05/01/2026,TRF-IN,${ptt.symbol},1000,34.25,58.2,รอบแรก`,
        '06/01/2026,Buy,NEWCO2,10,5,,',
        `07/01/2026,Sell,${ptt.symbol},400,36,24.5,`,
        '08/01/2026,Buy,NOPE,1,1,,',
      ].join('\n'),
    )
    const mapping: CsvColumnMapping = { columns: detectMapping(parsed.headers), dateFormat: 'DMY', typeMap: { 'TRF-IN': 'BUY' } }
    const input = { portfolioId: pf.id, records: parsed.records, mapping, fileName: 'broker.csv' }

    await expect(commitImport(userId, input)).rejects.toThrow(/1 แถว/)
    expect((await listTransactions(userId)).total).toBe(0)
    expect(await db.select().from(importBatches).where(eq(importBatches.userId, userId))).toHaveLength(0)

    const res = await commitImport(userId, { ...input, skipInvalid: true, saveMappingAs: ' InnovestX ' })
    expect(res).toMatchObject({ created: 3, skipped: 1 })
    const rows = (await listTransactions(userId, { importBatchId: res.batchId })).rows
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.source === 'CSV' && r.status === 'CONFIRMED' && r.portfolioId === pf.id)).toBe(true)
    expect(rows.find((r) => r.type === 'SELL')).toMatchObject({ tradeDate: '2026-01-07', quantity: '400.00000000', fee: '24.5000' })
    expect(rows.find((r) => r.symbol === ptt.symbol && r.type === 'BUY')!.note).toBe('รอบแรก')
    const [newco] = await db.select().from(instruments).where(eq(instruments.symbol, 'NEWCO2'))
    expect(newco).toBeTruthy()
    const v = await computeValuation(userId, { today: '2026-01-10' })
    expect(v.portfolios[0]!.holdings.map((h) => h.quantity).sort((a, b) => a - b)).toEqual([10, 600])

    expect(await listMappings(userId)).toEqual([{ id: expect.any(String), name: 'InnovestX', mapping }])
    // saving again under the same broker name replaces it
    await commitImport(userId, { portfolioId: pf.id, ...identity('date,type,amount\n2026-02-01,DEPOSIT,100'), saveMappingAs: 'innovestx' })
    expect((await listMappings(userId)).map((m) => [m.name, Object.keys(m.mapping.columns).length])).toEqual([['innovestx', 3]])

    const batches = await listImportBatches(userId)
    expect(batches.map((b) => [b.fileName, b.rowCount, b.remaining, b.portfolioName])).toEqual([
      [null, 1, 1, 'ไทย'],
      ['broker.csv', 3, 3, 'ไทย'],
    ])
    await expect(undoImport(await t.user(), res.batchId)).rejects.toThrow(/ไม่พบ/)
    expect(await undoImport(userId, res.batchId)).toBe(3)
    expect((await listTransactions(userId)).total).toBe(1)
    expect(await listImportBatches(userId)).toHaveLength(1)
    expect((await computeValuation(userId, { today: '2026-01-10' })).portfolios[0]!.holdings).toHaveLength(0)
  })

  it('PORT-06: a sale that exceeds the known history is refused unless the file is declared a partial history', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument({ symbol: `PART_${Date.now()}` })
    const input = { portfolioId: pf.id, ...identity(`date,type,symbol,quantity,price\n2026-03-01,SELL,${inst.symbol},5,10`) }
    await expect(commitImport(userId, input)).rejects.toThrow(/ขายเกิน/)
    expect(await db.select().from(importBatches).where(eq(importBatches.userId, userId))).toHaveLength(0) // the empty batch is rolled back
    expect((await commitImport(userId, { ...input, allowOversell: true })).created).toBe(1)
  })

  it('PORT-06: the downloadable template imports cleanly into matching portfolios', async () => {
    const userId = await t.user()
    const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', name: 'US' })
    const th = await makePortfolio(userId, { name: 'TH' })
    await makeInstrument({ symbol: 'AAPL', market: 'US', currency: 'USD', name: 'Apple' })
    await makeInstrument({ symbol: 'PTT', market: 'SET', currency: 'THB', name: 'PTT' })
    await setFx('2026-01-02', 34)
    const parsed = parseCsvText(buildTemplateCsv())
    const records = parsed.records.map((r) => ({ ...r, portfolio: r.currency === 'USD' ? 'US' : 'TH' }))
    const res = await commitImport(userId, { records, mapping: { columns: detectMapping(parsed.headers) } })
    expect(res).toMatchObject({ created: 5, skipped: 0 })
    expect((await listTransactions(userId, { portfolioId: us.id })).total).toBe(1)
    expect((await listTransactions(userId, { portfolioId: th.id })).total).toBe(4)
  })
})

describe('export (RPT-04)', () => {
  async function seedLedger(userId: string) {
    const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', name: 'หุ้น US, เติบโต' })
    const tf = await makePortfolio(userId, { type: 'TAX_FUND', name: 'กองทุนลดหย่อน' })
    const bucket = await makePortfolio(userId, { type: 'SINKING_FUND', name: 'เงินพัก', trackCash: true })
    return { us, tf, bucket }
  }

  it('RPT-04 / PORT-06: CSV export → import into an empty account reproduces every position (round trip)', async () => {
    const a = await t.user()
    const { us, tf, bucket } = await seedLedger(a)
    const aapl = await makeInstrument({ symbol: `RT_AAPL_${Date.now()}`, market: 'US', currency: 'USD' })
    const f1 = await makeInstrument({ symbol: `RT-F1(A)_${Date.now()}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    const f2 = await makeInstrument({ symbol: `RT-F2_${Date.now()}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    await setFx('2026-01-02', 34.5)
    await setFx('2026-06-01', 36)
    for (const [inst, p] of [[aapl, 200], [f1, 11], [f2, 21]] as const) await setPrice(inst.id, '2026-06-01', p)

    await createTransactions(a, [
      { portfolioId: us.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: aapl.id, quantity: '10.5', price: '185.123456', fee: 0.99, note: 'he said "buy", ok' },
      { portfolioId: us.id, type: 'SPLIT', tradeDate: '2026-02-02', instrumentId: aapl.id, meta: { splitRatio: 4 } },
      { portfolioId: us.id, type: 'SELL', tradeDate: '2026-03-02', instrumentId: aapl.id, quantity: 12, price: 50, fee: 0.5, tax: 0.1 },
      { portfolioId: us.id, type: 'DIVIDEND', tradeDate: '2026-04-01', instrumentId: aapl.id, amount: 14.55, tax: 4.37 },
      { portfolioId: tf.id, type: 'BUY', tradeDate: '2025-12-17', instrumentId: f1.id, quantity: '8123.4567', price: '12.3108' },
      { portfolioId: bucket.id, type: 'DEPOSIT', tradeDate: '2026-01-25', amount: 18000 },
      { portfolioId: bucket.id, type: 'BUY', tradeDate: '2026-01-26', instrumentId: f2.id, quantity: 500, price: 20 },
      { portfolioId: bucket.id, type: 'INTEREST', tradeDate: '2026-03-31', amount: 12.34 },
      { portfolioId: bucket.id, type: 'FEE', tradeDate: '2026-04-01', amount: 5 },
      { portfolioId: bucket.id, type: 'WITHDRAW', tradeDate: '2026-05-01', amount: 1000 },
      { portfolioId: bucket.id, type: 'ADJUSTMENT', tradeDate: '2026-05-02', amount: -7.5, source: 'SNAPSHOT' },
      { portfolioId: tf.id, type: 'BUY', tradeDate: '2026-05-20', instrumentId: f2.id, quantity: 10, price: 20, status: 'PENDING_CONFIRM' },
    ])
    await saveSwitch(a, { portfolioId: tf.id, tradeDate: '2026-05-06', fromInstrumentId: f1.id, fromQuantity: 3000, fromPrice: 11, toInstrumentId: f2.id, toQuantity: 1571.4286, toPrice: 21 })

    const csv = await buildTransactionsCsv(a)
    const parsed = parseCsvText(csv)
    expect(parsed.headers.slice(0, 5)).toEqual(['date', 'portfolio', 'type', 'symbol', 'market'])
    expect(parsed.records).toHaveLength(14)

    const b = await t.user()
    await seedLedger(b) // same portfolio names, nothing else
    const res = await commitImport(b, { records: parsed.records, mapping: { columns: detectMapping(parsed.headers) } })
    expect(res).toMatchObject({ created: 14, skipped: 0 })

    const shape = async (userId: string) => {
      const v = await computeValuation(userId, { today: '2026-06-02' })
      return v.portfolios.map((p) => ({
        name: p.name,
        cash: p.cash,
        valueThb: p.valueThb,
        costThb: p.costThb,
        realizedThb: p.realizedThb,
        dividendsNetThb: p.dividendsNetThb,
        interestNetThb: p.interestNetThb,
        holdings: p.holdings.map((h) => [h.symbol, h.quantity, h.avgCost, h.lots.map((l) => [l.originDate, l.remaining])]),
      }))
    }
    const before = await shape(a)
    expect(await shape(b)).toEqual(before)
    expect(before[0]!.holdings[0]![1]).toBe(30) // 10.5 × 4 − 12
    // the switch pair stays linked after the round trip, and the draft stays a draft
    const imported = (await listTransactions(b, {}, { pageSize: 100 })).rows
    const legs = imported.filter((r) => r.type === 'SWITCH_OUT' || r.type === 'SWITCH_IN')
    expect(legs).toHaveLength(2)
    expect(legs[0]!.linkGroupId).toBeTruthy()
    expect(legs[0]!.linkGroupId).toBe(legs[1]!.linkGroupId)
    expect((await listPendingTransactions(b)).map((r) => [r.type, r.quantity])).toEqual([['BUY', '10.00000000']])
    // exporting the imported account gives the same file (except the regenerated link ids)
    const lines = (s: string) => s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'LINK').split('\n').sort()
    expect(lines(await buildTransactionsCsv(b))).toEqual(lines(csv))
  })

  it('RPT-04: the JSON bundle carries every user table, only this user’s rows, and no secrets', async () => {
    const userId = await t.user({ name: 'Owner', email: `owner_${Date.now()}@example.com` })
    const other = await t.user()
    const pf = await makePortfolio(userId, { name: 'mine' })
    const otherPf = await makePortfolio(other, { name: 'theirs' })
    const inst = await makeInstrument()
    const unused = await makeInstrument()
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: inst.id, quantity: 1, price: 1, journalNote: 'เหตุผล' })
    await createTransaction(other, { portfolioId: otherPf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: unused.id, quantity: 1, price: 1 })
    await getSettings(userId)
    const tokenCols = Object.keys(apiTokens)
    await db.insert(apiTokens).values({ userId, name: 'claude', tokenHash: 'SECRET_HASH', ...(tokenCols.includes('prefix') ? { prefix: 'pt_abc' } : {}), scopes: ['ai:read'] } as typeof apiTokens.$inferInsert)

    const bundle = await buildExportBundle(userId)
    expect(bundle).toMatchObject({ app: 'portracker', version: 1, asOf: TODAY, user: { name: 'Owner' } })
    for (const table of ['user_settings', 'goals', 'portfolios', 'goal_allocations', 'investment_policies', 'transactions', 'import_mappings', 'import_batches', 'theses', 'watchlist_items', 'buckets', 'bucket_ladder_rules', 'alert_rules', 'action_items', 'journal_entries', 'ai_reports', 'ai_recommendations', 'note_pages', 'note_links', 'tax_profiles', 'api_tokens']) {
      expect(bundle.tables, `missing table ${table}`).toHaveProperty(table)
    }
    for (const secret of ['session', 'account', 'verification', 'user']) expect(bundle.tables).not.toHaveProperty(secret)
    expect(bundle.tables.portfolios!.map((p) => p.name)).toEqual(['mine'])
    expect(bundle.tables.transactions).toHaveLength(1)
    expect(bundle.tables.journal_entries!.map((j) => j.note)).toEqual(['เหตุผล'])
    expect(bundle.instruments.map((i) => i.id)).toEqual([inst.id])
    expect(bundle.counts.transactions).toBe(1)
    const json = JSON.stringify(bundle)
    expect(json).not.toContain('SECRET_HASH')
    expect(json).not.toContain('theirs')
    expect(bundle.tables.api_tokens).toHaveLength(1)
    expect(JSON.parse(json).tables.transactions[0].quantity).toBe('1.00000000')
  })
})

describe('rules (G3: PENDING_TRANSACTION / DATA_STALE)', () => {
  const ctxFor = async (userId: string, today = TODAY) => ({
    userId,
    today,
    valuation: await computeValuation(userId, { today }),
    settings: await getSettings(userId),
  })

  it('BR-08: a draft waiting more than 3 days raises PENDING_TRANSACTION and resolves once confirmed or cancelled', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { name: 'กองทุน' })
    const a = await makeInstrument({ symbol: `FA_${Date.now()}`, market: 'TH_FUND' })
    const b = await makeInstrument({ symbol: `FB_${Date.now()}`, market: 'TH_FUND' })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: a.id, quantity: 100, price: 10 })
    await saveSwitch(userId, { portfolioId: pf.id, tradeDate: TODAY, fromInstrumentId: a.id, fromQuantity: 50, fromPrice: 10, toInstrumentId: b.id, toQuantity: 25, toPrice: 20, status: 'PENDING_CONFIRM' })
    const fresh = await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: TODAY, instrumentId: a.id, quantity: 1, price: 10, status: 'PENDING_CONFIRM' })

    await evaluate(await ctxFor(userId))
    expect(await listActions(userId, { kinds: ['PENDING_TRANSACTION'] })).toHaveLength(0) // still within the grace period

    // the switch was drafted 5 days ago
    const fiveDaysAgo = new Date(Date.now() - 5 * 86_400_000)
    await db.update(transactions).set({ createdAt: fiveDaysAgo }).where(eq(transactions.linkGroupId, (await listPendingTransactions(userId))[0]!.linkGroupId!))
    await evaluate(await ctxFor(userId))
    await evaluate(await ctxFor(userId)) // idempotent
    const open = await listActions(userId, { kinds: ['PENDING_TRANSACTION'] })
    expect(open).toHaveLength(1) // both legs share one action; the fresh draft has none
    expect(open[0]).toMatchObject({ severity: 'NORMAL', source: 'RULE' })
    expect(open[0]!.title).toContain(`${a.symbol} → ${b.symbol}`)
    expect(open[0]!.title).toContain('5 วัน')
    expect(open[0]!.ref).toMatchObject({ portfolioId: pf.id, href: '/transactions?status=PENDING_CONFIRM' })
    expect((open[0]!.payload as { transactionIds: string[] }).transactionIds).toHaveLength(2)
    expect((open[0]!.payload as { transactionIds: string[] }).transactionIds).not.toContain(fresh.id)

    const { cancelTransaction } = await import('@/server/core/ledger-write')
    await cancelTransaction(userId, (open[0]!.payload as { transactionIds: string[] }).transactionIds[0]!)
    await evaluate(await ctxFor(userId))
    expect(await listActions(userId, { kinds: ['PENDING_TRANSACTION'] })).toHaveLength(0)
    const [row] = await db.select().from(actionItems).where(eq(actionItems.id, open[0]!.id))
    expect(row!.status).toBe('EXPIRED')
  })

  it('MKT-07: stale prices raise one DATA_STALE action that clears when prices are fresh again', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const stale = await makeInstrument({ symbol: `STALE_${Date.now()}` })
    const never = await makeInstrument({ symbol: `NEVER_${Date.now()}` })
    const fresh = await makeInstrument()
    const manual = await makeInstrument({ manualPrice: true })
    for (const i of [stale, never, fresh, manual]) {
      await addTx(userId, pf.id, 'BUY', addDays(TODAY, -40), { instrumentId: i.id, quantity: 10, price: 10 })
    }
    await setPrice(stale.id, addDays(TODAY, -20), 11)
    await setPrice(fresh.id, addDays(TODAY, -1), 11)

    await evaluate(await ctxFor(userId))
    await evaluate(await ctxFor(userId))
    let open = await listActions(userId, { kinds: ['DATA_STALE'] })
    expect(open).toHaveLength(1)
    expect(open[0]!.title).toContain('2 หลักทรัพย์')
    expect(open[0]!.body).toContain(stale.symbol)
    expect(open[0]!.body).toContain(never.symbol)
    expect(open[0]!.ref.portfolioId).toBeUndefined() // does not turn a portfolio yellow
    expect(open[0]!.ref.href).toBe('/settings/system')

    await setPrice(never.id, TODAY, 12)
    await evaluate(await ctxFor(userId))
    open = await listActions(userId, { kinds: ['DATA_STALE'] })
    expect(open).toHaveLength(1)
    expect(open[0]!.title).toContain(stale.symbol)
    expect(open[0]!.ref).toMatchObject({ instrumentId: stale.id, href: `/instruments/${stale.id}` })

    await setPrice(stale.id, TODAY, 12)
    await evaluate(await ctxFor(userId))
    expect(await listActions(userId, { kinds: ['DATA_STALE'] })).toHaveLength(0)
  })
})
