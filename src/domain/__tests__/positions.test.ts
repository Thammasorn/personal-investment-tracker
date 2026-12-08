import { describe, expect, it } from 'vitest'
import { D } from '../money'
import { atNativeFx, buildLedger, drawdownPct, positionKey, sortLedgerTxs, valuePosition } from '../positions'
import { tx } from '../testing'

const untracked = { costMethod: 'WAVG' as const, trackCash: () => false }
const tracked = { costMethod: 'WAVG' as const, trackCash: () => true }
const pos = (l: ReturnType<typeof buildLedger>, i = 'i1', p = 'p1') => l.positions.get(positionKey(p, i))!

describe('PORT-04 positions — weighted average cost (BR-02 default)', () => {
  it('averages cost across buys and includes fees in the basis', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 100, price: 10, fee: 5 }),
        tx('BUY', '2026-02-05', { quantity: 100, price: 20, fee: 5 }),
      ],
      untracked,
    )
    const p = pos(l)
    expect(p.quantity.toNumber()).toBe(200)
    expect(p.costNative.toNumber()).toBe(3010)
    expect(p.firstBuyDate).toBe('2026-01-05')
    expect(p.lots).toHaveLength(2)
  })

  it('realizes P&L on a partial sell at average cost and keeps the rest', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 100, price: 10 }),
        tx('BUY', '2026-02-05', { quantity: 100, price: 20 }),
        tx('SELL', '2026-03-05', { quantity: 50, price: 30, fee: 10 }),
      ],
      untracked,
    )
    const p = pos(l)
    // avg cost 15 → cost removed 750; proceeds 1500 − 10
    expect(p.realizedNative.toNumber()).toBe(740)
    expect(p.quantity.toNumber()).toBe(150)
    expect(p.costNative.toNumber()).toBe(2250)
    // FIFO lot bookkeeping still consumes the oldest lot
    expect(p.lots[0]!.remaining.toNumber()).toBe(50)
    expect(l.totalsOf('p1').realizedThb.toNumber()).toBe(740)
  })

  it('BR-02 FIFO removes the oldest lot cost', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 100, price: 10 }),
        tx('BUY', '2026-02-05', { quantity: 100, price: 20 }),
        tx('SELL', '2026-03-05', { quantity: 150, price: 30 }),
      ],
      { costMethod: 'FIFO', trackCash: () => false },
    )
    const p = pos(l)
    // cost removed = 100×10 + 50×20 = 2000 ; proceeds 4500
    expect(p.realizedNative.toNumber()).toBe(2500)
    expect(p.costNative.toNumber()).toBe(1000)
  })

  it('clamps an oversell and records a warning', () => {
    const l = buildLedger(
      [tx('BUY', '2026-01-05', { quantity: 10, price: 10 }), tx('SELL', '2026-01-06', { quantity: 15, price: 12 })],
      untracked,
    )
    expect(pos(l).quantity.toNumber()).toBe(0)
    expect(pos(l).realizedNative.toNumber()).toBe(20)
    expect(l.warnings[0]!.code).toBe('OVERSELL')
    expect(l.openPositions()).toHaveLength(0)
  })

  it('restarts the holding period after a full exit', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 10, price: 10 }),
        tx('SELL', '2026-02-05', { quantity: 10, price: 12 }),
        tx('BUY', '2026-03-05', { quantity: 5, price: 11 }),
      ],
      untracked,
    )
    expect(pos(l).firstBuyDate).toBe('2026-03-05')
    expect(pos(l).costNative.toNumber()).toBe(55)
    expect(pos(l).lots).toHaveLength(1)
  })

  it('handles splits: quantity ×ratio, unit cost ÷ratio, total cost unchanged', () => {
    const l = buildLedger(
      [tx('BUY', '2026-01-05', { quantity: 10, price: 400 }), tx('SPLIT', '2026-02-01', { splitRatio: 4 })],
      untracked,
    )
    const p = pos(l)
    expect(p.quantity.toNumber()).toBe(40)
    expect(p.costNative.toNumber()).toBe(4000)
    expect(p.lots[0]!.unitCost.toNumber()).toBe(100)
    expect(p.lots[0]!.remaining.toNumber()).toBe(40)
  })

  it('accumulates dividends gross / tax / net', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 100, price: 10 }),
        tx('DIVIDEND', '2026-04-01', { amount: 50, tax: 5 }),
        tx('DIVIDEND', '2026-10-01', { amount: 50, tax: 5 }),
      ],
      untracked,
    )
    const p = pos(l)
    expect(p.dividendsNative.toNumber()).toBe(100)
    expect(p.dividendTaxNative.toNumber()).toBe(10)
    expect(p.dividendsNetThb.toNumber()).toBe(90)
    expect(l.totalsOf('p1').dividendsNetThb.toNumber()).toBe(90)
  })

  it('warns on malformed rows instead of throwing', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 1 }),
        tx('SELL', '2026-01-05', { price: 1 }),
        tx('SPLIT', '2026-01-05', {}),
        // @ts-expect-error unknown type must be tolerated
        tx('MYSTERY', '2026-01-05', {}),
      ],
      untracked,
    )
    expect(l.warnings.map((w) => w.code)).toEqual(['MISSING_FIELD', 'MISSING_FIELD', 'MISSING_FIELD', 'UNSUPPORTED'])
  })
})

