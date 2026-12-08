// NOTE-17 database-in-page: cell values — server validation, tolerant reads, display text, INSTRUMENT cells and
// LIVE cells materialised by withLive (src/domain/note-db/cells.ts).
import { describe, expect, it } from 'vitest'
import {
  DB_LIMITS,
  cellText,
  duplicateOptionIndexes,
  isEmptyCell,
  liveConfigOf,
  normalizeCellInput,
  numberConfigOf,
  optionKey,
  optionsOf,
  readCell,
  rowValue,
  withLive,
  type DbRowModel,
  type LiveValues,
} from '../note-db'
import {
  INSTRUMENTS,
  INST_AAPL,
  INST_PTT,
  INST_VOO,
  OPT_DOING,
  OPT_DONE,
  OPT_TODO,
  col,
  liveCol,
  row,
} from './note-db.fixtures'

const ok = (value: unknown) => ({ ok: true, value })
const bad = (reason: string) => ({ ok: false, reason })

describe('normalizeCellInput', () => {
  const text = col('TEXT')
  const url = col('URL')
  const num = col('NUMBER')
  const sel = col('SELECT')
  const multi = col('MULTI_SELECT')
  const date = col('DATE')
  const check = col('CHECKBOX')
  const inst = col('INSTRUMENT')
  const title = col('TITLE')
  const live = liveCol(inst)

  it.each([null, undefined, '', '   ', [], false])(
    'NOTE-17: empty %j → null for every stored type',
    (v) => {
      for (const c of [text, url, num, sel, multi, date, check, inst]) {
        expect(normalizeCellInput(c, v)).toEqual(ok(null))
      }
    },
  )
  it('NOTE-17: TITLE never lives in cells', () => {
    expect(normalizeCellInput(title, 'x')).toEqual(bad('TITLE'))
  })
  it('NOTE-17: LIVE is read-only, whatever the input', () => {
    expect(normalizeCellInput(live, '12.5')).toEqual(bad('READONLY'))
    expect(normalizeCellInput(live, null)).toEqual(bad('READONLY'))
  })
  it('NOTE-17: TEXT is trimmed and ≤ 2,000', () => {
    expect(normalizeCellInput(text, '  hi  ')).toEqual(ok('hi'))
    expect(normalizeCellInput(text, 'a'.repeat(DB_LIMITS.text))).toEqual(
      ok('a'.repeat(DB_LIMITS.text)),
    )
    expect(normalizeCellInput(text, 'a'.repeat(DB_LIMITS.text + 1))).toEqual(bad('TOO_LONG'))
    expect(normalizeCellInput(text, 12)).toEqual(bad('TYPE'))
    expect(normalizeCellInput(text, true)).toEqual(bad('TYPE'))
  })
  it('NOTE-17: URL must be http/https/mailto (javascript: rejected)', () => {
    expect(normalizeCellInput(url, ' https://x.co ')).toEqual(ok('https://x.co'))
    expect(normalizeCellInput(url, 'javascript:alert(1)')).toEqual(bad('URL'))
    expect(normalizeCellInput(url, 'https://x.co/' + 'a'.repeat(DB_LIMITS.text))).toEqual(
      bad('TOO_LONG'),
    )
  })
  it('NOTE-17: NUMBER must already be canonical', () => {
    expect(normalizeCellInput(num, '1234567.891234')).toEqual(ok('1234567.891234'))
    expect(normalizeCellInput(num, '1,500')).toEqual(bad('NOT_CANONICAL'))
    expect(normalizeCellInput(num, '-0')).toEqual(bad('NOT_CANONICAL'))
    expect(normalizeCellInput(num, 1500)).toEqual(bad('TYPE'))
  })
  it('NOTE-17: SELECT id must be a current option', () => {
    expect(normalizeCellInput(sel, OPT_DOING.id)).toEqual(ok(OPT_DOING.id))
    expect(normalizeCellInput(sel, 'o-gone')).toEqual(bad('UNKNOWN_OPTION'))
    expect(normalizeCellInput(sel, [OPT_DOING.id])).toEqual(bad('TYPE'))
  })
  it('NOTE-17: MULTI_SELECT — unique current ids, 1–20, order kept', () => {
    expect(normalizeCellInput(multi, [OPT_DONE.id, OPT_TODO.id])).toEqual(
      ok([OPT_DONE.id, OPT_TODO.id]),
    )
    expect(normalizeCellInput(multi, [OPT_DONE.id, OPT_DONE.id])).toEqual(bad('DUPLICATE'))
    expect(normalizeCellInput(multi, ['o-gone'])).toEqual(bad('UNKNOWN_OPTION'))
    expect(normalizeCellInput(multi, OPT_DONE.id)).toEqual(bad('TYPE'))
    expect(normalizeCellInput(multi, [1])).toEqual(bad('TYPE'))
    expect(normalizeCellInput(multi, [''])).toEqual(bad('TYPE'))
    const many = Array.from({ length: 21 }, (_, i) => ({
      id: `o${i}`,
      name: `n${i}`,
      color: 'grey' as const,
    }))
    const big = col('MULTI_SELECT', { config: { options: many } })
    expect(
      normalizeCellInput(
        big,
        many.map((o) => o.id),
      ),
    ).toEqual(bad('TOO_MANY'))
    expect(
      normalizeCellInput(
        big,
        many.slice(0, 20).map((o) => o.id),
      ).ok,
    ).toBe(true)
  })
  it('NOTE-17: DATE must be a real ISO date', () => {
    expect(normalizeCellInput(date, '2026-11-05')).toEqual(ok('2026-11-05'))
    expect(normalizeCellInput(date, '2026-02-30')).toEqual(bad('DATE'))
    expect(normalizeCellInput(date, '5/11/2569')).toEqual(bad('DATE'))
  })
  it('NOTE-17: CHECKBOX accepts only true', () => {
    expect(normalizeCellInput(check, true)).toEqual(ok(true))
    expect(normalizeCellInput(check, 'true')).toEqual(bad('TYPE'))
  })
  it('NOTE-17: INSTRUMENT takes an id string ≤ 64 (existence is the service’s job)', () => {
    expect(normalizeCellInput(inst, ` ${INST_PTT} `)).toEqual(ok(INST_PTT))
    expect(normalizeCellInput(inst, 'i-unknown')).toEqual(ok('i-unknown'))
    expect(normalizeCellInput(inst, 'x'.repeat(DB_LIMITS.idMax))).toEqual(
      ok('x'.repeat(DB_LIMITS.idMax)),
    )
    expect(normalizeCellInput(inst, 'x'.repeat(DB_LIMITS.idMax + 1))).toEqual(bad('TOO_LONG'))
    expect(normalizeCellInput(inst, [INST_PTT])).toEqual(bad('TYPE'))
  })
})

