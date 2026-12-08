import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { decideAction, listActions, resolveActions, upsertAction, wakeSnoozed, countOpenActions } from '../inbox'
import { getNativeSeries, getSnapshotSeries, rebuildSnapshots } from '../snapshots'
import { computeValuation } from '../valuation'

const t = useTestDb()
const TODAY = '2026-06-10'

describe('valuation service', () => {
  it('DASH-01: the total equals the sum of portfolios (±0.01) and carries the price date', async () => {
    const userId = await t.user()
    const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
    const th = await makePortfolio(userId, { type: 'TH_STOCK' })
    const fund = await makePortfolio(userId, { type: 'TAX_FUND' })
    const bucket = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true })
    await setFx('2026-01-01', 34)
    await setFx(TODAY, 36)

    // 10 US stocks, 5 Thai stocks, 4 funds, cash bucket (Section 13 acceptance data shape)
    for (let i = 0; i < 10; i++) {
      const inst = await makeInstrument({ market: 'US', currency: 'USD' })
      await addTx(userId, us.id, 'BUY', '2026-01-05', { instrumentId: inst.id, quantity: 3 + i, price: 100.137 + i, fee: 0.99, currency: 'USD', fxRate: 34.123 })
      await setPrice(inst.id, '2026-06-08', 111.11 + i * 1.7)
    }
    for (let i = 0; i < 5; i++) {
      const inst = await makeInstrument()
      await addTx(userId, th.id, 'BUY', '2026-02-02', { instrumentId: inst.id, quantity: 100 * (i + 1), price: 33.25 + i })
      await setPrice(inst.id, '2026-06-09', 35.75 + i)
    }
    for (let i = 0; i < 4; i++) {
      const inst = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
      await addTx(userId, fund.id, 'BUY', '2026-03-03', { instrumentId: inst.id, quantity: 1234.5678, price: 10.1234 + i })
      await setPrice(inst.id, TODAY, 10.9876 + i)
    }
    await addTx(userId, bucket.id, 'DEPOSIT', '2026-01-25', { amount: 18000 })
    await addTx(userId, bucket.id, 'DEPOSIT', '2026-02-25', { amount: 3000 })

    const v = await computeValuation(userId, { today: TODAY })
    const sum = v.portfolios.reduce((a, p) => a + p.valueThb, 0)
    expect(Math.abs(v.total.valueThb - sum)).toBeLessThanOrEqual(0.01)
    expect(v.portfolios).toHaveLength(4)
    expect(v.priceAsOf).toBe('2026-06-08')
    expect(v.usdThb).toBe(36)

    const usView = v.portfolios.find((p) => p.id === us.id)!
    expect(usView.holdings).toHaveLength(10)
    const h = usView.holdings[0]!
    // PORT-05: price effect + FX effect = unrealized THB
    expect(h.priceEffectThb + h.fxEffectThb).toBeCloseTo(h.unrealizedThb, 2)
    expect(usView.holdings.reduce((a, x) => a + x.weightPct, 0)).toBeCloseTo(100, 1)

    const bucketView = v.portfolios.find((p) => p.id === bucket.id)!
    expect(bucketView.cash).toBe(21000)
    expect(bucketView.valueThb).toBe(21000)
  })

  it('BR-08: PENDING_CONFIRM transactions do not change holdings until confirmed', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument()
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: inst.id, quantity: 100, price: 10 })
    await addTx(userId, pf.id, 'SELL', '2026-06-01', { instrumentId: inst.id, quantity: 100, price: 12, status: 'PENDING_CONFIRM' })
    const v = await computeValuation(userId, { today: TODAY })
    expect(v.portfolios[0]!.holdings[0]!.quantity).toBe(100)
  })

  it('BR-04 / D-10: holding drawdown from the peak since purchase; snapshots give period changes', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument()
    await setPrice(inst.id, '2025-12-01', 500) // before purchase — must be ignored
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: inst.id, quantity: 10, price: 100 })
    await setPrice(inst.id, '2026-01-05', 100)
    await setPrice(inst.id, '2026-03-02', 200)
    await setPrice(inst.id, '2026-05-29', 180)
    await setPrice(inst.id, TODAY, 150)
    const v = await computeValuation(userId, { today: TODAY })
    const p = v.portfolios[0]!
    expect(p.holdings[0]!.drawdownPct).toBe(-25)
    expect(p.holdings[0]!.peakPrice).toBe(200)
    expect(p.drawdownPct).toBe(-25)
    expect(p.ytd.pnlThb).toBe(500)
    expect(p.ytd.pct).toBe(50)
    expect(p.mtd.pnlThb).toBe(-300)
    expect(p.day.pnlThb).toBe(-300)

    const stored = await getSnapshotSeries([pf.id])
    const series = stored.get(pf.id)!
    expect(series[0]!.date).toBe('2026-01-05')
    expect(series[series.length - 1]!.date).toBe(TODAY)
    // partial rebuild keeps earlier rows and rewrites the tail
    const r = await rebuildSnapshots(userId, { from: '2026-06-01', today: TODAY })
    expect(r.rows).toBe(10)
  })

  it('US closes are seen one Bangkok day later', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
    const inst = await makeInstrument({ market: 'US', currency: 'USD' })
    await setFx('2026-01-01', 35)
    await addTx(userId, pf.id, 'BUY', '2026-06-01', { instrumentId: inst.id, quantity: 1, price: 100, currency: 'USD', fxRate: 35 })
    await setPrice(inst.id, '2026-06-01', 100)
    await setPrice(inst.id, '2026-06-08', 110)
    await rebuildSnapshots(userId, { today: TODAY })
    const series = (await getSnapshotSeries([pf.id])).get(pf.id)!
    const at = (d: string) => series.find((s) => s.date === d)!.valueThb.toNumber()
    expect(at('2026-06-08')).toBe(3500)
    expect(at('2026-06-09')).toBe(3850)
  })

  it('PORT-05: a USD portfolio also gets a native view in USD (price only; FX stays in THB)', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
    const thb = await makePortfolio(userId)
    const inst = await makeInstrument({ market: 'US', currency: 'USD' })
    await setFx('2026-01-01', 35)
    await setFx('2026-06-01', 30) // dollar weakens
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: inst.id, quantity: 10, price: 100, currency: 'USD', fxRate: 35 })
    await addTx(userId, pf.id, 'DIVIDEND', '2026-03-02', { instrumentId: inst.id, amount: 5, tax: 0.75, currency: 'USD', fxRate: 33 })
    await setPrice(inst.id, '2026-01-05', 100)
    await setPrice(inst.id, '2026-05-29', 120)
    await setPrice(inst.id, TODAY, 130)
    await addTx(userId, thb.id, 'DEPOSIT', '2026-01-05', { amount: 1000 })

    const v = await computeValuation(userId, { today: TODAY })
    const p = v.portfolios.find((x) => x.id === pf.id)!
    expect(v.portfolios.find((x) => x.id === thb.id)!.native).toBeNull()
    const n = p.native!
    expect(n.currency).toBe('USD')
    expect(n.value).toBe(1300)
    expect(n.cost).toBe(1000)
    expect(n.unrealized).toBe(300)
    expect(n.unrealizedPct).toBe(30)
    expect(n.dividendsNet).toBe(4.25)
    // THB view: cost stays at the purchase rate, value moves with today's rate
    expect(p.unrealizedThb).toBeCloseTo(1300 * v.usdThb - 35_000, 2)
    expect(p.holdings[0]!.unrealizedNativePct).toBe(30)
    // MTD base: 31 May values the Friday 29 May close (120) → +100 USD
    expect(n.mtd.pnl).toBe(100)
    expect(n.mtd.pct).toBeCloseTo(8.3333, 3)
    expect(n.ytd.pnl).toBe(304.25)
    expect(n.drawdownPct).toBe(0)

    const series = await getNativeSeries(userId, pf.id, '2026-06-09')
    expect(series[0]!.date).toBe('2026-01-05')
    expect(series.find((s) => s.date === '2026-05-31')!.valueThb.toNumber()).toBe(1200) // USD
  })
})