describe('PORT-05 USD holdings — price effect vs FX effect (BR-01)', () => {
  it('splits unrealized THB P&L into price and FX components that add up', () => {
    const l = buildLedger(
      [tx('BUY', '2026-01-05', { quantity: 10, price: 100, currency: 'USD', fxRate: 34 })],
      untracked,
    )
    const p = pos(l)
    expect(p.costThb.toNumber()).toBe(34_000)
    const v = valuePosition(p, D(120), D(36))
    expect(v.valueThb.toNumber()).toBe(43_200) // 10 × 120 × 36
    expect(v.unrealizedNative.toNumber()).toBe(200)
    expect(v.priceEffectThb.toNumber()).toBe(7_200) // 200 USD × 36
    expect(v.fxEffectThb.toNumber()).toBe(2_000) // 1000 USD × (36 − 34)
    expect(v.priceEffectThb.plus(v.fxEffectThb).eq(v.unrealizedThb)).toBe(true)
    expect(v.avgFx.toNumber()).toBe(34)
    expect(v.avgCost.toNumber()).toBe(100)
  })

  it('realized THB uses the sale-date FX against historical THB cost', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 10, price: 100, currency: 'USD', fxRate: 34 }),
        tx('SELL', '2026-06-05', { quantity: 10, price: 110, currency: 'USD', fxRate: 33 }),
      ],
      untracked,
    )
    expect(pos(l).realizedNative.toNumber()).toBe(100)
    expect(pos(l).realizedThb.toNumber()).toBe(1100 * 33 - 34_000)
  })

  it('PORT-05: folding at native FX gives totals and flows in USD', () => {
    const txs = [
      tx('FX_CONVERT', '2026-01-02', { instrumentId: null, amount: 34_000, quantity: 1000, currency: 'USD', fxRate: 34 }),
      tx('BUY', '2026-01-05', { quantity: 10, price: 80, fee: 1, currency: 'USD', fxRate: 34 }),
      tx('SELL', '2026-06-05', { quantity: 5, price: 100, currency: 'USD', fxRate: 33 }),
      tx('DIVIDEND', '2026-07-01', { amount: 10, tax: 1.5, currency: 'USD', fxRate: 32 }),
    ]
    const l = buildLedger(atNativeFx(txs), tracked)
    const totals = l.totalsOf('p1')
    expect(totals.cash.toNumber()).toBe(1000 - 801 + 500 + 8.5)
    expect(totals.realizedThb.toNumber()).toBe(500 - 400.5) // USD here
    expect(totals.dividendsNetThb.toNumber()).toBe(8.5)
    expect(pos(l).costThb.eq(pos(l).costNative)).toBe(true)
    expect(l.flows.map((f) => f.amountThb.toNumber())).toEqual([1000]) // USD received, not THB paid
    expect(txs[0]!.amount!.toNumber()).toBe(34_000) // input untouched
  })
})

