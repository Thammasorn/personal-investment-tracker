// NOTE-17 database-in-page: view filters (AND), operators per column type and new-row inheritance.
import { describe, expect, it } from 'vitest'
import {
  DB_COLUMN_TYPES,
  filterNeedsValue,
  filterOpsFor,
  isFilterComplete,
  makeRowFilter,
  matchesFilters,
  valuesFromFilters,
  withLive,
  type FilterOp,
  type LiveValues,
  type ViewFilter,
} from '../note-db'
import {
  INST_AAPL,
  INST_PTT,
  INST_VOO,
  OPT_DOING,
  OPT_DONE,
  OPT_TODO,
  TODAY,
  ctx,
  col,
  liveCol,
  row,
} from './note-db.fixtures'

const title = col('TITLE')
const text = col('TEXT')
const url = col('URL')
const num = col('NUMBER')
const sel = col('SELECT')
const multi = col('MULTI_SELECT')
const date = col('DATE')
const check = col('CHECKBOX')
const inst = col('INSTRUMENT')
const price = liveCol(inst, 'price')
const cols = [title, text, url, num, sel, multi, date, check, inst, price]

const f = (c: { id: string }, op: FilterOp, value?: ViewFilter['value']): ViewFilter =>
  value === undefined ? { columnId: c.id, op } : { columnId: c.id, op, value }
const m = (cells: Record<string, unknown>, filters: ViewFilter[], rowTitle = 'r') =>
  matchesFilters(row('r', cells, { title: rowTitle }), filters, cols, ctx)

