import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { listJournal } from '../journal'
import {
  cancelTransaction,
  confirmTransaction,
  createTransaction,
  createTransactions,
  deleteTransactions,
  heldQuantity,
  updateTransaction,
} from '../ledger-write'
import { computeValuation } from '../valuation'

const t = useTestDb()

describe('ledger write service (PORT-03)', () => {
  it('validates shape, currency and ownership', async () => {
    const userId = await t.user()
    const other = await t.user()
    const pf = await makePortfolio(userId)
    const usd = await makeInstrument({ market: 'US', currency: 'USD' })
    const thb = await makeInstrument()
    await expect(createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: usd.id, quantity: 1, price: 1 })).rejects.toThrow(/USD/)
    await expect(createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: thb.id, quantity: 0, price: 1 })).rejects.toThrow(/มากกว่า 0/)
    await expect(createTransaction(userId, { portfolioId: pf.id, type: 'DEPOSIT', tradeDate: '2026-01-05' })).rejects.toThrow()
    await expect(createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2026-13-45', instrumentId: thb.id, quantity: 1, price: 1 })).rejects.toThrow(/วันที่/)
    await expect(createTransaction(other, { portfolioId: pf.id, type: 'DEPOSIT', tradeDate: '2026-01-05', amount: 1 })).rejects.toThrow(/ไม่พบพอร์ต/)
  })

  it('fills USD/THB of the trade date, blocks overselling and writes the journal (REV-04)', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
    const inst = await makeInstrument({ market: 'US', currency: 'USD' })
    await setFx('2026-01-02', 34.5)
    await setFx('2026-02-02', 35.5)
    const buy = await createTransaction(userId, {
      portfolioId: pf.id, type: 'BUY', tradeDate: '2026-01-05', instrumentId: inst.id, quantity: '10', price: '1,000.50', fee: 1,
      journalNote: 'ซื้อเพราะงบดี', mood: 'CALM',
    })
    expect(buy.fxRate).toBe('34.500000')
    expect(buy.price).toBe('1000.500000')
    expect((await listJournal(userId))[0]).toMatchObject({ kind: 'BUY', note: 'ซื้อเพราะงบดี', mood: 'CALM' })

    await expect(createTransaction(userId, { portfolioId: pf.id, type: 'SELL', tradeDate: '2026-02-05', instrumentId: inst.id, quantity: 11, price: 1100 })).rejects.toThrow(/ขายเกิน/)
    // selling before the purchase date is also an oversell
    await expect(createTransaction(userId, { portfolioId: pf.id, type: 'SELL', tradeDate: '2026-01-02', instrumentId: inst.id, quantity: 1, price: 1100 })).rejects.toThrow(/ขายเกิน/)
    const sell = await createTransaction(userId, { portfolioId: pf.id, type: 'SELL', tradeDate: '2026-02-05', instrumentId: inst.id, quantity: 4, price: 1100 })
    expect(sell.fxRate).toBe('35.500000')
    expect((await heldQuantity(userId, pf.id, inst.id)).toNumber()).toBe(6)

    // editing the buy down to 3 would leave the sale uncovered
    await expect(updateTransaction(userId, buy.id, { type: 'BUY', tradeDate: '2026-01-05', instrumentId: inst.id, quantity: 3, price: 1000 })).rejects.toThrow(/ขายเกิน/)
    await expect(deleteTransactions(userId, [buy.id])).rejects.toThrow(/ขายเกิน/)
    expect(await deleteTransactions(userId, [sell.id, buy.id])).toBe(2)
    expect((await heldQuantity(userId, pf.id, inst.id)).toNumber()).toBe(0)
  })

  it('AI-05 / BR-08: a drafted fund switch does nothing until confirmed, then moves the units', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    const a = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'RMF' })
    const b = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'RMF' })
    await createTransaction(userId, { portfolioId: pf.id, type: 'BUY', tradeDate: '2024-12-18', instrumentId: a.id, quantity: 2000, price: 10 })
    await setPrice(a.id, '2026-06-01', 10)
    await setPrice(b.id, '2026-06-01', 20)
    const linkGroupId = randomUUID()
    const [out, into] = await createTransactions(userId, [
      { portfolioId: pf.id, type: 'SWITCH_OUT', tradeDate: '2026-06-01', instrumentId: a.id, quantity: 2000, price: 10, status: 'PENDING_CONFIRM', source: 'AI_DRAFT', linkGroupId },
      { portfolioId: pf.id, type: 'SWITCH_IN', tradeDate: '2026-06-01', instrumentId: b.id, quantity: 1000, price: 20, status: 'PENDING_CONFIRM', source: 'AI_DRAFT', linkGroupId },
    ])
    let v = await computeValuation(userId, { today: '2026-06-02' })
    expect(v.portfolios[0]!.holdings.map((h) => [h.instrumentId, h.quantity])).toEqual([[a.id, 2000]])

    const confirmed = await confirmTransaction(userId, into!.id, { tradeDate: '2026-06-02' })
    expect(confirmed.map((c) => c.status)).toEqual(['CONFIRMED', 'CONFIRMED'])
    expect(confirmed.every((c) => c.source === 'AI_DRAFT' && c.tradeDate === '2026-06-02')).toBe(true)
    v = await computeValuation(userId, { today: '2026-06-02' })
    const h = v.portfolios[0]!.holdings
    expect(h.map((x) => [x.instrumentId, x.quantity])).toEqual([[b.id, 1000]])
    // TAX-04: the switched-in lot keeps the original purchase date
    expect(h[0]!.lots[0]!.originDate).toBe('2024-12-18')
    await expect(confirmTransaction(userId, out!.id)).rejects.toThrow(/ยืนยันหรือยกเลิกไปแล้ว/)
  })

  it('cancels a draft pair together', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const a = await makeInstrument()
    const linkGroupId = randomUUID()
    const rows = await createTransactions(userId, [
      { portfolioId: pf.id, type: 'SWITCH_OUT', tradeDate: '2026-06-01', instrumentId: a.id, quantity: 1, price: 10, status: 'PENDING_CONFIRM', linkGroupId },
      { portfolioId: pf.id, type: 'SWITCH_IN', tradeDate: '2026-06-01', instrumentId: a.id, quantity: 1, price: 10, status: 'PENDING_CONFIRM', linkGroupId },
    ])
    await cancelTransaction(userId, rows[0]!.id)
    await expect(cancelTransaction(userId, rows[1]!.id)).rejects.toThrow(/รอยืนยัน/)
  })
})
