import { describe, expect, it } from 'vitest'
import { weekBars } from '../bars'

const WEEKS = ['2026-11-30', '2026-12-07', '2026-12-14']

describe('calendar range bars', () => {
  it('NOTE-17: a range is clipped to each week with ◂ / ▸ where it goes on', () => {
    const [w1, w2, w3] = weekBars(WEEKS, [{ id: 'a', start: '2026-12-04', end: '2026-12-08' }])
    expect(w1!.segments).toEqual([{ id: 'a', startCol: 4, endCol: 6, lane: 0, continuesLeft: false, continuesRight: true }])
    expect(w2!.segments).toEqual([{ id: 'a', startCol: 0, endCol: 1, lane: 0, continuesLeft: true, continuesRight: false }])
    expect(w3!.segments).toEqual([])
    expect(w1!.lanes).toBe(1)
    expect(w3!.lanes).toBe(0)
  })

  it('NOTE-17: overlapping ranges take separate lanes (earlier start, then longer, then view order)', () => {
    const [w] = weekBars(
      ['2026-12-07'],
      [
        { id: 'short', start: '2026-12-08', end: '2026-12-08' },
        { id: 'long', start: '2026-12-08', end: '2026-12-11' },
        { id: 'early', start: '2026-12-07', end: '2026-12-09' },
        { id: 'apart', start: '2026-12-12', end: '2026-12-13' },
      ],
    )
    const lane = Object.fromEntries(w!.segments.map((s) => [s.id, s.lane]))
    expect(lane).toEqual({ early: 0, long: 1, short: 2, apart: 0 })
    expect(w!.lanes).toBe(3)
  })

  it('NOTE-17: a range keeps its lane from the week above when it is free', () => {
    const [w1, w2] = weekBars(WEEKS.slice(0, 2), [
      { id: 'x', start: '2026-12-01', end: '2026-12-02' },
      { id: 'y', start: '2026-12-05', end: '2026-12-08' },
      { id: 'z', start: '2026-12-01', end: '2026-12-06' },
    ])
    expect(w1!.segments.find((s) => s.id === 'y')!.lane).toBe(1)
    expect(w2!.segments.find((s) => s.id === 'y')!.lane).toBe(1)
  })

  it('NOTE-17: ranges beyond the lane limit go to the overflow of every day they cover', () => {
    const ranges = ['a', 'b', 'c', 'd'].map((id) => ({ id, start: '2026-12-08', end: '2026-12-09' }))
    const [w] = weekBars(['2026-12-07'], ranges, 3)
    expect(w!.segments).toHaveLength(3)
    expect([...w!.overflow.entries()]).toEqual([
      ['2026-12-08', ['d']],
      ['2026-12-09', ['d']],
    ])
  })
})
