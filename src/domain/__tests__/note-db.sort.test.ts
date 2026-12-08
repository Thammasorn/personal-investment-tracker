// NOTE-17 database-in-page: row order — per sort key, empties last, then position, then id.
import { describe, expect, it } from 'vitest'
import {
  collatorOf,
  compareRows,
  makeCollator,
  sortRows,
  withLive,
  type DbRowModel,
  type LiveValues,
  type ViewSort,
} from '../note-db'
import {
  INST_AAPL,
  INST_PTT,
  INST_VOO,
  OPT_DOING,
  OPT_DONE,
  OPT_TODO,
  ctx,
  col,
  liveCol,
  row,
} from './note-db.fixtures'

const title = col('TITLE')
const text = col('TEXT')
const num = col('NUMBER')
const date = col('DATE')
const sel = col('SELECT')
const multi = col('MULTI_SELECT')
const check = col('CHECKBOX')
const url = col('URL')
const inst = col('INSTRUMENT')
const price = liveCol(inst, 'price')
const cols = [title, text, num, date, sel, multi, check, url, inst, price]

const ids = (rows: DbRowModel[]) => rows.map((r) => r.id)
const asc = (c: { id: string }): ViewSort => ({ columnId: c.id, dir: 'ASC' })
const desc = (c: { id: string }): ViewSort => ({ columnId: c.id, dir: 'DESC' })

describe('makeCollator / collatorOf', () => {
  it('NOTE-17: Thai, numeric, base sensitivity', () => {
    const c = makeCollator()
    expect(c.compare('a2', 'a10')).toBeLessThan(0)
    expect(c.compare('A', 'a')).toBe(0)
    expect(c.resolvedOptions().numeric).toBe(true)
  })
  it('NOTE-17: collatorOf uses ctx.collator, else one shared default', () => {
    const mine = makeCollator()
    expect(collatorOf({ collator: mine })).toBe(mine)
    expect(collatorOf({})).toBe(collatorOf({}))
  })
})

