import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { portfolioSnapshots } from '@/db/schema'
import { addDays, eachDay } from '@/domain/dates'
import { getSnapshotSeries, rebuildSnapshots } from '../snapshots'
import { computeValuation } from '../valuation'

const t = useTestDb()
const TODAY = '2026-12-10'

/** Largest day-over-day TWR move (%) in a stored series. */
function maxDailyTwrMove(series: { twrIndex: { toNumber(): number } }[]): number {
  let max = 0
  for (let i = 1; i < series.length; i++) {
    const r = series[i]!.twrIndex.toNumber() / series[i - 1]!.twrIndex.toNumber() - 1
    max = Math.max(max, Math.abs(r) * 100)
  }
  return max
}

describe('snapshot rebuild (NFR-01, RPT-01)', () => {
  it('NFR-01 / RPT-01: a partial rebuild after price history was replaced rewrites the stale rows — no value/TWR cliff', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
    const inst = await makeInstrument({ market: 'US', currency: 'USD' })
    await setFx('2026-01-01', 35)
    await addTx(userId, pf.id, 'BUY', '2026-10-01', { instrumentId: inst.id, quantity: 10, price: 100, currency: 'USD', fxRate: 35 })
    // placeholder history (e.g. the demo seed's synthetic walk): flat at 100
    for (const d of eachDay('2026-09-28', TODAY)) await setPrice(inst.id, d, 100)
    await rebuildSnapshots(userId, { today: TODAY })

    // live data replaces the whole history at a different level (200), as `refreshPrices` does
    for (const d of eachDay('2026-09-28', TODAY)) await setPrice(inst.id, d, 200)
    // the daily job only asks for the last 10 days
    await rebuildSnapshots(userId, { from: addDays(TODAY, -10), today: TODAY })

    const series = (await getSnapshotSeries([pf.id])).get(pf.id)!
    const at = (d: string) => series.find((s) => s.date === d)!
    // rows before `from` were rewritten too: same price level on both sides of the boundary
    expect(at('2026-11-29').valueThb.toNumber()).toBe(70_000)
    expect(at('2026-11-30').valueThb.toNumber()).toBe(70_000)
    expect(maxDailyTwrMove(series.filter((s) => s.date > '2026-10-02'))).toBeLessThan(0.0001)
    // every stored row agrees with a fresh full rebuild
    const before = series.map((s) => [s.date, s.valueThb.toString(), s.twrIndex.toString()])
    await rebuildSnapshots(userId, { today: TODAY })
    const after = (await getSnapshotSeries([pf.id])).get(pf.id)!.map((s) => [s.date, s.valueThb.toString(), s.twrIndex.toString()])
    expect(after).toEqual(before)

    // an older splice (stale rows deep in the past, the row before `from` already fresh) heals too
    await db
      .update(portfolioSnapshots)
      .set({ valueThb: '35000', twrIndex: '100' })
      .where(and(eq(portfolioSnapshots.portfolioId, pf.id), eq(portfolioSnapshots.date, '2026-11-15')))
    const r = await rebuildSnapshots(userId, { from: addDays(TODAY, -10), today: TODAY })
    expect(r.rows).toBe(26) // 15 Nov → 10 Dec
    const healed = (await getSnapshotSeries([pf.id])).get(pf.id)!.map((s) => [s.date, s.valueThb.toString(), s.twrIndex.toString()])
    expect(healed).toEqual(before)
  })

  it('NFR-01: a partial rebuild keeps (does not rewrite) earlier rows while they still match', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument()
    await addTx(userId, pf.id, 'BUY', '2026-11-02', { instrumentId: inst.id, quantity: 100, price: 10 })
    await setPrice(inst.id, '2026-11-02', 10)
    await setPrice(inst.id, '2026-12-05', 11)
    await rebuildSnapshots(userId, { today: TODAY })
    const r = await rebuildSnapshots(userId, { from: '2026-12-01', today: TODAY })
    expect(r.rows).toBe(10)
  })

  it('NFR-01: a held position with no close on a day is carried at its last close, never at 0', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    await addTx(userId, pf.id, 'BUY', '2026-12-01', { instrumentId: inst.id, quantity: 1000, price: 10 })
    await setPrice(inst.id, '2026-12-01', 10)
    await setPrice(inst.id, '2026-12-08', 12) // NAV gap 2–7 Dec, nothing after the 8th
    await rebuildSnapshots(userId, { today: TODAY })
    const series = (await getSnapshotSeries([pf.id])).get(pf.id)!
    expect(series.map((s) => s.valueThb.toNumber())).toEqual([10_000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000, 12_000, 12_000, 12_000])
  })
})

describe('valuation as-of date (MKT-07)', () => {
  it('MKT-07: dataAsOf is the latest Bangkok day of the prices used, consistent with lastMove.date', async () => {
    const userId = await t.user()
    const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD' })
    const fund = await makePortfolio(userId, { type: 'TAX_FUND' })
    const bucket = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true })
    await setFx('2026-01-01', 35)
    const stock = await makeInstrument({ market: 'US', currency: 'USD' })
    const nav = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    await addTx(userId, us.id, 'BUY', '2026-11-02', { instrumentId: stock.id, quantity: 10, price: 100, currency: 'USD', fxRate: 35 })
    await addTx(userId, fund.id, 'BUY', '2026-11-02', { instrumentId: nav.id, quantity: 1000, price: 10 })
    await addTx(userId, bucket.id, 'DEPOSIT', '2026-11-02', { amount: 5000 })
    await setPrice(stock.id, '2026-11-02', 100)
    await setPrice(stock.id, '2026-12-08', 101)
    await setPrice(stock.id, '2026-12-09', 105) // US close of 9 Dec — known in Bangkok on the 10th
    await setPrice(nav.id, '2026-11-02', 10)
    await setPrice(nav.id, '2026-12-08', 11) // fund NAV published with a lag

    const v = await computeValuation(userId, { today: TODAY })
    const usView = v.portfolios.find((p) => p.id === us.id)!
    const fundView = v.portfolios.find((p) => p.id === fund.id)!
    expect(usView.dataAsOf).toBe('2026-12-10')
    expect(usView.holdings[0]!.dataAsOf).toBe('2026-12-10')
    expect(usView.holdings[0]!.priceDate).toBe('2026-12-09')
    expect(usView.lastMove.date).toBe(usView.dataAsOf)
    expect(fundView.dataAsOf).toBe('2026-12-08')
    expect(v.portfolios.find((p) => p.id === bucket.id)!.dataAsOf).toBeNull()
    expect(v.dataAsOf).toBe('2026-12-10')
    // raw oldest close date is still there for back-compat
    expect(v.priceAsOf).toBe('2026-12-08')
  })
})