describe('action inbox (DASH-03)', () => {
  it('is idempotent per dedupeKey, expires resolved situations and respects decisions', async () => {
    const userId = await t.user()
    const draft = { source: 'RULE' as const, kind: 'REBALANCE', severity: 'NORMAL' as const, title: 'ควร rebalance', dedupeKey: 'drift:p1:2026-06' }
    const a = await upsertAction(userId, draft)
    const b = await upsertAction(userId, { ...draft, title: 'ควร rebalance (อัปเดต)' })
    expect(a.created).toBe(true)
    expect(b.created).toBe(false)
    expect(b.id).toBe(a.id)
    await upsertAction(userId, { ...draft, kind: 'DRAWDOWN', severity: 'CRITICAL', title: 'drawdown', dedupeKey: 'drift:p2:2026-06' })
    let open = await listActions(userId)
    expect(open.map((x) => x.severity)).toEqual(['CRITICAL', 'NORMAL'])
    expect(open[1]!.title).toBe('ควร rebalance (อัปเดต)')
    expect(await countOpenActions(userId)).toEqual({ total: 2, critical: 1, info: 0 })

    // p2 no longer drifts
    expect(await resolveActions(userId, 'drift:', ['drift:p1:2026-06'])).toBe(1)
    open = await listActions(userId)
    expect(open).toHaveLength(1)
    // …and comes back if it happens again
    await upsertAction(userId, { ...draft, kind: 'DRAWDOWN', severity: 'CRITICAL', title: 'drawdown', dedupeKey: 'drift:p2:2026-06' })
    expect(await listActions(userId)).toHaveLength(2)

    await decideAction(userId, a.id, 'SNOOZE', { snoozeUntil: '2026-06-12' })
    expect(await listActions(userId)).toHaveLength(1)
    expect(await wakeSnoozed(userId, '2026-06-11')).toBe(0)
    expect(await wakeSnoozed(userId, '2026-06-12')).toBe(1)

    await decideAction(userId, a.id, 'REJECT', { note: 'ยังไม่อยากขาย' })
    const again = await upsertAction(userId, draft)
    expect(again.created).toBe(false)
    expect((await listActions(userId)).find((x) => x.id === a.id)).toBeUndefined()
    expect((await listActions(userId, { status: ['REJECTED'] }))[0]!.decisionNote).toBe('ยังไม่อยากขาย')
  })
})