describe('sortRows', () => {
  it('NOTE-17: no sorts → position then id (plain <, not localeCompare)', () => {
    const rows = [
      row('b', {}, { position: 'a1' }),
      row('a', {}, { position: 'a1' }),
      row('c', {}, { position: 'Z' }),
    ]
    expect(ids(sortRows(rows, [], cols, ctx))).toEqual(['c', 'a', 'b'])
  })
  it('NOTE-17: does not mutate its input', () => {
    const rows = [row('b'), row('a')]
    sortRows(rows, [], cols, ctx)
    expect(ids(rows)).toEqual(['b', 'a'])
  })
  it('NOTE-17: TITLE / TEXT / URL with the Thai numeric collator', () => {
    const rows = [
      row('1', {}, { title: 'item 10' }),
      row('2', {}, { title: 'item 2' }),
      row('3', {}, { title: '' }),
    ]
    expect(ids(sortRows(rows, [asc(title)], cols, ctx))).toEqual(['2', '1', '3'])
    expect(ids(sortRows(rows, [desc(title)], cols, ctx))).toEqual(['1', '2', '3'])
    const t = [row('x', { [text.id]: 'ข' }), row('y', { [text.id]: 'ก' })]
    expect(ids(sortRows(t, [asc(text)], cols, ctx))).toEqual(['y', 'x'])
    const u = [row('x', { [url.id]: 'https://b' }), row('y', { [url.id]: 'https://a' })]
    expect(ids(sortRows(u, [asc(url)], cols, ctx))).toEqual(['y', 'x'])
  })
  it('NOTE-17: NUMBER by decimal value; empties last in both directions', () => {
    const rows = [
      row('a', { [num.id]: '10' }),
      row('b', { [num.id]: '9.5' }),
      row('e'),
      row('c', { [num.id]: '-100' }),
      row('f', { [num.id]: 'bad' }),
    ]
    expect(ids(sortRows(rows, [asc(num)], cols, ctx))).toEqual(['c', 'b', 'a', 'e', 'f'])
    expect(ids(sortRows(rows, [desc(num)], cols, ctx))).toEqual(['a', 'b', 'c', 'e', 'f'])
  })
  it('NOTE-17: DATE by ISO date', () => {
    const rows = [
      row('a', { [date.id]: '2026-12-01' }),
      row('b', { [date.id]: '2026-02-01' }),
      row('c'),
    ]
    expect(ids(sortRows(rows, [asc(date)], cols, ctx))).toEqual(['b', 'a', 'c'])
    expect(ids(sortRows(rows, [desc(date)], cols, ctx))).toEqual(['a', 'b', 'c'])
  })
  it('NOTE-17: SELECT by option order; deleted options are empty', () => {
    const rows = [
      row('done', { [sel.id]: OPT_DONE.id }),
      row('gone', { [sel.id]: 'o-gone' }),
      row('todo', { [sel.id]: OPT_TODO.id }),
      row('doing', { [sel.id]: OPT_DOING.id }),
    ]
    expect(ids(sortRows(rows, [asc(sel)], cols, ctx))).toEqual(['todo', 'doing', 'done', 'gone'])
  })
  it('NOTE-17: MULTI_SELECT lexicographic over option order (a prefix first)', () => {
    const rows = [
      row('a', { [multi.id]: [OPT_DOING.id, OPT_TODO.id] }),
      row('b', { [multi.id]: [OPT_DOING.id] }),
      row('c', { [multi.id]: [OPT_TODO.id, OPT_DONE.id] }),
      row('d', { [multi.id]: [OPT_DOING.id, OPT_DONE.id] }),
    ]
    expect(ids(sortRows(rows, [asc(multi)], cols, ctx))).toEqual(['c', 'b', 'a', 'd'])
  })
  it('NOTE-17: CHECKBOX — unticked < ticked, unticked is not empty', () => {
    const rows = [row('t', { [check.id]: true }), row('u')]
    expect(ids(sortRows(rows, [asc(check)], cols, ctx))).toEqual(['u', 't'])
    expect(ids(sortRows(rows, [desc(check)], cols, ctx))).toEqual(['t', 'u'])
  })
  it('NOTE-17: INSTRUMENT by symbol (not by id); unknown ids by the id; empties last', () => {
    // ids sort i-aapl < i-ptt < i-voo; symbols AAPL < PTT < VOO; 'i-zzz' unknown → its id as the key
    const rows = [
      row('voo', { [inst.id]: INST_VOO }),
      row('none'),
      row('ptt', { [inst.id]: INST_PTT }),
      row('unknown', { [inst.id]: 'i-zzz' }),
      row('aapl', { [inst.id]: INST_AAPL }),
    ]
    expect(ids(sortRows(rows, [asc(inst)], cols, ctx))).toEqual([
      'aapl',
      'unknown',
      'ptt',
      'voo',
      'none',
    ])
    expect(ids(sortRows(rows, [desc(inst)], cols, ctx))).toEqual([
      'voo',
      'ptt',
      'unknown',
      'aapl',
      'none',
    ])
  })
  it('NOTE-17: INSTRUMENT symbols equal under the collator fall back to code-unit order', () => {
    const instruments = new Map([
      ['i-1', { symbol: 'abc', name: 'x' }],
      ['i-2', { symbol: 'ABC', name: 'y' }],
    ])
    const rows = [
      row('lower', { [inst.id]: 'i-1' }, { position: 'a0' }),
      row('upper', { [inst.id]: 'i-2' }, { position: 'a1' }),
    ]
    expect(ids(sortRows(rows, [asc(inst)], cols, { ...ctx, instruments }))).toEqual([
      'upper',
      'lower',
    ])
  })
  it('NOTE-17: LIVE (after withLive) sorts like NUMBER, missing prices last', () => {
    const live = new Map<string, LiveValues>([
      [INST_PTT, { price: '34.25' }],
      [INST_VOO, { price: '512.3' }],
      [INST_AAPL, { price: null }],
    ])
    const rows = withLive(
      [
        row('voo', { [inst.id]: INST_VOO }),
        row('aapl', { [inst.id]: INST_AAPL }),
        row('ptt', { [inst.id]: INST_PTT }),
        row('none'),
      ],
      cols,
      live,
    )
    expect(ids(sortRows(rows, [asc(price)], cols, ctx))).toEqual(['ptt', 'voo', 'aapl', 'none'])
    expect(ids(sortRows(rows, [desc(price)], cols, ctx))).toEqual(['voo', 'ptt', 'aapl', 'none'])
  })
  it('NOTE-17: several sorts, then position, then id', () => {
    const rows = [
      row('a', { [sel.id]: OPT_DOING.id, [num.id]: '1' }, { position: 'a2' }),
      row('b', { [sel.id]: OPT_DOING.id, [num.id]: '5' }, { position: 'a1' }),
      row('c', { [sel.id]: OPT_TODO.id }, { position: 'a3' }),
      row('d', { [sel.id]: OPT_DOING.id, [num.id]: '5' }, { position: 'a0' }),
    ]
    expect(ids(sortRows(rows, [asc(sel), desc(num)], cols, ctx))).toEqual(['c', 'd', 'b', 'a'])
  })
  it('NOTE-17: sorts on missing columns are suspended', () => {
    const rows = [row('b', {}, { position: 'a1' }), row('a', {}, { position: 'a2' })]
    expect(ids(sortRows(rows, [{ columnId: 'gone', dir: 'DESC' }], cols, ctx))).toEqual(['b', 'a'])
  })
  it('NOTE-17: compareRows agrees with sortRows and uses a given collator', () => {
    const a = row('a', { [text.id]: 'x' })
    const b = row('b', { [text.id]: 'y' })
    expect(compareRows(a, b, [asc(text)], cols, ctx)).toBeLessThan(0)
    expect(
      compareRows(a, b, [desc(text)], cols, { ...ctx, collator: makeCollator() }),
    ).toBeGreaterThan(0)
    expect(compareRows(a, a, [asc(text)], cols, ctx)).toBe(0)
  })

  it('NOTE-17: total order — deterministic, antisymmetric, strictly increasing, empties last', () => {
    const rows: DbRowModel[] = [
      row(
        'r1',
        { [num.id]: '2.5', [sel.id]: OPT_DONE.id, [check.id]: true, [inst.id]: INST_VOO },
        { title: 'a 10', position: 'a1' },
      ),
      row(
        'r2',
        { [num.id]: '-1', [date.id]: '2026-06-01', [sel.id]: 'o-gone' },
        { title: 'ก', position: 'a0' },
      ),
      row(
        'r3',
        { [date.id]: '2026-01-01', [sel.id]: OPT_TODO.id, [inst.id]: INST_PTT },
        { title: '', position: 'a2' },
      ),
      row('r4', { [num.id]: '10', [check.id]: true }, { title: 'a 2', position: 'a1' }),
      row(
        'r5',
        { [num.id]: '0', [date.id]: '2026-01-01', [inst.id]: INST_PTT },
        { title: 'ข', position: 'a0' },
      ),
      row('r6', {}, { title: 'a 2', position: 'a2' }),
    ]
    const sortSets: ViewSort[][] = [
      [],
      [asc(num)],
      [desc(num)],
      [asc(title), desc(date)],
      [desc(sel), asc(check), asc(num)],
      [asc(inst), desc(title)],
      [desc(check), asc(date), desc(inst)],
    ]
    for (const sorts of sortSets) {
      const out = sortRows(rows, sorts, cols, ctx)
      expect(ids(sortRows([...rows].reverse(), sorts, cols, ctx))).toEqual(ids(out))
      for (let i = 1; i < out.length; i++)
        expect(compareRows(out[i - 1]!, out[i]!, sorts, cols, ctx)).toBeLessThan(0)
      for (const a of rows)
        for (const b of rows)
          expect(
            Math.sign(compareRows(a, b, sorts, cols, ctx)) +
              Math.sign(compareRows(b, a, sorts, cols, ctx)),
          ).toBe(0)
      if (sorts[0]?.columnId === num.id) {
        const empty = out.map((r) => r.cells[num.id] === undefined)
        const firstEmpty = empty.indexOf(true)
        expect(firstEmpty === -1 || empty.slice(firstEmpty).every(Boolean)).toBe(true)
      }
    }
  })
})
