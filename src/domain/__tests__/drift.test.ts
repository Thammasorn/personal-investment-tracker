import { describe, expect, it } from 'vitest'
import {
  OTHER_KEY,
  allocateProRata,
  buildRebalancePlan,
  computeDrift,
  targetSumPct,
  validateAllocation,
  type DriftHolding,
  type DriftTarget,
} from '../drift'
import { D } from '../money'

const h = (id: string, valueThb: number, extra: Partial<DriftHolding> = {}): DriftHolding => ({
  instrumentId: id,
  symbol: id.toUpperCase(),
  assetClass: 'EQUITY',
  valueThb,
  price: 100,
  fxRate: 1,
  currency: 'THB',
  ...extra,
})
const t = (key: string, targetPct: number, kind: DriftTarget['kind'] = 'INSTRUMENT', label?: string): DriftTarget => ({ kind, key, targetPct, label })
const item = (r: ReturnType<typeof computeDrift>, key: string) => r.items.find((i) => i.key === key)!
const n = (d: { toNumber(): number }) => d.toNumber()

describe('BR-03 drift = actual weight − target weight', () => {
  it('GOAL-05: target 30 % band ±5 %, actual 36 % → out of band, over by 6 points', () => {
    const r = computeDrift({ targets: [t('a', 30), t('b', 70)], holdings: [h('a', 36_000), h('b', 64_000)], bandPct: 5 })
    const a = item(r, 'a')
    expect(n(a.actualPct)).toBe(36)
    expect(n(a.driftPct)).toBe(6)
    expect(a.outOfBand).toBe(true)
    expect(a.status).toBe('OVER')
    expect(n(a.gapThb)).toBe(-6000)
    expect(item(r, 'b').outOfBand).toBe(true)
    expect(item(r, 'b').status).toBe('UNDER')
    expect(r.outOfBand).toBe(true)
    expect(r.worst?.key).toBe('a')
    expect(n(r.maxAbsDriftPct)).toBe(6)
  })

  it('exactly on the band edge is still inside the band', () => {
    const r = computeDrift({ targets: [t('a', 30), t('b', 70)], holdings: [h('a', 35_000), h('b', 65_000)], bandPct: 5 })
    expect(r.outOfBand).toBe(false)
    expect(item(r, 'a').status).toBe('OK')
    expect(r.worst).toBeNull()
  })

  it('reports untargeted holdings and cash as "อื่น ๆ" with the unallocated remainder as its target', () => {
    const r = computeDrift({
      targets: [t('a', 50), t('b', 30)],
      holdings: [h('a', 50_000), h('b', 30_000), h('x', 12_000), h('y', 3_000)],
      cashThb: 5_000,
      bandPct: 5,
    })
    const other = item(r, OTHER_KEY)
    expect(other.kind).toBe('OTHER')
    expect(other.label).toBe('อื่น ๆ')
    expect(n(other.targetPct)).toBe(20)
    expect(n(other.valueThb)).toBe(20_000)
    expect(n(other.cashThb)).toBe(5_000)
    expect(other.members.map((m) => m.symbol)).toEqual(['X', 'Y'])
    expect(n(r.totalThb)).toBe(100_000)
    expect(n(r.targetSumPct)).toBe(80)
  })

  it('targets by ASSET_CLASS group holdings; an INSTRUMENT target wins over the class target', () => {
    const r = computeDrift({
      targets: [t('ETF', 60, 'ASSET_CLASS', 'ETF'), t('a', 10), t('EQUITY', 30, 'ASSET_CLASS', 'หุ้นรายตัว')],
      holdings: [h('voo', 40_000, { assetClass: 'ETF' }), h('qqq', 20_000, { assetClass: 'ETF' }), h('a', 25_000), h('b', 15_000)],
      bandPct: 5,
    })
    expect(n(item(r, 'ETF').actualPct)).toBe(60)
    expect(item(r, 'ETF').members).toHaveLength(2)
    expect(n(item(r, 'a').actualPct)).toBe(25)
    expect(item(r, 'a').status).toBe('OVER')
    expect(n(item(r, 'EQUITY').actualPct)).toBe(15)
    expect(item(r, 'EQUITY').status).toBe('UNDER')
    expect(r.items.find((i) => i.key === OTHER_KEY)).toBeUndefined()
  })

  it('a CASH class target takes the portfolio cash; a target without a holding shows 0 %', () => {
    const r = computeDrift({
      targets: [t('CASH', 10, 'ASSET_CLASS'), t('a', 60), t('z', 30, 'INSTRUMENT', 'ZZZ')],
      holdings: [h('a', 90_000)],
      cashThb: 10_000,
      bandPct: 5,
    })
    expect(n(item(r, 'CASH').actualPct)).toBe(10)
    expect(n(item(r, 'z').actualPct)).toBe(0)
    expect(item(r, 'z').label).toBe('ZZZ')
    expect(item(r, 'z').status).toBe('UNDER')
  })

  it('no targets (or all zero) → nothing is flagged; an empty portfolio is never out of band', () => {
    const none = computeDrift({ targets: [], holdings: [h('a', 10)], bandPct: 5 })
    expect(none.hasTargets).toBe(false)
    expect(none.outOfBand).toBe(false)
    const zero = computeDrift({ targets: [t('a', 0)], holdings: [h('a', 10)], bandPct: 5 })
    expect(zero.outOfBand).toBe(false)
    const empty = computeDrift({ targets: [t('a', 100)], holdings: [], bandPct: 5 })
    expect(empty.outOfBand).toBe(false)
    expect(n(empty.totalThb)).toBe(0)
    expect(buildRebalancePlan(empty).trades).toEqual([])
    expect(buildRebalancePlan(none).trades).toEqual([])
  })

  it('merges duplicate targets and uses the holding symbol when the target has no label', () => {
    const r = computeDrift({ targets: [t('a', 20), t('a', 10), t('b', 70)], holdings: [h('a', 30), h('b', 70)], bandPct: 5 })
    expect(r.items).toHaveLength(2)
    expect(n(item(r, 'a').targetPct)).toBe(30)
    expect(item(r, 'a').label).toBe('A')
  })
})