describe('readCell (tolerant)', () => {
  const sel = col('SELECT')
  const multi = col('MULTI_SELECT')
  it.each([
    ['TEXT', 'hi', 'hi'],
    ['TEXT', '  ', null],
    ['TEXT', 5, null],
    ['URL', 'https://x.co', 'https://x.co'],
    ['URL', '', null],
    ['NUMBER', '12.5', '12.5'],
    ['NUMBER', '12.50', null],
    ['NUMBER', 12, null],
    ['LIVE', '12.5', '12.5'],
    ['LIVE', '12.50', null],
    ['DATE', '2026-11-05', '2026-11-05'],
    ['DATE', '2026-13-01', null],
    ['DATE', 3, null],
    ['CHECKBOX', true, true],
    ['CHECKBOX', 'true', null],
    ['INSTRUMENT', INST_PTT, INST_PTT],
    ['INSTRUMENT', ' ', null],
    ['INSTRUMENT', 7, null],
    ['TITLE', 'x', null],
  ] as const)('NOTE-17: %s %j → %j', (type, stored, out) => {
    expect(readCell(col(type), stored)).toEqual(out)
  })
  it('NOTE-17: undefined / null → null', () => {
    expect(readCell(col('TEXT'), undefined)).toBeNull()
    expect(readCell(col('TEXT'), null)).toBeNull()
  })
  it('NOTE-17: SELECT — unknown (deleted) option ids read as empty', () => {
    expect(readCell(sel, OPT_DONE.id)).toBe(OPT_DONE.id)
    expect(readCell(sel, 'o-gone')).toBeNull()
    expect(readCell(sel, [OPT_DONE.id])).toBeNull()
  })
  it('NOTE-17: MULTI_SELECT — unknown ids filtered, duplicates dropped, empty → null', () => {
    expect(readCell(multi, ['o-gone', OPT_DONE.id, OPT_DONE.id, OPT_TODO.id, '', 3])).toEqual([
      OPT_DONE.id,
      OPT_TODO.id,
    ])
    expect(readCell(multi, ['o-gone'])).toBeNull()
    expect(readCell(multi, OPT_DONE.id)).toBeNull()
  })
  it('NOTE-17: a malformed config reads as no options', () => {
    const broken = col('SELECT', { config: {} })
    expect(readCell(broken, OPT_DONE.id)).toBeNull()
  })
  it('NOTE-17: rowValue — TITLE comes from row.title, others from cells', () => {
    const t = col('TITLE')
    const x = col('TEXT')
    expect(rowValue(row('r', { [x.id]: 'v' }, { title: 'Hello' }), t)).toBe('Hello')
    expect(rowValue(row('r', {}, { title: '   ' }), t)).toBeNull()
    expect(rowValue(row('r', { [x.id]: 'v' }), x)).toBe('v')
  })
  it('NOTE-17: normalize then read is the identity on accepted values', () => {
    const c = col('MULTI_SELECT')
    const subsets = [
      [],
      [OPT_TODO.id],
      [OPT_DONE.id, OPT_TODO.id],
      [OPT_DOING.id, OPT_DONE.id, OPT_TODO.id],
    ]
    for (const ids of subsets) {
      const r = normalizeCellInput(c, ids)
      expect(r.ok).toBe(true)
      if (r.ok) expect(readCell(c, r.value)).toEqual(r.value)
    }
  })
})

