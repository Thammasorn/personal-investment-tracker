// NOTE-17 database-in-page: column type conversion (convertCell / convertColumn), incl. INSTRUMENT and LIVE.
import { describe, expect, it } from 'vitest'
import {
  DB_LIMITS,
  DbDomainError,
  OPTION_COLORS,
  convertCell,
  convertColumn,
  type DbColumnType,
  type InstrumentRef,
  type SelectConfig,
} from '../note-db'
import {
  INSTRUMENTS,
  INST_PTT,
  INST_VOO,
  OPT_DOING,
  OPT_DONE,
  OPT_TODO,
  TODAY,
  col,
  liveCol,
  row,
} from './note-db.fixtures'

const cctx = { today: TODAY, instruments: INSTRUMENTS }
let seq = 0
const newId = () => `new-${++seq}`
const xctx = () => {
  seq = 0
  return { ...cctx, newId }
}

function to(type: DbColumnType, config: object = {}) {
  return { type, config } as { type: DbColumnType; config: SelectConfig }
}

describe('convertCell', () => {
  const text = col('TEXT')
  const num = col('NUMBER')
  const sel = col('SELECT')
  const multi = col('MULTI_SELECT')
  const check = col('CHECKBOX')
  const date = col('DATE')
  const url = col('URL')
  const inst = col('INSTRUMENT')
  const opts = sel.config as SelectConfig

  it('NOTE-17: (1) same type keeps the value', () => {
    expect(convertCell(text, to('TEXT'), 'abc', cctx)).toBe('abc')
    expect(convertCell(inst, to('INSTRUMENT'), 'i-unknown', cctx)).toBe('i-unknown')
  })
  it('NOTE-17: (2) SELECT ↔ MULTI_SELECT', () => {
    expect(convertCell(sel, to('MULTI_SELECT', opts), OPT_DOING.id, cctx)).toEqual([OPT_DOING.id])
    expect(convertCell(multi, to('SELECT', opts), [OPT_DONE.id, OPT_TODO.id], cctx)).toBe(
      OPT_DONE.id,
    )
  })
  it('NOTE-17: (3) NUMBER ↔ CHECKBOX', () => {
    expect(convertCell(num, to('CHECKBOX'), '0.5', cctx)).toBe(true)
    expect(convertCell(num, to('CHECKBOX'), '-3', cctx)).toBe(true)
    expect(convertCell(num, to('CHECKBOX'), '0', cctx)).toBeNull()
    expect(convertCell(check, to('NUMBER'), true, cctx)).toBe('1')
    expect(convertCell(check, to('NUMBER'), undefined, cctx)).toBeNull()
  })
  it('NOTE-17: empty stays empty', () => {
    expect(convertCell(text, to('NUMBER'), undefined, cctx)).toBeNull()
  })
  it.each([
    ['12', '12'],
    ['abc', null],
    ['1,500', '1500'],
    ['๑๒', '12'],
    ['', null],
  ])('NOTE-17: (4) TEXT %j → NUMBER %j', (v, out) => {
    expect(convertCell(text, to('NUMBER'), v, cctx)).toBe(out)
  })
  it.each([
    ['5/11/2569', '2026-11-05'],
    ['2026-11-05', '2026-11-05'],
    ['31/2', null],
    ['soon', null],
  ])('NOTE-17: (4) TEXT %j → DATE %j', (v, out) =>
    expect(convertCell(text, to('DATE'), v, cctx)).toBe(out),
  )
  it.each([
    ['true', true],
    ['TRUE', true],
    ['1', true],
    ['Yes', true],
    ['y', true],
    ['ใช่', true],
    ['✓', true],
    ['X', true],
    [' x ', true],
    ['no', null],
    ['0', null],
    ['ok', null],
  ])('NOTE-17: (4) TEXT %j → CHECKBOX %j', (v, out) =>
    expect(convertCell(text, to('CHECKBOX'), v, cctx)).toBe(out),
  )
  it('NOTE-17: (4) TEXT → URL keeps valid links only', () => {
    expect(convertCell(text, to('URL'), 'https://x.co', cctx)).toBe('https://x.co')
    expect(convertCell(text, to('URL'), 'javascript:alert(1)', cctx)).toBeNull()
  })
  it('NOTE-17: (4) values → TEXT through the display text, cut at 2,000', () => {
    expect(convertCell(multi, to('TEXT'), [OPT_DONE.id, OPT_TODO.id], cctx)).toBe('เสร็จ, ยังไม่เริ่ม')
    expect(convertCell(check, to('TEXT'), true, cctx)).toBe('✓')
    expect(convertCell(date, to('TEXT'), '2026-11-05', cctx)).toBe('2026-11-05')
    expect(convertCell(url, to('TEXT'), 'https://x.co', cctx)).toBe('https://x.co')
    expect(convertCell(num, to('TEXT'), '1234.5', cctx)).toBe('1234.5')
    const longOpts = Array.from({ length: 20 }, (_, i) => ({
      id: `L${i}`,
      name: 'n'.repeat(100),
      color: 'grey' as const,
    }))
    const longMulti = col('MULTI_SELECT', { config: { options: longOpts } })
    expect(
      convertCell(
        longMulti,
        to('TEXT'),
        longOpts.map((o) => o.id),
        cctx,
      ),
    ).toHaveLength(DB_LIMITS.text)
  })
  it('NOTE-17: (4) TEXT → SELECT / MULTI_SELECT maps names to the target options', () => {
    expect(convertCell(text, to('SELECT', opts), 'กำลังทำ', cctx)).toBe(OPT_DOING.id)
    expect(convertCell(text, to('SELECT', opts), 'other', cctx)).toBeNull()
    expect(convertCell(text, to('MULTI_SELECT', opts), 'เสร็จ, x, เสร็จ, ยังไม่เริ่ม', cctx)).toEqual([
      OPT_DONE.id,
      OPT_TODO.id,
    ])
    expect(convertCell(text, to('MULTI_SELECT', opts), 'x, y', cctx)).toBeNull()
  })
  it('NOTE-17: (4) INSTRUMENT → TEXT gives the symbol (the id when unknown)', () => {
    expect(convertCell(inst, to('TEXT'), INST_PTT, cctx)).toBe('PTT')
    expect(convertCell(inst, to('TEXT'), 'i-gone', cctx)).toBe('i-gone')
    expect(convertCell(inst, to('TEXT'), INST_PTT, { today: TODAY })).toBe(INST_PTT)
  })
  it('NOTE-17: (4) TEXT → INSTRUMENT matches a unique symbol, trimmed and case-insensitive', () => {
    expect(convertCell(text, to('INSTRUMENT'), 'PTT', cctx)).toBe(INST_PTT)
    expect(convertCell(text, to('INSTRUMENT'), ' voo ', cctx)).toBe(INST_VOO)
    expect(convertCell(text, to('INSTRUMENT'), 'ปตท.', cctx)).toBeNull() // names do not match, only symbols
    expect(convertCell(text, to('INSTRUMENT'), 'SCB', cctx)).toBeNull()
    expect(convertCell(text, to('INSTRUMENT'), 'PTT', { today: TODAY })).toBeNull() // no instruments map
    const twins = new Map<string, InstrumentRef>([
      ['i-a', { symbol: 'ABC', name: 'A (SET)' }],
      ['i-b', { symbol: 'abc', name: 'B (US)' }],
    ])
    expect(
      convertCell(text, to('INSTRUMENT'), 'ABC', { today: TODAY, instruments: twins }),
    ).toBeNull() // ambiguous
  })
  it('NOTE-17: (4) INSTRUMENT → SELECT through the symbol text', () => {
    const symOpts = { options: [{ id: 'o-ptt', name: 'PTT', color: 'mint' }] }
    expect(convertCell(inst, to('SELECT', symOpts), INST_PTT, cctx)).toBe('o-ptt')
    expect(convertCell(inst, to('NUMBER'), INST_PTT, cctx)).toBeNull()
  })
  it('NOTE-17: (5) TITLE in either direction throws DbDomainError(TITLE)', () => {
    expect(() => convertCell(col('TITLE'), to('TEXT'), 'x', cctx)).toThrow(
      new DbDomainError('TITLE'),
    )
    expect(() => convertCell(text, to('TITLE'), 'x', cctx)).toThrow(DbDomainError)
  })
  it('NOTE-17: (5) LIVE in either direction throws DbDomainError(LIVE)', () => {
    const live = liveCol(inst)
    expect(() => convertCell(live, to('NUMBER'), '1', cctx)).toThrow(new DbDomainError('LIVE'))
    expect(() => convertCell(num, to('LIVE'), '1', cctx)).toThrow(new DbDomainError('LIVE'))
  })
})