describe('GOAL-05 rebalance plan', () => {
  it('GOAL-05 acceptance: A 36 % vs 30 % ±5 % → sell exactly the amount that brings A back to 30 %', () => {
    const r = computeDrift({
      targets: [t('a', 30), t('b', 40), t('c', 30)],
      holdings: [h('a', 360_000, { price: 120, fxRate: 1 }), h('b', 380_000), h('c', 260_000)],
      bandPct: 5,
    })
    const plan = buildRebalancePlan(r)
    expect(plan.needed).toBe(true)
    const sell = plan.trades[0]!
    expect(sell.key).toBe('a')
    expect(sell.action).toBe('SELL')
    expect(n(sell.amountThb)).toBe(60_000) // 6 % of 1,000,000
    expect(n(sell.units!)).toBe(500) // 60,000 ÷ 120
    expect(n(sell.afterPct)).toBe(30)
    expect(sell.toTarget).toBe(true)
    // the proceeds go to the underweights pro-rata to their gap (b −2 → 20k, c −4 → 40k)
    const buys = plan.trades.filter((x) => x.action === 'BUY')
    expect(buys.map((x) => [x.key, n(x.amountThb)])).toEqual([
      ['c', 40_000],
      ['b', 20_000],
    ])
    expect(n(plan.totalSellThb)).toBe(n(plan.totalBuyThb))
    expect(plan.dcaOnly).toBe(false)
  })

  it('GOAL-05 BAND mode: A 36 % vs 30 % ±5 % → sell only enough to sit inside the band (34 %), not back to 30 %', () => {
    const r = computeDrift({
      targets: [t('a', 30), t('b', 40), t('c', 30)],
      holdings: [h('a', 360_000), h('b', 380_000), h('c', 260_000)],
      bandPct: 5,
    })
    const full = buildRebalancePlan(r, { mode: 'TARGET' })
    const band = buildRebalancePlan(r, { mode: 'BAND' })
    expect(band.mode).toBe('BAND')
    const sell = band.trades.find((x) => x.action === 'SELL')!
    expect(sell.key).toBe('a')
    // edge cushion: 30 + 5 × 0.8 = 34 % → sell 2 % of 1,000,000
    expect(n(sell.amountThb)).toBe(20_000)
    expect(n(sell.afterPct)).toBe(34)
    expect(n(band.totalSellThb)).toBeLessThan(n(full.totalSellThb))
    // nothing ends outside its band
    const after = computeDrift({
      targets: [t('a', 30), t('b', 40), t('c', 30)],
      holdings: ['a', 'b', 'c'].map((k) => {
        const tr = band.trades.find((x) => x.key === k)
        const v = { a: 360_000, b: 380_000, c: 260_000 }[k]!
        return h(k, v + (tr ? (tr.action === 'BUY' ? 1 : -1) * n(tr.amountThb) : 0))
      }),
      bandPct: 5,
    })
    expect(after.outOfBand).toBe(false)
  })

  it('GOAL-05 BAND mode: an "อื่น ๆ" group with no target is trimmed to inside the band, not sold off entirely', () => {
    const r = computeDrift({
      targets: [t('a', 60), t('b', 40)],
      holdings: [h('a', 500_000), h('b', 350_000), h('x', 150_000)],
      bandPct: 5,
    })
    expect(item(r, OTHER_KEY).outOfBand).toBe(true)
    const full = buildRebalancePlan(r, { mode: 'TARGET' })
    const band = buildRebalancePlan(r, { mode: 'BAND' })
    expect(n(full.trades.find((x) => x.key === OTHER_KEY)!.amountThb)).toBe(150_000)
    const other = band.trades.find((x) => x.key === OTHER_KEY)!
    expect(other.action).toBe('SELL')
    expect(n(other.amountThb)).toBe(110_000) // down to 4 % of 1,000,000
    expect(n(other.afterPct)).toBe(4)
  })

  it('GOAL-05 BAND mode: nothing out of band → no trades; the default mode stays TARGET', () => {
    const r = computeDrift({ targets: [t('a', 30), t('b', 70)], holdings: [h('a', 33_000), h('b', 67_000)], bandPct: 5 })
    expect(buildRebalancePlan(r, { mode: 'BAND' }).trades).toHaveLength(0)
    expect(buildRebalancePlan(r).mode).toBe('TARGET')
  })

  it('an underweight item beyond the band is bought back to target, funded by trimming the overweights', () => {
    const r = computeDrift({
      targets: [t('a', 40), t('b', 30), t('c', 30)],
      holdings: [h('a', 32_000), h('b', 34_000), h('c', 34_000)],
      bandPct: 5,
    })
    const plan = buildRebalancePlan(r)
    const byKey = new Map(plan.trades.map((x) => [x.key, x]))
    expect(byKey.get('a')!.action).toBe('BUY')
    expect(n(byKey.get('a')!.amountThb)).toBe(8_000)
    expect(n(byKey.get('b')!.amountThb)).toBe(4_000)
    expect(byKey.get('b')!.action).toBe('SELL')
    expect(byKey.get('b')!.toTarget).toBe(false)
    expect(n(byKey.get('c')!.amountThb)).toBe(4_000)
  })

  it('dcaFirst: new DCA money goes to the underweights first, then only what is still over is sold', () => {
    const r = computeDrift({
      targets: [t('a', 30), t('b', 70)],
      holdings: [h('a', 36_000), h('b', 64_000)],
      bandPct: 5,
    })
    // +5,000: A = 36,000 / 105,000 = 34.3 % → back inside the band, nothing to sell
    const small = buildRebalancePlan(r, { dcaFirst: true, monthlyDcaThb: 5_000 })
    expect(small.dcaOnly).toBe(true)
    expect(small.trades).toHaveLength(1)
    expect(small.trades[0]).toMatchObject({ key: 'b', action: 'BUY' })
    expect(n(small.trades[0]!.amountThb)).toBe(5_000)
    expect(n(small.trades[0]!.fromDcaThb)).toBe(5_000)
    expect(n(small.totalAfterThb)).toBe(105_000)

    // +1,000 is not enough: A = 36,000 / 101,000 = 35.6 % → sell down to 30 % of the new total
    const tiny = buildRebalancePlan(r, { dcaFirst: true, monthlyDcaThb: 1_000 })
    const sell = tiny.trades.find((x) => x.action === 'SELL')!
    expect(n(sell.amountThb)).toBe(36_000 - 0.3 * 101_000)
    const buy = tiny.trades.find((x) => x.action === 'BUY')!
    expect(n(buy.amountThb)).toBe(1_000 + 5_700)
    expect(n(buy.fromDcaThb)).toBe(1_000)
    expect(tiny.dcaOnly).toBe(false)
  })

  it('dcaFirst off ignores the DCA amount; DCA with nothing out of band is still allocated to the underweights', () => {
    const r = computeDrift({ targets: [t('a', 50), t('b', 50)], holdings: [h('a', 52_000), h('b', 48_000)], bandPct: 5 })
    expect(buildRebalancePlan(r, { dcaFirst: false, monthlyDcaThb: 9_999 }).trades).toEqual([])
    const plan = buildRebalancePlan(r, { dcaFirst: true, monthlyDcaThb: 10_000 })
    expect(plan.needed).toBe(false)
    expect(plan.trades.map((x) => [x.key, x.action, n(x.amountThb)])).toEqual([
      ['b', 'BUY', 7_000],
      ['a', 'BUY', 3_000],
    ])
  })

  it('units use price × FX; class / other items have no units', () => {
    const r = computeDrift({
      targets: [t('a', 50), t('ETF', 30, 'ASSET_CLASS')],
      holdings: [h('a', 70_000, { price: 200, fxRate: 35, currency: 'USD' }), h('e', 20_000, { assetClass: 'ETF' }), h('x', 10_000)],
      bandPct: 5,
    })
    const plan = buildRebalancePlan(r)
    const a = plan.trades.find((x) => x.key === 'a')!
    expect(n(a.amountThb)).toBe(20_000)
    expect(n(a.units!)).toBeCloseTo(20_000 / 7_000, 4)
    expect(n(a.amountNative!)).toBeCloseTo(20_000 / 35, 6)
    expect(a.currency).toBe('USD')
    const etf = plan.trades.find((x) => x.key === 'ETF')!
    expect(etf.units).toBeNull()
    expect(etf.amountNative).toBeNull()
    expect(etf.members).toEqual(['E'])
    // "อื่น ๆ" sits on its 20 % target share? no — 10 % vs 20 % → it is bought as well
    expect(plan.trades.find((x) => x.key === OTHER_KEY)?.action).toBe('BUY')
  })

  it('minTradeThb folds tiny balancing legs into the bigger ones', () => {
    const r = computeDrift({
      targets: [t('a', 30), t('b', 30), t('c', 28), t('d', 2), t('e', 10)],
      holdings: [h('a', 36_000), h('b', 26_000), h('c', 24_100), h('d', 1_900), h('e', 12_000)],
      bandPct: 5,
    })
    const all = buildRebalancePlan(r)
    expect(all.trades.filter((x) => x.action === 'BUY')).toHaveLength(3)
    const lean = buildRebalancePlan(r, { minTradeThb: 500 })
    expect(lean.trades.filter((x) => x.action === 'BUY').map((x) => x.key)).toEqual(['b', 'c'])
    expect(n(lean.totalBuyThb)).toBeCloseTo(6_000, 6)
  })
})

