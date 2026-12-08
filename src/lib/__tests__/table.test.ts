import { describe, expect, it } from 'vitest'
import { filterRows, matchesQuery, nextSort, sortRows, type SortAccessors } from '../table'

type Row = { symbol: string; name: string; value: number; day: number | null; date: string | null }
const rows: Row[] = [
  { symbol: 'SCBVIET(SSF)', name: 'กองทุนเปิดไทยพาณิชย์ หุ้นเวียดนาม', value: 492831.1, day: -1.11, date: '2026-12-08' },
  { symbol: 'KT-WTAI RMF', name: 'กองทุนเปิดเคแทม เวิลด์ เทคโนโลยี', value: 49623.76, day: 0.35, date: '2026-12-04' },
  { symbol: 'SCBSEMI(SSF)', name: 'กองทุนเปิดไทยพาณิชย์ Semiconductor', value: 86285.59, day: null, date: null },
  { symbol: 'KKP US500 RMF-UH', name: 'กองทุนเปิดเคเคพี US500', value: 57768.43, day: -1.18, date: '2026-12-04' },
]
const by: SortAccessors<Row, 'symbol' | 'value' | 'day' | 'date'> = {
  symbol: (r) => r.symbol,
  value: (r) => r.value,
  day: (r) => r.day,
  date: (r) => r.date,
}
const symbols = (list: Row[]) => list.map((r) => r.symbol.split(/[ (]/)[0])

describe('sortRows', () => {
  it('PORT-04: no sort keeps the order the table came in (largest holding first)', () => {
    expect(sortRows(rows, null, by)).toBe(rows)
  })

  it('PORT-04: sorts numbers by size in both directions without touching the input', () => {
    const before = [...rows]
    expect(symbols(sortRows(rows, { key: 'value', dir: 'asc' }, by))).toEqual(['KT-WTAI', 'KKP', 'SCBSEMI', 'SCBVIET'])
    expect(symbols(sortRows(rows, { key: 'value', dir: 'desc' }, by))).toEqual(['SCBVIET', 'SCBSEMI', 'KKP', 'KT-WTAI'])
    expect(rows).toEqual(before)
  })

  it('PORT-04: sorts text alphabetically, ignoring case and reading digits as numbers', () => {
    expect(symbols(sortRows(rows, { key: 'symbol', dir: 'asc' }, by))).toEqual(['KKP', 'KT-WTAI', 'SCBSEMI', 'SCBVIET'])
    const funds = [{ s: 'scb10' }, { s: 'SCB2' }, { s: 'Scb1' }]
    expect(sortRows(funds, { key: 's', dir: 'asc' }, { s: (r) => r.s }).map((r) => r.s)).toEqual(['Scb1', 'SCB2', 'scb10'])
  })

  it('PORT-04: rows without a value stay at the bottom in either direction', () => {
    expect(symbols(sortRows(rows, { key: 'day', dir: 'asc' }, by))).toEqual(['KKP', 'SCBVIET', 'KT-WTAI', 'SCBSEMI'])
    expect(symbols(sortRows(rows, { key: 'day', dir: 'desc' }, by))).toEqual(['KT-WTAI', 'SCBVIET', 'KKP', 'SCBSEMI'])
  })

  it('PORT-04: ISO dates sort chronologically and ties keep their original order', () => {
    expect(symbols(sortRows(rows, { key: 'date', dir: 'desc' }, by))).toEqual(['SCBVIET', 'KT-WTAI', 'KKP', 'SCBSEMI'])
    expect(symbols(sortRows(rows, { key: 'date', dir: 'asc' }, by))).toEqual(['KT-WTAI', 'KKP', 'SCBVIET', 'SCBSEMI'])
  })
})

describe('nextSort', () => {
  it('PORT-04: a header click cycles first direction → opposite → default order', () => {
    const first = nextSort(null, 'value', 'desc')
    expect(first).toEqual({ key: 'value', dir: 'desc' })
    const second = nextSort(first, 'value', 'desc')
    expect(second).toEqual({ key: 'value', dir: 'asc' })
    expect(nextSort(second, 'value', 'desc')).toBeNull()
  })

  it('PORT-04: clicking another column starts that column from its own first direction', () => {
    expect(nextSort({ key: 'value', dir: 'asc' }, 'symbol')).toEqual({ key: 'symbol', dir: 'asc' })
    expect(nextSort({ key: 'symbol', dir: 'asc' }, 'value', 'desc')).toEqual({ key: 'value', dir: 'desc' })
  })
})

describe('filterRows', () => {
  const texts = (r: Row) => [r.symbol, r.name]

  it('PORT-04: an empty query returns every row', () => {
    expect(filterRows(rows, '  ', texts)).toBe(rows)
  })

  it('PORT-04: finds by symbol or Thai fund name, ignoring case', () => {
    expect(symbols(filterRows(rows, 'scbsemi', texts))).toEqual(['SCBSEMI'])
    expect(symbols(filterRows(rows, 'เวียดนาม', texts))).toEqual(['SCBVIET'])
    expect(filterRows(rows, 'ไม่มีกองนี้', texts)).toEqual([])
  })

  it('PORT-04: every word must match, in any field and any order', () => {
    expect(symbols(filterRows(rows, 'rmf us500', texts))).toEqual(['KKP'])
    expect(symbols(filterRows(rows, 'rmf', texts))).toEqual(['KT-WTAI', 'KKP'])
  })

  it('PORT-04: a word never matches across two fields', () => {
    expect(matchesQuery(['AB', 'CD'], 'bc')).toBe(false)
    expect(matchesQuery(['AB', null, 42], '42')).toBe(true)
  })
})