describe('isEmptyCell', () => {
  it.each([
    [null, true],
    [undefined, true],
    ['', true],
    [[], true],
    [false, true],
    ['x', false],
    [['a'], false],
    [true, false],
  ])('NOTE-17: %j → %s', (v, e) => expect(isEmptyCell(v)).toBe(e))
})

describe('cellText', () => {
  const instruments = { instruments: INSTRUMENTS }
  it.each([
    ['TEXT', 'hi', 'hi'],
    ['URL', 'https://x.co', 'https://x.co'],
    ['NUMBER', '1234.5', '1234.5'],
    ['LIVE', '41.25', '41.25'],
    ['DATE', '2026-11-05', '2026-11-05'],
    ['CHECKBOX', true, '✓'],
    ['CHECKBOX', null, ''],
    ['TEXT', null, ''],
  ] as const)('NOTE-17: %s %j → %j', (type, v, out) =>
    expect(cellText(col(type), v, instruments)).toBe(out),
  )
  it('NOTE-17: options joined with ", "', () => {
    expect(cellText(col('SELECT'), OPT_DOING.id)).toBe('กำลังทำ')
    expect(cellText(col('MULTI_SELECT'), [OPT_DONE.id, OPT_TODO.id])).toBe('เสร็จ, ยังไม่เริ่ม')
  })
  it('NOTE-17: INSTRUMENT shows the symbol; an unknown id (or no map) shows the id', () => {
    const inst = col('INSTRUMENT')
    expect(cellText(inst, INST_VOO, instruments)).toBe('VOO')
    expect(cellText(inst, 'i-gone', instruments)).toBe('i-gone')
    expect(cellText(inst, INST_VOO)).toBe(INST_VOO)
  })
  it('NOTE-17: TITLE text is the title string', () => {
    expect(cellText(col('TITLE'), 'Row')).toBe('Row')
    expect(cellText(col('TITLE'), 3)).toBe('')
  })
})

describe('config accessors', () => {
  it('NOTE-17: numberConfigOf fills defaults (decimals as stored, thousands on)', () => {
    expect(numberConfigOf(col('NUMBER', { config: { decimals: 2, thousands: false } }))).toEqual({
      decimals: 2,
      thousands: false,
    })
    expect(numberConfigOf(col('NUMBER', { config: {} }))).toEqual({
      decimals: null,
      thousands: true,
    })
  })
  it('NOTE-17: optionsOf reads options or none', () => {
    expect(optionsOf(col('SELECT')).map((o) => o.id)).toEqual([
      OPT_TODO.id,
      OPT_DOING.id,
      OPT_DONE.id,
    ])
    expect(optionsOf(col('TEXT'))).toEqual([])
  })
  it('NOTE-17: liveConfigOf reads a LIVE config, null when malformed or not LIVE', () => {
    const inst = col('INSTRUMENT')
    expect(liveConfigOf(liveCol(inst, 'valueThb'))).toEqual({
      sourceColumnId: inst.id,
      field: 'valueThb',
    })
    expect(
      liveConfigOf(col('LIVE', { config: { sourceColumnId: inst.id, field: 'bogus' } as never })),
    ).toBeNull()
    expect(liveConfigOf(col('LIVE', { config: { field: 'price' } as never }))).toBeNull()
    expect(liveConfigOf(col('LIVE', { config: {} }))).toBeNull()
    expect(liveConfigOf(col('NUMBER'))).toBeNull()
  })
})

