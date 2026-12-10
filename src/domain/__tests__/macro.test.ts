import { describe, expect, it } from 'vitest'
import { addMonths, type ISODate } from '@/domain/dates'
import { MACRO_SERIES, SAHM_TRIGGER, macroIndicator, macroIndicators, pointOnOrBefore, sahmValue, yoySeries, type MacroPoint } from '@/domain/macro'

const def = (key: string) => MACRO_SERIES.find((s) => s.key === key)!

/** One value per month starting at `from` (the 1st), as FRED dates monthly series. */
const monthly = (from: ISODate, values: number[]): MacroPoint[] => values.map((value, i) => ({ date: addMonths(from, i), value }))

describe('US economic indicators (FRED)', () => {
  it('MKT-08: a daily series — latest value, change over ~1 month and ~1 year, last 13 months for the sparkline', () => {
    const points: MacroPoint[] = [
      { date: '2025-10-01', value: 4.1 },
      { date: '2025-12-09', value: 4.17 },
      { date: '2026-11-07', value: 4.86 },
      { date: '2026-11-10', value: 4.9 },
      { date: '2026-12-08', value: 5.01 },
      { date: '2026-12-08', value: 5.01 }, // duplicate date
      { date: '2026-12-09', value: Number.NaN }, // missing day
    ]
    const i = macroIndicator(def('YIELD_10Y'), [...points].reverse())
    expect(i).toMatchObject({ key: 'YIELD_10Y', seriesId: 'DGS10', asOf: '2026-12-08', value: 5.01, change1m: 0.15, change1y: 0.91 })
    expect(i.recent.map((p) => p.date)).toEqual(['2025-12-09', '2026-11-07', '2026-11-10', '2026-12-08'])
    expect(i.inverted).toBeUndefined()
  })

  it('MKT-08: CPI becomes inflation year on year; monthly changes compare releases', () => {
    const cpi = monthly('2024-11-01', [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 102, 103, 103, 103, 103, 103, 103, 103, 103, 103, 103, 103, 105.06])
    expect(yoySeries(cpi).map((p) => p.value)).toEqual([2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3])
    const i = macroIndicator(def('INFLATION'), cpi)
    expect(i).toMatchObject({ seriesId: 'CPIAUCSL', freq: 'M', asOf: '2026-11-01', value: 3, change1m: 0, change1y: 1 })
    expect(yoySeries([{ date: '2025-01-01', value: 0 }, { date: '2026-01-01', value: 5 }])).toEqual([])
  })

  it('MKT-08: the yield curve reports when it is inverted', () => {
    expect(macroIndicator(def('CURVE_10Y2Y'), [{ date: '2026-12-09', value: -0.12 }]).inverted).toBe(true)
    expect(macroIndicator(def('CURVE_10Y2Y'), [{ date: '2026-12-09', value: 0.14 }]).inverted).toBe(false)
  })

  it('MKT-08: Sahm rule — 3-month average unemployment against its low of the previous 12 months', () => {
    const calm = monthly('2025-09-01', [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4])
    expect(sahmValue(calm)).toBe(0)
    expect(sahmValue(calm.slice(1))).toBeNull()
    const rising = monthly('2025-09-01', [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4.4, 4.6, 4.8])
    expect(sahmValue(rising)).toBe(0.6)
    const u = macroIndicator(def('UNEMPLOYMENT'), rising)
    expect(u.sahm).toEqual({ value: 0.6, triggered: true })
    expect(u.sahm!.value).toBeGreaterThanOrEqual(SAHM_TRIGGER)
    expect(macroIndicator(def('UNEMPLOYMENT'), rising.slice(-3)).sahm).toBeNull()
  })

  it('MKT-08: nothing stored → every indicator present but empty, in display order', () => {
    const all = macroIndicators({})
    expect(all.map((i) => i.key)).toEqual(MACRO_SERIES.map((s) => s.key))
    expect(all.every((i) => i.value === null && i.asOf === null && i.recent.length === 0)).toBe(true)
    expect(all.find((i) => i.key === 'UNEMPLOYMENT')!.sahm).toBeNull()
    expect(macroIndicators({ DGS10: [{ date: '2026-12-08', value: 5 }] })[0]).toMatchObject({ value: 5, change1m: null, change1y: null })
  })

  it('MKT-08: the point on or before a date', () => {
    const pts = [
      { date: '2026-01-05', value: 1 },
      { date: '2026-01-07', value: 2 },
    ]
    expect(pointOnOrBefore(pts, '2026-01-06')).toEqual({ date: '2026-01-05', value: 1 })
    expect(pointOnOrBefore(pts, '2026-01-04')).toBeNull()
  })
})