describe('convertColumn', () => {
  it('NOTE-17: TEXT "12", "abc", "1,500" → NUMBER 12, empty, 1500', () => {
    const c = col('TEXT')
    const rows = [
      row('r1', { [c.id]: '12' }),
      row('r2', { [c.id]: 'abc' }),
      row('r3', { [c.id]: '1,500' }),
      row('r4'),
    ]
    const out = convertColumn(c, 'NUMBER', rows, xctx())
    expect(out.config).toEqual({ decimals: null, thousands: true })
    expect([...out.values]).toEqual([
      ['r1', '12'],
      ['r2', null],
      ['r3', '1500'],
      ['r4', null],
    ])
  })
  it('NOTE-17: TEXT → SELECT creates options from unique texts in order, pastel palette cycling', () => {
    const c = col('TEXT')
    const texts = ['b', 'a', 'b', ' a ', ...Array.from({ length: 10 }, (_, i) => `t${i}`)]
    const rows = texts.map((t, i) => row(`r${i}`, { [c.id]: t }))
    const out = convertColumn(c, 'SELECT', rows, xctx())
    const options = (out.config as SelectConfig).options
    expect(options.map((o) => o.name)).toEqual([
      'b',
      'a',
      ...Array.from({ length: 10 }, (_, i) => `t${i}`),
    ])
    expect(options.map((o) => o.color)).toEqual([
      ...OPTION_COLORS,
      OPTION_COLORS[0],
      OPTION_COLORS[1],
      OPTION_COLORS[2],
    ])
    expect(options[0]!.id).toBe('new-1')
    expect(out.values.get('r0')).toBe(options[0]!.id)
    expect(out.values.get('r3')).toBe(options[1]!.id)
  })
  it('NOTE-17: TEXT → MULTI_SELECT splits on "," and keeps ≤ 20 values per cell', () => {
    const c = col('TEXT')
    const many = Array.from({ length: 22 }, (_, i) => `v${i}`).join(', ')
    const out = convertColumn(
      c,
      'MULTI_SELECT',
      [row('r1', { [c.id]: 'x, y, x' }), row('r2', { [c.id]: many })],
      xctx(),
    )
    const options = (out.config as SelectConfig).options
    expect(options.map((o) => o.name).slice(0, 2)).toEqual(['x', 'y'])
    expect(out.values.get('r1')).toEqual([options[0]!.id, options[1]!.id])
    expect(out.values.get('r2')).toHaveLength(DB_LIMITS.multi)
  })
  it('NOTE-17: more than 100 unique texts → the extra cells become empty', () => {
    const c = col('TEXT')
    const rows = Array.from({ length: 105 }, (_, i) => row(`r${i}`, { [c.id]: `n${i}` }))
    const out = convertColumn(c, 'SELECT', rows, xctx())
    expect((out.config as SelectConfig).options).toHaveLength(DB_LIMITS.optionsPerColumn)
    expect(out.values.get('r99')).not.toBeNull()
    expect(out.values.get('r100')).toBeNull()
  })
  it('NOTE-17: option names are cut to the name limit', () => {
    const c = col('TEXT')
    const long = 'x'.repeat(DB_LIMITS.name + 20)
    const out = convertColumn(c, 'SELECT', [row('r1', { [c.id]: long })], xctx())
    expect((out.config as SelectConfig).options[0]!.name).toHaveLength(DB_LIMITS.name)
    expect(out.values.get('r1')).toBe('new-1')
  })
  it('NOTE-17: SELECT ↔ MULTI_SELECT keeps the options (same ids)', () => {
    const c = col('SELECT')
    const out = convertColumn(c, 'MULTI_SELECT', [row('r1', { [c.id]: OPT_DONE.id })], xctx())
    expect(out.config).toEqual(c.config)
    expect(out.values.get('r1')).toEqual([OPT_DONE.id])
  })
  it('NOTE-17: INSTRUMENT → SELECT creates one option per symbol', () => {
    const c = col('INSTRUMENT')
    const rows = [
      row('r1', { [c.id]: INST_PTT }),
      row('r2', { [c.id]: INST_VOO }),
      row('r3', { [c.id]: INST_PTT }),
      row('r4'),
    ]
    const out = convertColumn(c, 'SELECT', rows, xctx())
    const options = (out.config as SelectConfig).options
    expect(options.map((o) => o.name)).toEqual(['PTT', 'VOO'])
    expect([...out.values.values()]).toEqual(['new-1', 'new-2', 'new-1', null])
  })
  it('NOTE-17: TEXT → INSTRUMENT gets the empty config and matches symbols', () => {
    const c = col('TEXT')
    const out = convertColumn(
      c,
      'INSTRUMENT',
      [row('r1', { [c.id]: 'voo' }), row('r2', { [c.id]: 'nope' })],
      xctx(),
    )
    expect(out.config).toEqual({})
    expect([...out.values]).toEqual([
      ['r1', INST_VOO],
      ['r2', null],
    ])
  })
  it('NOTE-17: TITLE or LIVE in either direction throws DbDomainError', () => {
    const inst = col('INSTRUMENT')
    expect(() => convertColumn(col('TITLE'), 'TEXT', [], xctx())).toThrow(
      new DbDomainError('TITLE'),
    )
    expect(() => convertColumn(col('TEXT'), 'TITLE', [], xctx())).toThrow(DbDomainError)
    expect(() => convertColumn(liveCol(inst), 'NUMBER', [], xctx())).toThrow(
      new DbDomainError('LIVE'),
    )
    expect(() => convertColumn(col('NUMBER'), 'LIVE', [], xctx())).toThrow(
      new DbDomainError('LIVE'),
    )
  })
  it('NOTE-17: converting to the same type keeps the config object and the read form', () => {
    const c = col('MULTI_SELECT')
    const cells = [
      [],
      [OPT_TODO.id],
      [OPT_DONE.id, OPT_TODO.id],
      [OPT_DOING.id, OPT_DONE.id, OPT_TODO.id],
    ]
    const rows = cells.map((v, i) => row(`r${i}`, { [c.id]: v }))
    const out = convertColumn(c, 'MULTI_SELECT', rows, xctx())
    expect(out.config).toBe(c.config)
    rows.forEach((r, i) => expect(out.values.get(r.id)).toEqual(cells[i]!.length ? cells[i] : null))
  })
  it('NOTE-17: TEXT → NUMBER → TEXT keeps canonical numbers', () => {
    const t = col('TEXT')
    const n = col('NUMBER')
    for (const v of ['0', '-1', '0.000001', '1234567.891234', '-999999999999999.999999']) {
      const asNumber = convertCell(
        t,
        { type: 'NUMBER', config: { decimals: null, thousands: true } },
        v,
        cctx,
      )
      expect(asNumber).toBe(v)
      expect(convertCell(n, { type: 'TEXT', config: {} }, asNumber, cctx)).toBe(v)
    }
  })
})
