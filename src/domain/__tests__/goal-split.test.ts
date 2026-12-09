import { describe, expect, it } from 'vitest'
import { amountOfShare, equalSplit, freeShare, normalizeShare, sameSplit, sharesFromAmounts, sliceValues, totalShare, validateSplit } from '../goal-split'
import { sum } from '../money'

const n = (v: { toNumber(): number }) => v.toNumber()

describe('GOAL-08 shared portfolios — split math', () => {
  it('GOAL-08: a share is kept to 8 decimals and rounded down', () => {
    expect(normalizeShare('33.333333339').toFixed()).toBe('33.33333333')
    expect(normalizeShare(70).toFixed()).toBe('70')
  })

  it('GOAL-08: slices follow the share and add up to the portfolio value', () => {
    const r = sliceValues(1_000_000, [
      { goalId: 'retire', sharePct: 70 },
      { goalId: 'wedding', sharePct: 30 },
    ])
    expect(r.slices.map((s) => n(s.value))).toEqual([700_000, 300_000])
    expect(n(r.unassigned)).toBe(0)
    expect(n(r.unassignedPct)).toBe(0)
    // the market moves the portfolio — every slice moves with it
    const up = sliceValues(1_100_000, [
      { goalId: 'retire', sharePct: 70 },
      { goalId: 'wedding', sharePct: 30 },
    ])
    expect(up.slices.map((s) => n(s.value))).toEqual([770_000, 330_000])
  })

  it('GOAL-08: shares below 100 leave the rest without a goal', () => {
    const shares = [
      { goalId: 'a', sharePct: 25 },
      { goalId: 'b', sharePct: 15 },
    ]
    const r = sliceValues(200_000, shares)
    expect(r.slices.map((s) => n(s.value))).toEqual([50_000, 30_000])
    expect(n(r.unassignedPct)).toBe(60)
    expect(n(r.unassigned)).toBe(120_000)
    expect(n(totalShare(shares))).toBe(40)
    expect(n(freeShare(shares))).toBe(60)
    expect(n(sliceValues(5000, []).unassigned)).toBe(5000)
  })

  it('GOAL-08: rounding never loses or invents a satang', () => {
    const thirds = equalSplit(['a', 'b', 'c'])
    expect(n(sum(thirds.map((s) => s.sharePct)))).toBe(100)
    const r = sliceValues('100.00', thirds)
    expect(n(sum(r.slices.map((s) => s.value)))).toBe(100)
    expect(n(r.unassigned)).toBe(0)
    // with money left over, the difference lands on the part without a goal
    const part = sliceValues('100.01', [
      { goalId: 'a', sharePct: '33.33333333' },
      { goalId: 'b', sharePct: '33.33333333' },
    ])
    expect(n(sum(part.slices.map((s) => s.value)).plus(part.unassigned))).toBe(100.01)
    expect(part.unassigned.gte(0)).toBe(true)
  })

  it('GOAL-08: a baht amount becomes a share that reads back to the same amount', () => {
    const value = '12345678.91'
    const shares = sharesFromAmounts(value, [{ goalId: 'wedding', amount: 300_000 }])!
    expect(n(amountOfShare(value, shares[0]!.sharePct))).toBe(300_000)
    expect(validateSplit(shares)).toEqual([])
  })

  it('GOAL-08: amounts that cover the whole portfolio give exactly 100 %', () => {
    const shares = sharesFromAmounts(1000, [
      { goalId: 'a', amount: '333.33' },
      { goalId: 'b', amount: '333.33' },
      { goalId: 'c', amount: '333.34' },
    ])!
    expect(n(sum(shares.map((s) => s.sharePct)))).toBe(100)
    expect(validateSplit(shares)).toEqual([])
  })

  it('GOAL-08: baht cannot be turned into a share of an empty portfolio', () => {
    expect(sharesFromAmounts(0, [{ goalId: 'a', amount: 100 }])).toBeNull()
  })

  it('GOAL-08: a split is refused when it is above 100 %, repeats a goal or has an empty share', () => {
    expect(validateSplit([{ goalId: 'a', sharePct: 60 }, { goalId: 'b', sharePct: 40.00000001 }])).toEqual(['OVER_100'])
    expect(validateSplit([{ goalId: 'a', sharePct: 10 }, { goalId: 'a', sharePct: 10 }])).toEqual(['DUPLICATE_GOAL'])
    expect(validateSplit([{ goalId: 'a', sharePct: 0 }])).toEqual(['NOT_POSITIVE'])
    expect(validateSplit(sharesFromAmounts(1000, [{ goalId: 'a', amount: 1200 }])!)).toEqual(['OVER_100'])
    expect(validateSplit([])).toEqual([])
  })

  it('GOAL-08: equal split and comparing two splits', () => {
    expect(equalSplit([])).toEqual([])
    expect(equalSplit(['a', 'b']).map((s) => n(s.sharePct))).toEqual([50, 50])
    expect(sameSplit([{ goalId: 'a', sharePct: 70 }, { goalId: 'b', sharePct: 30 }], [{ goalId: 'b', sharePct: '30.00' }, { goalId: 'a', sharePct: 70 }])).toBe(true)
    expect(sameSplit([{ goalId: 'a', sharePct: 70 }], [{ goalId: 'a', sharePct: 60 }])).toBe(false)
    expect(sameSplit([{ goalId: 'a', sharePct: 70 }], [{ goalId: 'b', sharePct: 70 }])).toBe(false)
    expect(sameSplit([{ goalId: 'a', sharePct: 70 }], [])).toBe(false)
  })

  it('GOAL-08: a portfolio worth nothing gives every goal nothing', () => {
    const r = sliceValues(0, [{ goalId: 'a', sharePct: 100 }])
    expect(n(r.slices[0]!.value)).toBe(0)
    expect(n(r.unassigned)).toBe(0)
  })
})