describe('D-09 cash tracking and external flows', () => {
  it('untracked portfolio: buys are inflows, sells and dividends are outflows', () => {
    const l = buildLedger(
      [
        tx('BUY', '2026-01-05', { quantity: 10, price: 100, fee: 10 }),
        tx('DIVIDEND', '2026-02-05', { amount: 20, tax: 2 }),
        tx('SELL', '2026-03-05', { quantity: 5, price: 120 }),
        tx('FEE', '2026-03-06', { instrumentId: null, amount: 7 }),
        tx('DEPOSIT', '2026-03-07', { instrumentId: null, amount: 999 }),
      ],
      untracked,
    )
    expect(l.flows.map((f) => f.amountThb.toNumber())).toEqual([1010, -18, -600, 7])
  })

  it('tracked portfolio: only deposits / withdrawals are flows and cash is maintained', () => {
    const l = buildLedger(
      [
        tx('DEPOSIT', '2026-01-25', { instrumentId: null, amount: 18_000 }),
        tx('BUY', '2026-01-26', { quantity: 1000, price: 10, fee: 0 }),
        tx('INTEREST', '2026-02-01', { instrumentId: null, amount: 30, tax: 4.5 }),
        tx('DIVIDEND', '2026-02-10', { amount: 100, tax: 10 }),
        tx('SELL', '2026-03-01', { quantity: 500, price: 11 }),
        tx('TAX_WITHHOLDING', '2026-03-02', { instrumentId: null, amount: 5 }),
        tx('WITHDRAW', '2026-03-05', { instrumentId: null, amount: 3_000 }),
        tx('ADJUSTMENT', '2026-03-06', { instrumentId: null, amount: -0.5 }),
      ],
      tracked,
    )
    expect(l.flows.map((f) => f.amountThb.toNumber())).toEqual([18_000, -3_000, -0.5])
    // 18000 − 10000 + 25.5 + 90 + 5500 − 5 − 3000 − 0.5
    expect(l.totalsOf('p1').cash.toNumber()).toBe(10_610)
    expect(l.totalsOf('p1').interestNetThb.toNumber()).toBe(25.5)
  })

  it('FX_CONVERT funds a USD portfolio: THB paid is the flow, USD received is cash', () => {
    const l = buildLedger(
      [tx('FX_CONVERT', '2026-01-05', { instrumentId: null, amount: 34_500, quantity: 1000, currency: 'USD', fxRate: 34.5 })],
      tracked,
    )
    expect(l.totalsOf('p1').cash.toNumber()).toBe(1000)
    expect(l.flows[0]!.amountThb.toNumber()).toBe(34_500)
  })

  it('PORT-08 ADJUSTMENT changes quantity without touching cash, in both directions', () => {
    const l = buildLedger(
      [
        tx('ADJUSTMENT', '2026-01-05', { quantity: 100, price: 10 }),
        tx('ADJUSTMENT', '2026-02-05', { quantity: -40, price: 12 }),
      ],
      tracked,
    )
    expect(pos(l).quantity.toNumber()).toBe(60)
    expect(pos(l).realizedNative.toNumber()).toBe(80)
    expect(l.totalsOf('p1').cash.toNumber()).toBe(0)
    expect(l.flows.map((f) => f.amountThb.toNumber())).toEqual([1000, -480])
  })
})

describe('TAX-04 fund switches keep the original acquisition date', () => {
  it('SWITCH_IN lots inherit originDate from the lots consumed by the linked SWITCH_OUT', () => {
    const l = buildLedger(
      [
        tx('BUY', '2022-11-01', { instrumentId: 'fundA', quantity: 100, price: 10 }),
        tx('BUY', '2024-11-01', { instrumentId: 'fundA', quantity: 100, price: 12 }),
        tx('SWITCH_IN', '2026-05-01', { instrumentId: 'fundB', quantity: 75, price: 24, linkGroupId: 'g1' }),
        tx('SWITCH_OUT', '2026-05-01', { instrumentId: 'fundA', quantity: 150, price: 12, linkGroupId: 'g1' }),
      ],
      untracked,
    )
    const b = pos(l, 'fundB')
    expect(b.lots.map((x) => [x.originDate, x.quantity.toNumber()])).toEqual([
      ['2022-11-01', 50],
      ['2024-11-01', 25],
    ])
    expect(b.lots.every((x) => x.date === '2026-05-01')).toBe(true)
    expect(pos(l, 'fundA').quantity.toNumber()).toBe(50)
  })

  it('an unlinked SWITCH_IN starts a fresh lot', () => {
    const l = buildLedger([tx('SWITCH_IN', '2026-05-01', { quantity: 10, price: 10 })], untracked)
    expect(pos(l).lots[0]!.originDate).toBe('2026-05-01')
  })
})

describe('ordering and helpers', () => {
  it('sorts by date, then deposits/splits/switch-outs first, then creation order', () => {
    const a = tx('BUY', '2026-01-02', {})
    const b = tx('DEPOSIT', '2026-01-02', {})
    const c = tx('SELL', '2026-01-01', {})
    const d = tx('SWITCH_OUT', '2026-01-02', {})
    expect(sortLedgerTxs([a, b, c, d]).map((t) => t.id)).toEqual([c.id, b.id, d.id, a.id])
  })

  it('BR-04 drawdown is ≤ 0 and 0 at a new high', () => {
    expect(drawdownPct(D(80), D(100)).toNumber()).toBe(-20)
    expect(drawdownPct(D(100), D(100)).toNumber()).toBe(0)
    expect(drawdownPct(D(120), D(100)).toNumber()).toBe(0)
    expect(drawdownPct(D(10), D(0)).toNumber()).toBe(0)
  })
})