describe('filterOpsFor / filterNeedsValue', () => {
  it.each([
    ['TITLE', ['contains', 'notContains', 'equals', 'isEmpty', 'isNotEmpty']],
    ['TEXT', ['contains', 'notContains', 'equals', 'isEmpty', 'isNotEmpty']],
    ['URL', ['contains', 'notContains', 'equals', 'isEmpty', 'isNotEmpty']],
    ['NUMBER', ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty']],
    ['LIVE', ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty']],
    ['SELECT', ['isAnyOf', 'isNoneOf', 'isEmpty', 'isNotEmpty']],
    ['INSTRUMENT', ['isAnyOf', 'isNoneOf', 'isEmpty', 'isNotEmpty']],
    ['MULTI_SELECT', ['hasAnyOf', 'hasAllOf', 'hasNoneOf', 'isEmpty', 'isNotEmpty']],
    [
      'DATE',
      ['is', 'before', 'after', 'onOrAfter', 'onOrBefore', 'within', 'isEmpty', 'isNotEmpty'],
    ],
    ['CHECKBOX', ['checked', 'unchecked']],
  ] as const)('NOTE-17: %s → %j', (type, ops) => expect(filterOpsFor(type)).toEqual(ops))
  it('NOTE-17: every column type has operators', () => {
    for (const t of DB_COLUMN_TYPES) expect(filterOpsFor(t).length).toBeGreaterThan(0)
  })
  it.each([
    ['isEmpty', false],
    ['isNotEmpty', false],
    ['checked', false],
    ['unchecked', false],
    ['contains', true],
    ['eq', true],
    ['isAnyOf', true],
    ['within', true],
  ] as const)('NOTE-17: filterNeedsValue(%s) = %s', (op, out) =>
    expect(filterNeedsValue(op)).toBe(out),
  )
})

describe('isFilterComplete', () => {
  it.each([
    [f(text, 'contains', 'a'), text, true],
    [f(text, 'contains', '  '), text, false],
    [f(text, 'contains'), text, false],
    [f(text, 'contains', ['a']), text, false],
    [f(text, 'isEmpty'), text, true],
    [f(text, 'eq', '1'), text, false],
    [f(num, 'gt', '1,000'), num, true],
    [f(num, 'gt', 'abc'), num, false],
    [f(num, 'gt', ''), num, false],
    [f(num, 'gt', ['1']), num, false],
    [f(price, 'lt', '50'), price, true],
    [f(price, 'lt', 'x'), price, false],
    [f(sel, 'isAnyOf', [OPT_DONE.id]), sel, true],
    [f(sel, 'isAnyOf', []), sel, false],
    [f(sel, 'isAnyOf', ['o-gone']), sel, false],
    [f(sel, 'isAnyOf', 'x'), sel, false],
    [f(multi, 'hasAllOf', [OPT_DONE.id, 'o-gone']), multi, true],
    [f(inst, 'isAnyOf', [INST_PTT]), inst, true],
    [f(inst, 'isAnyOf', ['i-not-in-ctx']), inst, true],
    [f(inst, 'isAnyOf', []), inst, false],
    [f(inst, 'isAnyOf', INST_PTT), inst, false],
    [f(inst, 'hasAnyOf', [INST_PTT]), inst, false],
    [f(date, 'is', { kind: 'today' }), date, true],
    [f(date, 'is', { kind: 'date', date: '2026-11-05' }), date, true],
    [f(date, 'is', { kind: 'date', date: '2026-02-30' }), date, false],
    [f(date, 'is', '2026-11-05'), date, false],
    [f(date, 'is', ['x']), date, false],
    [{ columnId: date.id, op: 'is', value: null as never }, date, false],
    [f(check, 'checked'), check, true],
  ] as const)('NOTE-17: %j → %s', (filter, c, out) => expect(isFilterComplete(filter, c)).toBe(out))
})

describe('matchesFilters', () => {
  it('NOTE-17: no filters = every row', () => expect(m({}, [])).toBe(true))
  it('NOTE-17: text ops — case-insensitive, trimmed; negative ops pass empties', () => {
    const v = { [text.id]: '  Hello World ' }
    expect(m(v, [f(text, 'contains', 'WORLD')])).toBe(true)
    expect(m(v, [f(text, 'contains', 'xyz')])).toBe(false)
    expect(m({}, [f(text, 'contains', 'a')])).toBe(false)
    expect(m(v, [f(text, 'notContains', 'world ')])).toBe(false)
    expect(m(v, [f(text, 'notContains', 'xyz')])).toBe(true)
    expect(m({}, [f(text, 'notContains', 'a')])).toBe(true)
    expect(m(v, [f(text, 'equals', ' hello world')])).toBe(true)
    expect(m(v, [f(text, 'equals', 'hello')])).toBe(false)
    expect(m({}, [f(text, 'equals', 'hello')])).toBe(false)
    expect(m({}, [f(text, 'isEmpty')])).toBe(true)
    expect(m(v, [f(text, 'isEmpty')])).toBe(false)
    expect(m(v, [f(text, 'isNotEmpty')])).toBe(true)
  })
  it('NOTE-17: title and url use the text ops', () => {
    expect(m({}, [f(title, 'contains', 'ปันผล')], 'หุ้นปันผลสูง')).toBe(true)
    expect(m({}, [f(title, 'isEmpty')], '  ')).toBe(true)
    expect(m({ [url.id]: 'https://a.co' }, [f(url, 'contains', 'A.CO')])).toBe(true)
  })
  it.each([
    ['eq', '5', true],
    ['eq', '5.0', true],
    ['eq', '6', false],
    ['neq', '6', true],
    ['neq', '5', false],
    ['gt', '4.99', true],
    ['gt', '5', false],
    ['gte', '5', true],
    ['lt', '5', false],
    ['lt', '1,000', true],
    ['lte', '5', true],
    ['lte', '4', false],
  ] as const)('NOTE-17: number %s %j on 5 → %s', (op, value, out) => {
    expect(m({ [num.id]: '5' }, [f(num, op, value)])).toBe(out)
  })
  it('NOTE-17: number — empties fail comparisons, pass ≠ (negative op)', () => {
    for (const op of ['eq', 'gt', 'gte', 'lt', 'lte'] as const)
      expect(m({}, [f(num, op, '0')])).toBe(false)
    expect(m({}, [f(num, 'neq', '0')])).toBe(true)
    expect(m({}, [f(num, 'isEmpty')])).toBe(true)
    expect(m({ [num.id]: '0' }, [f(num, 'isNotEmpty')])).toBe(true)
  })
  it('NOTE-17: select — any of / none of; deleted option values are empty', () => {
    const doing = { [sel.id]: OPT_DOING.id }
    expect(m(doing, [f(sel, 'isAnyOf', [OPT_DOING.id, OPT_DONE.id])])).toBe(true)
    expect(m(doing, [f(sel, 'isAnyOf', [OPT_DONE.id])])).toBe(false)
    expect(m(doing, [f(sel, 'isNoneOf', [OPT_DOING.id])])).toBe(false)
    expect(m({}, [f(sel, 'isNoneOf', [OPT_DOING.id])])).toBe(true)
    expect(m({}, [f(sel, 'isAnyOf', [OPT_DOING.id])])).toBe(false)
    expect(m({ [sel.id]: 'o-gone' }, [f(sel, 'isEmpty')])).toBe(true)
    expect(m(doing, [f(sel, 'isNotEmpty')])).toBe(true)
  })
  it('NOTE-17: multi — has any / all / none', () => {
    const v = { [multi.id]: [OPT_TODO.id, OPT_DONE.id] }
    expect(m(v, [f(multi, 'hasAnyOf', [OPT_DONE.id, OPT_DOING.id])])).toBe(true)
    expect(m(v, [f(multi, 'hasAnyOf', [OPT_DOING.id])])).toBe(false)
    expect(m({}, [f(multi, 'hasAnyOf', [OPT_DOING.id])])).toBe(false)
    expect(m(v, [f(multi, 'hasAllOf', [OPT_DONE.id, OPT_TODO.id])])).toBe(true)
    expect(m(v, [f(multi, 'hasAllOf', [OPT_DONE.id, OPT_DOING.id])])).toBe(false)
    expect(m({}, [f(multi, 'hasAllOf', [OPT_DONE.id])])).toBe(false)
    expect(m(v, [f(multi, 'hasNoneOf', [OPT_DOING.id])])).toBe(true)
    expect(m(v, [f(multi, 'hasNoneOf', [OPT_DONE.id])])).toBe(false)
    expect(m({}, [f(multi, 'hasNoneOf', [OPT_DONE.id])])).toBe(true)
  })
  it('NOTE-17: instrument — any of / none of / empty by instrument id', () => {
    const ptt = { [inst.id]: INST_PTT }
    expect(m(ptt, [f(inst, 'isAnyOf', [INST_PTT, INST_VOO])])).toBe(true)
    expect(m(ptt, [f(inst, 'isAnyOf', [INST_VOO])])).toBe(false)
    expect(m({}, [f(inst, 'isAnyOf', [INST_PTT])])).toBe(false)
    expect(m(ptt, [f(inst, 'isNoneOf', [INST_PTT])])).toBe(false)
    expect(m(ptt, [f(inst, 'isNoneOf', [INST_VOO])])).toBe(true)
    expect(m({}, [f(inst, 'isNoneOf', [INST_PTT])])).toBe(true)
    expect(m({}, [f(inst, 'isEmpty')])).toBe(true)
    expect(m(ptt, [f(inst, 'isNotEmpty')])).toBe(true)
    // an id missing from ctx.instruments still matches by id
    expect(m({ [inst.id]: 'i-sold' }, [f(inst, 'isAnyOf', ['i-sold'])])).toBe(true)
  })
  it('NOTE-17: LIVE (after withLive) filters like NUMBER; a missing price is empty', () => {
    const live = new Map<string, LiveValues>([
      [INST_PTT, { price: '34.25' }],
      [INST_VOO, { price: '512.3' }],
      [INST_AAPL, { price: null }],
    ])
    const rows = withLive(
      [
        row('ptt', { [inst.id]: INST_PTT }),
        row('voo', { [inst.id]: INST_VOO }),
        row('aapl', { [inst.id]: INST_AAPL }),
      ],
      cols,
      live,
    )
    const keep = (fs: ViewFilter[]) => rows.filter(makeRowFilter(fs, cols, ctx)).map((r) => r.id)
    expect(keep([f(price, 'lt', '100')])).toEqual(['ptt'])
    expect(keep([f(price, 'gte', '34.25')])).toEqual(['ptt', 'voo'])
    expect(keep([f(price, 'neq', '34.25')])).toEqual(['voo', 'aapl'])
    expect(keep([f(price, 'isEmpty')])).toEqual(['aapl'])
  })
  it.each([
    ['is', { kind: 'date', date: '2026-11-05' }, true],
    ['is', { kind: 'today' }, false],
    ['before', { kind: 'date', date: '2026-11-06' }, true],
    ['before', { kind: 'date', date: '2026-11-05' }, false],
    ['after', { kind: 'today' }, true],
    ['after', { kind: 'date', date: '2026-11-05' }, false],
    ['onOrAfter', { kind: 'date', date: '2026-11-05' }, true],
    ['onOrBefore', { kind: 'date', date: '2026-11-04' }, false],
    ['onOrBefore', { kind: 'date', date: '2026-11-05' }, true],
  ] as const)('NOTE-17: date %s %j on 2026-11-05 → %s', (op, value, out) => {
    expect(m({ [date.id]: '2026-11-05' }, [f(date, op, value)])).toBe(out)
  })
  it('NOTE-17: date "today" uses ctx.today; empties fail', () => {
    expect(m({ [date.id]: TODAY }, [f(date, 'is', { kind: 'today' })])).toBe(true)
    expect(m({}, [f(date, 'onOrBefore', { kind: 'today' })])).toBe(false)
    expect(m({}, [f(date, 'isEmpty')])).toBe(true)
    expect(m({ [date.id]: TODAY }, [f(date, 'isNotEmpty')])).toBe(true)
  })
  it('NOTE-17: checkbox — checked / unchecked', () => {
    expect(m({ [check.id]: true }, [f(check, 'checked')])).toBe(true)
    expect(m({}, [f(check, 'checked')])).toBe(false)
    expect(m({}, [f(check, 'unchecked')])).toBe(true)
    expect(m({ [check.id]: true }, [f(check, 'unchecked')])).toBe(false)
  })
  it('NOTE-17: AND of every filter; incomplete and missing-column filters are skipped', () => {
    const v = { [sel.id]: OPT_DOING.id }
    expect(m(v, [f(sel, 'isAnyOf', [OPT_DOING.id]), f(check, 'unchecked')])).toBe(true)
    expect(m(v, [f(sel, 'isAnyOf', [OPT_DOING.id]), f(check, 'checked')])).toBe(false)
    expect(
      m(v, [
        f(text, 'contains', ''),
        { columnId: 'gone', op: 'checked' },
        f(sel, 'isEmpty', undefined),
      ]),
    ).toBe(false)
    expect(m(v, [f(text, 'contains', ''), { columnId: 'gone', op: 'checked' }])).toBe(true)
    expect(m(v, [f(sel, 'isAnyOf', ['o-gone'])])).toBe(true)
    expect(m(v, [f(sel, 'gt', '1')])).toBe(true)
  })
  it('NOTE-17: adding a filter never adds rows (AND is monotone)', () => {
    const cellSets = [
      {},
      { [sel.id]: OPT_TODO.id },
      { [sel.id]: OPT_DONE.id, [check.id]: true },
      { [check.id]: true },
    ]
    const pool = [
      f(sel, 'isAnyOf', [OPT_DONE.id]),
      f(sel, 'isNoneOf', [OPT_DONE.id]),
      f(sel, 'isEmpty'),
      f(check, 'checked'),
      f(check, 'unchecked'),
    ]
    for (const cells of cellSets)
      for (const a of pool)
        for (const b of pool)
          for (const extra of pool) if (m(cells, [a, b, extra])) expect(m(cells, [a, b])).toBe(true)
  })
})

describe('valuesFromFilters', () => {
  it('NOTE-17: inherits equals / is / checked values so a new row stays visible', () => {
    const out = valuesFromFilters(
      [
        f(title, 'equals', '  ชื่อ '),
        f(text, 'equals', 'x'),
        f(url, 'equals', 'https://a.co'),
        f(num, 'eq', '1,500'),
        f(sel, 'isAnyOf', [OPT_DOING.id]),
        f(multi, 'hasAnyOf', [OPT_TODO.id]),
        f(multi, 'hasAllOf', [OPT_TODO.id, OPT_DONE.id]),
        f(date, 'is', { kind: 'today' }),
        f(check, 'checked'),
        f(inst, 'isAnyOf', [INST_VOO]),
      ],
      cols,
      ctx,
    )
    expect(out).toEqual({
      title: 'ชื่อ',
      cells: {
        [text.id]: 'x',
        [url.id]: 'https://a.co',
        [num.id]: '1500',
        [sel.id]: OPT_DOING.id,
        [multi.id]: [OPT_TODO.id, OPT_DONE.id],
        [date.id]: TODAY,
        [check.id]: true,
        [inst.id]: INST_VOO,
      },
    })
  })
  it('NOTE-17: ignores non-equality ops, ambiguous selects, bad links, LIVE, incomplete and missing-column filters', () => {
    const out = valuesFromFilters(
      [
        f(text, 'contains', 'x'),
        f(sel, 'isAnyOf', [OPT_DOING.id, OPT_DONE.id]),
        f(inst, 'isAnyOf', [INST_PTT, INST_VOO]),
        f(inst, 'isNoneOf', [INST_PTT]),
        f(url, 'equals', 'javascript:x'),
        f(num, 'gt', '1'),
        f(price, 'eq', '34.25'),
        f(date, 'is', { kind: 'date', date: '2026-11-05' }),
        f(check, 'unchecked'),
        f(title, 'equals', ''),
        { columnId: 'gone', op: 'checked' },
      ],
      cols,
      ctx,
    )
    expect(out).toEqual({ cells: { [date.id]: '2026-11-05' } })
  })
})