describe('allocateProRata', () => {
  const caps = () => new Map([['a', D(60)], ['b', D(30)], ['c', D(10)]])
  it('splits pro-rata and never exceeds a capacity', () => {
    const out = allocateProRata(50, caps())
    expect([...out].map(([k, v]) => [k, v.toNumber()])).toEqual([['a', 30], ['b', 15], ['c', 5]])
    const capped = allocateProRata(500, caps())
    expect([...capped.values()].map((v) => v.toNumber())).toEqual([60, 30, 10])
  })
  it('drops legs below the minimum only while the rest can absorb the amount', () => {
    expect([...allocateProRata(50, caps(), 6).keys()]).toEqual(['a', 'b'])
    expect([...allocateProRata(95, caps(), 20).keys()]).toEqual(['a', 'b', 'c'])
  })
  it('returns nothing for a zero amount or no capacity', () => {
    expect(allocateProRata(0, caps()).size).toBe(0)
    expect(allocateProRata(10, new Map([['a', D(0)]])).size).toBe(0)
  })
})

describe('GOAL-03 target allocation validation', () => {
  it('sum must be ≤ 100 %, no negatives, no duplicates, no empty keys', () => {
    expect(validateAllocation([t('a', 60), t('b', 40)])).toEqual([])
    expect(validateAllocation([t('a', 60), t('b', 41)])).toEqual(['OVER_100'])
    expect(validateAllocation([t('a', -1), t('a', 5), t('', 5)]).sort()).toEqual(['DUPLICATE', 'EMPTY_KEY', 'NEGATIVE'])
    expect(targetSumPct([t('a', 12.5), t('b', 7.5)]).toNumber()).toBe(20)
  })
})
