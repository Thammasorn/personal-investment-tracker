import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { addDays } from '@/domain/dates'
import { computeValuation } from '@/server/core/valuation'
import { trackedInstrumentIds } from '@/server/market'
import { getWatchlistInstrumentsForAi } from '../ai-contract'
import { createBuyPlan, followInstrument, getFollow, listFollows, saveThesis, unfollowInstrument } from '../index'

const t = useTestDb()
const TODAY = '2026-06-10'
const uniq = (s: string) => `${s}${randomUUID().slice(0, 4).toUpperCase()}`

/** daily closes from 400 days ago up to today: 100 → peak 150 (≈ 6 months ago) → `last` */
async function history(instrumentId: string, last: number) {
  for (let d = 400; d >= 0; d -= 5) {
    const date = addDays(TODAY, -d)
    const close = d > 180 ? 100 + ((400 - d) / 220) * 50 : 150 - ((180 - d) / 180) * (150 - last)
    await setPrice(instrumentId, date, close.toFixed(2))
  }
  await setPrice(instrumentId, addDays(TODAY, -1), (last * 0.98).toFixed(2))
  await setPrice(instrumentId, TODAY, last)
}

const valuation = (userId: string) => computeValuation(userId, { today: TODAY })

describe('WATCH-05 "หุ้นที่ติดตาม" — follow stocks that are not held', () => {
  it('WATCH-05: a followed stock shows price, day move, returns, distance from the 1-year high, benchmark and thesis upside', async () => {
    const userId = await t.user()
    const bm = await makeInstrument({ symbol: uniq('SPX'), market: 'US', currency: 'USD', assetClass: 'ETF' })
    await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', benchmarkSymbol: bm.symbol })
    await setPrice(bm.id, addDays(TODAY, -366), 100)
    await setPrice(bm.id, TODAY, 110)
    const inst = await makeInstrument({ symbol: uniq('ASML'), market: 'US', currency: 'USD' })
    await history(inst.id, 120)

    await followInstrument(userId, { instrumentId: inst.id, note: '  รอย่อ  ' })
    await saveThesis(userId, { instrumentId: inst.id, role: 'GROWTH', reason: 'EUV', targetPrice: 150 })

    const [f, ...rest] = await listFollows(userId, await valuation(userId))
    expect(rest).toHaveLength(0)
    expect(f).toMatchObject({ instrumentId: inst.id, followed: true, held: false, plan: null, note: 'รอย่อ', price: 120, priceDate: TODAY, high1y: 150 })
    expect(f!.dayChangePct).toBeCloseTo(2.04, 1)
    expect(f!.fromHighPct).toBeCloseTo(-20, 0)
    expect(f!.ret1y).not.toBeNull()
    expect(f!.benchmark).toEqual({ symbol: bm.symbol, ret1y: 10 })
    expect(f!.spark.length).toBeGreaterThan(10)
    expect(f!.spark.length).toBeLessThanOrEqual(60)
    expect(f!.spark.at(-1)).toBe(120)
    expect(f!.thesis.thesis?.role).toBe('GROWTH')
    expect(f!.thesis.upsidePct).toBe(25)
  })

  it('WATCH-05: following is idempotent, keeps or updates the note, and unfollow removes it', async () => {
    const userId = await t.user()
    const inst = await makeInstrument({ symbol: uniq('AOT') })
    await followInstrument(userId, { instrumentId: inst.id, note: 'แรก' })
    await followInstrument(userId, { instrumentId: inst.id })
    expect(await getFollow(userId, inst.id)).toEqual({ note: 'แรก' })
    await followInstrument(userId, { instrumentId: inst.id, note: 'ใหม่' })
    expect(await getFollow(userId, inst.id)).toEqual({ note: 'ใหม่' })
    // another user does not see it
    expect(await getFollow(await t.user(), inst.id)).toBeNull()

    const one = await listFollows(userId, await valuation(userId))
    expect(one.map((x) => x.instrumentId)).toEqual([inst.id])
    expect(one[0]).toMatchObject({ price: null, spark: [], fromHighPct: null })

    await unfollowInstrument(userId, inst.id)
    expect(await getFollow(userId, inst.id)).toBeNull()
    expect(await listFollows(userId, await valuation(userId))).toEqual([])
    await expect(followInstrument(userId, { instrumentId: randomUUID() })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('WATCH-05 / WATCH-07: open buy plans of stocks not held join the list; held ones only when followed', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TH_STOCK' })
    const planned = await makeInstrument({ symbol: uniq('BDMS') })
    const heldPlanned = await makeInstrument({ symbol: uniq('PTT') })
    const heldFollowed = await makeInstrument({ symbol: uniq('KBANK') })
    for (const i of [planned, heldPlanned, heldFollowed]) await history(i.id, 120)
    await addTx(userId, pf.id, 'BUY', addDays(TODAY, -30), { instrumentId: heldPlanned.id, quantity: 10, price: 120 })
    await addTx(userId, pf.id, 'BUY', addDays(TODAY, -30), { instrumentId: heldFollowed.id, quantity: 10, price: 120 })
    const plan = await createBuyPlan(userId, { instrumentId: planned.id, conditions: [{ key: 'p', type: 'PRICE_AT_OR_BELOW', params: { price: 100 } }] })
    await createBuyPlan(userId, { instrumentId: heldPlanned.id, conditions: [{ key: 'p', type: 'PRICE_AT_OR_BELOW', params: { price: 100 } }] })
    await followInstrument(userId, { instrumentId: heldFollowed.id })

    const list = await listFollows(userId, await valuation(userId))
    const by = new Map(list.map((x) => [x.instrumentId, x]))
    expect(by.get(planned.id)).toMatchObject({ followed: false, plan: { id: plan.id, status: 'WATCHING' } })
    expect(by.has(heldPlanned.id)).toBe(false)
    expect(by.get(heldFollowed.id)).toMatchObject({ followed: true, held: true, plan: null })
    expect(list.map((x) => x.symbol)).toEqual([...list.map((x) => x.symbol)].sort((a, b) => a.localeCompare(b)))
  })

  it('MKT-01 / AI-15: followed stocks get daily prices and are in the AI research queue', async () => {
    const userId = await t.user()
    const inst = await makeInstrument({ symbol: uniq('FOL'), market: 'US', currency: 'USD' })
    await followInstrument(userId, { instrumentId: inst.id })
    expect(await trackedInstrumentIds()).toContain(inst.id)
    const queue = await getWatchlistInstrumentsForAi(userId)
    expect(queue).toContainEqual(expect.objectContaining({ instrumentId: inst.id, symbol: inst.symbol, status: 'FOLLOWING' }))
  })
})
