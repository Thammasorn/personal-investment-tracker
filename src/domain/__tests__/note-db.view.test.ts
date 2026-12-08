// NOTE-17 database-in-page: view helpers — default column names, visible columns, suspended references and
// applyView = filter ∘ sort. The calendar month lives in note-db.calendar.test.ts.
import { describe, expect, it } from 'vitest'
import {
  applyView,
  defaultColumnName,
  liveConfig,
  visibleColumns,
  withLive,
  type LiveValues,
} from '../note-db'
import { INST_PTT, INST_VOO, OPT_DOING, OPT_DONE, ctx, col, liveCol, row } from './note-db.fixtures'

const title = col('TITLE', { position: 'a5' })
const date = col('DATE', { position: 'a1' })
const sel = col('SELECT', { position: 'a2' })
const num = col('NUMBER', { position: 'a3' })
const text = col('TEXT', { position: 'a3' })
const check = col('CHECKBOX', { position: 'a4' })
const inst = col('INSTRUMENT', { position: 'a6' })
const price = liveCol(inst, 'price', { position: 'a7' })
const cols = [title, date, sel, num, text, check, inst, price]

describe('defaultColumnName', () => {
  it.each([
    [[], 'ข้อความ'],
    [['ชื่อ', 'สถานะ'], 'ข้อความ'],
    [['ข้อความ'], 'ข้อความ 2'],
    [[' ข้อความ ', 'ข้อความ 2'], 'ข้อความ 3'],
    [['ข้อความ', 'ข้อความ 3'], 'ข้อความ 2'],
  ])('NOTE-17: %j → %j', (existing, out) => expect(defaultColumnName('ข้อความ', existing)).toBe(out))
})

describe('visibleColumns', () => {
  it('NOTE-17: TABLE — TITLE pinned first, then database order (position, id), hidden removed', () => {
    const out = visibleColumns(cols, {
      type: 'TABLE',
      config: { hiddenColumnIds: [check.id, title.id, price.id] },
    })
    const expectedTie = [num, text].sort((a, b) => (a.id < b.id ? -1 : 1)).map((c) => c.id)
    expect(out.map((c) => c.id)).toEqual([title.id, date.id, sel.id, ...expectedTie, inst.id])
  })
  it('NOTE-17: no hidden list = every column; equal positions order by id', () => {
    const a = col('TEXT', { id: 'b-col', position: 'p' })
    const b = col('TEXT', { id: 'a-col', position: 'p' })
    const c = col('TEXT', { id: 'c-col', position: 'p' })
    expect(visibleColumns([a, c, b, a], { type: 'CALENDAR', config: {} }).map((x) => x.id)).toEqual(
      ['a-col', 'b-col', 'b-col', 'c-col'],
    )
  })
  it('NOTE-17: KANBAN / CALENDAR — database order, TITLE where it sits, never hidden', () => {
    const out = visibleColumns(cols, { type: 'KANBAN', config: { hiddenColumnIds: [title.id] } })
    expect(out.map((c) => c.id)).toEqual([
      date.id,
      sel.id,
      ...[num, text].sort((x, y) => (x.id < y.id ? -1 : 1)).map((x) => x.id),
      check.id,
      title.id,
      inst.id,
      price.id,
    ])
    expect(out).toHaveLength(cols.length)
  })
})

describe('liveConfig (suspended references)', () => {
  it('NOTE-17: drops references to missing columns and wrong column types', () => {
    const out = liveConfig(
      {
        hiddenColumnIds: [check.id, 'gone'],
        columnWidths: { [title.id]: 200, gone: 100 },
        sorts: [
          { columnId: 'gone', dir: 'ASC' },
          { columnId: num.id, dir: 'DESC' },
        ],
        filters: [
          { columnId: 'gone', op: 'checked' },
          { columnId: check.id, op: 'checked' },
        ],
        groupByColumnId: 'gone',
        hideEmptyGroups: true,
        dateColumnId: sel.id,
        cardColumnIds: ['gone', sel.id],
      },
      cols,
    )
    expect(out).toEqual({
      hiddenColumnIds: [check.id],
      columnWidths: { [title.id]: 200 },
      sorts: [{ columnId: num.id, dir: 'DESC' }],
      filters: [{ columnId: check.id, op: 'checked' }],
      hideEmptyGroups: true,
      cardColumnIds: [sel.id],
    })
  })
  it('NOTE-17: keeps valid group (SELECT / CHECKBOX) and date columns; empty config stays empty', () => {
    expect(liveConfig({ groupByColumnId: sel.id, dateColumnId: date.id }, cols)).toEqual({
      groupByColumnId: sel.id,
      dateColumnId: date.id,
    })
    expect(liveConfig({ groupByColumnId: check.id }, cols)).toEqual({ groupByColumnId: check.id })
    expect(liveConfig({ groupByColumnId: inst.id, dateColumnId: 'gone' }, cols)).toEqual({})
    expect(liveConfig({}, cols)).toEqual({})
  })
})

describe('applyView = filter ∘ sort', () => {
  it('NOTE-17: number DESC + "status is doing" + "checkbox unticked" → 2 of 5, empties last', () => {
    const rows = [
      row('1', { [sel.id]: OPT_DOING.id, [num.id]: '5' }),
      row('2', { [sel.id]: OPT_DOING.id, [check.id]: true, [num.id]: '9' }),
      row('3', { [sel.id]: OPT_DONE.id, [num.id]: '7' }),
      row('4', { [sel.id]: OPT_DOING.id }),
      row('5'),
    ]
    const out = applyView(
      rows,
      {
        config: {
          sorts: [{ columnId: num.id, dir: 'DESC' }],
          filters: [
            { columnId: sel.id, op: 'isAnyOf', value: [OPT_DOING.id] },
            { columnId: check.id, op: 'unchecked' },
          ],
        },
      },
      cols,
      ctx,
    )
    expect(out.map((r) => r.id)).toEqual(['1', '4'])
  })
  it('NOTE-17: an empty config keeps every row in position order', () => {
    const rows = [row('b', {}, { position: 'a2' }), row('a', {}, { position: 'a1' })]
    expect(applyView(rows, { config: {} }, cols, ctx).map((r) => r.id)).toEqual(['a', 'b'])
  })
  it('NOTE-17: suspended sorts / filters are ignored', () => {
    const rows = [row('b', {}, { position: 'a1' }), row('a', {}, { position: 'a2' })]
    const out = applyView(
      rows,
      {
        config: {
          sorts: [{ columnId: 'gone', dir: 'DESC' }],
          filters: [{ columnId: 'gone', op: 'checked' }],
        },
      },
      cols,
      ctx,
    )
    expect(out.map((r) => r.id)).toEqual(['b', 'a'])
  })
  it('NOTE-17: a LIVE column filters and sorts after withLive', () => {
    const live = new Map<string, LiveValues>([
      [INST_PTT, { price: '34.25' }],
      [INST_VOO, { price: '512.3' }],
    ])
    const rows = withLive(
      [row('voo', { [inst.id]: INST_VOO }), row('none'), row('ptt', { [inst.id]: INST_PTT })],
      cols,
      live,
    )
    const out = applyView(
      rows,
      {
        config: {
          sorts: [{ columnId: price.id, dir: 'DESC' }],
          filters: [{ columnId: price.id, op: 'isNotEmpty' }],
        },
      },
      cols,
      ctx,
    )
    expect(out.map((r) => r.id)).toEqual(['voo', 'ptt'])
  })
})