describe('option names (unique per column, trimmed, case-insensitive)', () => {
  it('NOTE-17: optionKey trims and folds case (Thai unchanged)', () => {
    expect(optionKey('  Qwer ')).toBe('qwer')
    expect(optionKey('หกดหดก')).toBe('หกดหดก')
  })
  it('NOTE-17: duplicateOptionIndexes flags every later repeat', () => {
    expect(
      duplicateOptionIndexes([
        { name: 'qwer' },
        { name: 'asdf' },
        { name: 'QWER ' },
        { name: 'qwer' },
        { name: 'x' },
      ]),
    ).toEqual([2, 3])
    expect(duplicateOptionIndexes([{ name: 'a' }, { name: 'b' }])).toEqual([])
  })
})

describe('withLive (LIVE cells from the source INSTRUMENT cell)', () => {
  const inst = col('INSTRUMENT')
  const price = liveCol(inst, 'price')
  const value = liveCol(inst, 'valueThb')
  const text = col('TEXT')
  const cols = [inst, price, value, text]
  const live = new Map<string, LiveValues>([
    [INST_PTT, { price: '34.25', valueThb: '68500' }],
    [INST_VOO, { price: '512.3', valueThb: null }],
    [INST_AAPL, { price: '1.50', valueThb: 'NaN' }],
  ])

  it('NOTE-17: materialises each LIVE column as a canonical decimal from its source instrument', () => {
    const rows = [
      row('ptt', { [inst.id]: INST_PTT, [text.id]: 'x' }),
      row('voo', { [inst.id]: INST_VOO }),
    ]
    const out = withLive(rows, cols, live)
    expect(out[0]!.cells).toEqual({
      [inst.id]: INST_PTT,
      [text.id]: 'x',
      [price.id]: '34.25',
      [value.id]: '68500',
    })
    expect(out[1]!.cells).toEqual({ [inst.id]: INST_VOO, [price.id]: '512.3' }) // null value → no key
    expect(readCell(price, out[0]!.cells[price.id])).toBe('34.25')
  })

  it('NOTE-17: non-canonical live values, unknown instruments and empty sources drop the LIVE key', () => {
    const rows = [
      row('aapl', { [inst.id]: INST_AAPL }),
      row('gone', { [inst.id]: 'i-gone', [price.id]: '9' }),
      row('none', { [price.id]: '9', [value.id]: '1' }),
    ]
    const out = withLive(rows, cols, live)
    expect(out.map((r) => r.cells)).toEqual([{ [inst.id]: INST_AAPL }, { [inst.id]: 'i-gone' }, {}])
  })

  it('NOTE-17: does not mutate its input and keeps the caller row type', () => {
    const rows = [{ ...row('ptt', { [inst.id]: INST_PTT }), extra: 1 }]
    const out = withLive(rows, cols, live)
    expect(rows[0]!.cells).toEqual({ [inst.id]: INST_PTT })
    expect(out[0]!.extra).toBe(1)
    expect(out[0]).not.toBe(rows[0])
  })

  it('NOTE-17: without valid LIVE columns the rows come back as they are (a new array)', () => {
    const rows: DbRowModel[] = [row('a', { [inst.id]: INST_PTT })]
    const orphan = liveCol({ id: 'c-missing' })
    const onText = liveCol(text)
    const broken = col('LIVE', { config: {} })
    for (const cs of [
      [inst, text],
      [inst, orphan],
      [inst, text, onText],
      [inst, broken],
    ]) {
      const out = withLive(rows, cs, live)
      expect(out).not.toBe(rows)
      expect(out[0]).toBe(rows[0])
    }
  })
})
