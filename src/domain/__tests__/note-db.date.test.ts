// NOTE-17 database-in-page: DATE cells — typed input (พ.ศ., Thai digits, D/M), per-cell ranges { start, end }
// (shape, text, conversion, order, filters, calendar bars) and the calendar move / resize helpers.
import { describe, expect, it } from 'vitest'
import { addDays, diffDays } from '../dates'
import {
  RANGE_ARROW,
  calendarMonth,
  cellText,
  convertCell,
  dateSpanOf,
  dateValueText,
  isDateRangeValue,
  isISODate,
  matchesFilters,
  maxISO,
  minISO,
  normalizeCellInput,
  parseDateCellInput,
  parseDateInput,
  readCell,
  resizeDateRange,
  shiftDateRange,
  sortRows,
  weekStart,
  type DateRangeValue,
  type ViewFilter,
} from '../note-db'
import { TODAY, col, ctx, row } from './note-db.fixtures'

const date = col('DATE')
const text = col('TEXT')
const cctx = { today: TODAY }

/** Sample ranges across years, leap days and a long span. */
const RANGES: DateRangeValue[] = [
  { start: '2026-11-03', end: '2026-11-03' },
  { start: '2026-11-03', end: '2026-11-07' },
  { start: '2024-02-28', end: '2024-03-01' },
  { start: '1999-12-31', end: '2000-01-01' },
  { start: '2026-01-01', end: '2027-02-04' },
]

describe('date helpers', () => {
  it('NOTE-17: isISODate accepts only existing YYYY-MM-DD dates', () => {
    expect(isISODate('2026-11-05')).toBe(true)
    expect(isISODate('2024-02-29')).toBe(true)
    expect(isISODate('2026-02-29')).toBe(false)
    expect(isISODate('2026-1-5')).toBe(false)
    expect(isISODate('x')).toBe(false)
  })
  it('NOTE-17: minISO / maxISO compare as strings', () => {
    expect(minISO('2026-11-03', '2026-10-30')).toBe('2026-10-30')
    expect(maxISO('2026-11-03', '2026-10-30')).toBe('2026-11-03')
  })
  it.each([
    ['2026-11-02', '2026-11-02'], // Monday
    ['2026-11-01', '2026-10-26'], // Sunday → previous Monday
    ['2026-11-04', '2026-11-02'],
    ['2026-11-07', '2026-11-02'], // Saturday
    ['2027-01-01', '2026-12-28'],
  ])('NOTE-17: weekStart(%s) = %s (Monday on or before)', (d, out) =>
    expect(weekStart(d)).toBe(out),
  )
})

describe('parseDateInput', () => {
  const today = '2026-09-30'
  it.each([
    ['2026-11-05', '2026-11-05'],
    [' 2026-11-05 ', '2026-11-05'],
    ['5/11/2569', '2026-11-05'],
    ['05/11/2026', '2026-11-05'],
    ['5/11', '2026-11-05'],
    ['๕/๑๑/๒๕๖๙', '2026-11-05'],
    ['29/2/2567', '2024-02-29'],
    ['1/1/2400', '1857-01-01'],
    ['1/1/2399', '2399-01-01'],
  ])('NOTE-17: %j → %j', (raw, out) => expect(parseDateInput(raw, today)).toBe(out))
  it.each([[''], ['  ']])('NOTE-17: empty %j → null', (raw) =>
    expect(parseDateInput(raw, today)).toBeNull(),
  )
  it.each([
    ['31/2'],
    ['31/2/2026'],
    ['29/2/2566'],
    ['2026-02-30'],
    ['2026-1-5'],
    ['tomorrow'],
    ['5/13'],
    ['0/1/2026'],
    ['5/11/26'],
  ])('NOTE-17: %j → invalid', (raw) => expect(parseDateInput(raw, today)).toBe('invalid'))
  it('NOTE-17: D/M takes the year of today', () => {
    expect(parseDateInput('29/2', '2028-01-10')).toBe('2028-02-29')
    expect(parseDateInput('29/2', '2027-01-10')).toBe('invalid')
  })
})

describe('range shape', () => {
  it('NOTE-17: accepts { start, end } with start ≤ end, keeps a single date a plain string', () => {
    expect(normalizeCellInput(date, { start: '2026-11-03', end: '2026-11-07' })).toEqual({
      ok: true,
      value: { start: '2026-11-03', end: '2026-11-07' },
    })
    expect(normalizeCellInput(date, { start: '2026-11-03', end: '2026-11-03' })).toMatchObject({
      ok: true,
    })
    expect(normalizeCellInput(date, '2026-11-03')).toEqual({ ok: true, value: '2026-11-03' })
  })

  it.each([
    [{ start: '2026-11-07', end: '2026-11-03' }],
    [{ start: '2026-02-30', end: '2026-03-01' }],
    [{ start: '2026-11-03' }],
    [{ start: '2026-11-03', end: '2026-11-04', x: 1 }],
    [{ start: 20261103, end: '2026-11-04' }],
  ])('NOTE-17: rejects %j', (v) => {
    expect(normalizeCellInput(date, v)).toEqual({ ok: false, reason: 'DATE' })
  })

  it('NOTE-17: rejects a list of dates (wrong type)', () => {
    expect(normalizeCellInput(date, ['2026-11-03', '2026-11-04'])).toEqual({
      ok: false,
      reason: 'TYPE',
    })
  })

  it('NOTE-17: a range is not accepted by other column types', () => {
    expect(normalizeCellInput(text, { start: '2026-11-03', end: '2026-11-04' })).toEqual({
      ok: false,
      reason: 'TYPE',
    })
  })

  it('NOTE-17: every valid range normalizes to itself and reads back unchanged', () => {
    for (const r of RANGES) {
      expect(isDateRangeValue(r)).toBe(true)
      expect(normalizeCellInput(date, r)).toEqual({ ok: true, value: r })
      expect(readCell(date, r)).toEqual(r)
      expect(dateSpanOf(r)).toEqual(r)
    }
  })

  it('NOTE-17: isDateRangeValue rejects non-objects, arrays and null', () => {
    expect(isDateRangeValue(null)).toBe(false)
    expect(isDateRangeValue('2026-11-03')).toBe(false)
    expect(isDateRangeValue(['2026-11-03', '2026-11-04'])).toBe(false)
    expect(isDateRangeValue({ start: '2026-11-03', stop: '2026-11-04' })).toBe(false)
  })

  it('NOTE-17: tolerant read — a reversed / malformed stored range reads as empty', () => {
    expect(readCell(date, { start: '2026-11-07', end: '2026-11-03' })).toBeNull()
    expect(readCell(date, { start: '2026-11-07' })).toBeNull()
    expect(dateSpanOf('2026-11-03')).toEqual({ start: '2026-11-03', end: '2026-11-03' })
    expect(dateSpanOf('2026-02-30')).toBeNull()
    expect(dateSpanOf(5)).toBeNull()
  })

  it('NOTE-17: dateValueText joins a range with the arrow', () => {
    expect(dateValueText('2026-11-03')).toBe('2026-11-03')
    expect(dateValueText({ start: '2026-11-03', end: '2026-11-07' })).toBe(
      `2026-11-03${RANGE_ARROW}2026-11-07`,
    )
  })
})

describe('typed input (parseDateCellInput)', () => {
  it.each([
    ['3/11/2569', '2026-11-03'],
    ['3/11 → 7/11', { start: '2026-11-03', end: '2026-11-07' }],
    ['2026-11-03 → 2026-11-07', { start: '2026-11-03', end: '2026-11-07' }],
    ['2026-11-03 – 2026-11-07', { start: '2026-11-03', end: '2026-11-07' }],
    ['2026-11-03 — 2026-11-07', { start: '2026-11-03', end: '2026-11-07' }],
    ['3/11/2569 - 7/11/2569', { start: '2026-11-03', end: '2026-11-07' }],
    ['7/11 -> 3/11', { start: '2026-11-03', end: '2026-11-07' }],
    ['', null],
    ['3/11 → ', 'invalid'],
    ['31/2 → 3/3', 'invalid'],
    ['1/1 → 2/1 → 3/1', 'invalid'],
  ])('NOTE-17: %j → %j', (raw, want) => expect(parseDateCellInput(raw, TODAY)).toEqual(want))
})

describe('range conversion', () => {
  it('NOTE-17: range → text "start → end" → range again (round trip)', () => {
    for (const r of RANGES) {
      const t = convertCell(date, text, r, cctx)
      expect(t).toBe(`${r.start} → ${r.end}`)
      expect(convertCell(text, date, t, cctx)).toEqual(r)
    }
  })

  it('NOTE-17: text with "–" or "→" becomes a range, a single date a string, junk empty', () => {
    expect(convertCell(text, date, '2026-11-03 – 2026-11-07', cctx)).toEqual({
      start: '2026-11-03',
      end: '2026-11-07',
    })
    expect(convertCell(text, date, '3/11/2569', cctx)).toBe('2026-11-03')
    expect(convertCell(text, date, 'ไม่ใช่วันที่', cctx)).toBeNull()
  })

  it('NOTE-17: range → NUMBER / CHECKBOX / URL via its text', () => {
    const r = { start: '2026-11-03', end: '2026-11-07' }
    expect(convertCell(date, col('NUMBER'), r, cctx)).toBeNull()
    expect(convertCell(date, col('CHECKBOX'), r, cctx)).toBeNull()
    expect(convertCell(date, col('URL'), r, cctx)).toBeNull()
    expect(cellText(date, r, ctx)).toBe('2026-11-03 → 2026-11-07')
  })
})

describe('range order: start, then end', () => {
  it('NOTE-17: single date before a range from the same day; ranges by end', () => {
    const rows = [
      row('r-long', { [date.id]: { start: '2026-11-03', end: '2026-11-09' } }, { position: 'a1' }),
      row('r-later', { [date.id]: '2026-11-04' }, { position: 'a2' }),
      row('r-short', { [date.id]: { start: '2026-11-03', end: '2026-11-05' } }, { position: 'a3' }),
      row('r-single', { [date.id]: '2026-11-03' }, { position: 'a4' }),
      row('r-empty', {}, { position: 'a0' }),
    ]
    const asc = sortRows(rows, [{ columnId: date.id, dir: 'ASC' }], [date], ctx).map((r) => r.id)
    expect(asc).toEqual(['r-single', 'r-short', 'r-long', 'r-later', 'r-empty'])
    const desc = sortRows(rows, [{ columnId: date.id, dir: 'DESC' }], [date], ctx).map((r) => r.id)
    expect(desc).toEqual(['r-later', 'r-long', 'r-short', 'r-single', 'r-empty'])
  })

  it('NOTE-17: ASC order is non-decreasing by (start, end) for mixed singles and ranges', () => {
    const vals: (string | DateRangeValue)[] = [
      ...RANGES,
      '2026-11-03',
      '2000-01-01',
      '2026-01-01',
      '2024-02-29',
    ]
    const rows = vals.map((v, i) => row(`r${i}`, { [date.id]: v }, { position: `a${i}` }))
    const out = sortRows(rows, [{ columnId: date.id, dir: 'ASC' }], [date], ctx)
    for (let i = 1; i < out.length; i++) {
      const a = dateSpanOf(out[i - 1]!.cells[date.id])!
      const b = dateSpanOf(out[i]!.cells[date.id])!
      expect(`${a.start}|${a.end}` <= `${b.start}|${b.end}`).toBe(true)
    }
  })
})

describe('filters on ranges', () => {
  const r = row('r', { [date.id]: { start: '2026-11-03', end: '2026-11-07' } })
  const single = row('s', { [date.id]: '2026-11-05' })
  const empty = row('e')
  const f = (op: ViewFilter['op'], value?: ViewFilter['value']): ViewFilter[] => [
    { columnId: date.id, op, value },
  ]
  const on = (d: string) => ({ kind: 'date' as const, date: d })

  it('NOTE-17: is / before / after / on-or-… compare the start', () => {
    expect(matchesFilters(r, f('is', on('2026-11-03')), [date], ctx)).toBe(true)
    expect(matchesFilters(r, f('is', on('2026-11-05')), [date], ctx)).toBe(false)
    expect(matchesFilters(r, f('before', on('2026-11-04')), [date], ctx)).toBe(true)
    expect(matchesFilters(r, f('after', on('2026-11-04')), [date], ctx)).toBe(false)
    expect(matchesFilters(r, f('onOrAfter', on('2026-11-03')), [date], ctx)).toBe(true)
    expect(matchesFilters(r, f('onOrBefore', on('2026-11-02')), [date], ctx)).toBe(false)
  })

  it('NOTE-17: within = overlap (either order of the reference), empty never matches', () => {
    const w = (start: string, end: string) => f('within', { kind: 'range', start, end })
    expect(matchesFilters(r, w('2026-11-07', '2026-11-10'), [date], ctx)).toBe(true)
    expect(matchesFilters(r, w('2026-11-01', '2026-11-03'), [date], ctx)).toBe(true)
    expect(matchesFilters(r, w('2026-11-08', '2026-11-10'), [date], ctx)).toBe(false)
    expect(matchesFilters(r, w('2026-11-10', '2026-11-04'), [date], ctx)).toBe(true)
    expect(matchesFilters(single, w('2026-11-05', '2026-11-05'), [date], ctx)).toBe(true)
    expect(matchesFilters(single, w('2026-11-06', '2026-11-09'), [date], ctx)).toBe(false)
    expect(matchesFilters(empty, w('2026-11-01', '2026-11-30'), [date], ctx)).toBe(false)
    expect(matchesFilters(r, f('isEmpty'), [date], ctx)).toBe(false)
    expect(matchesFilters(empty, f('isEmpty'), [date], ctx)).toBe(true)
  })

  it('NOTE-17: within without a valid range value (or with a single date ref) is incomplete → skipped', () => {
    expect(matchesFilters(empty, f('within'), [date], ctx)).toBe(true)
    expect(matchesFilters(empty, f('within', on('2026-11-03')), [date], ctx)).toBe(true)
    expect(
      matchesFilters(
        empty,
        f('within', { kind: 'range', start: '2026-02-30', end: '2026-03-01' }),
        [date],
        ctx,
      ),
    ).toBe(true)
    // a range reference on a single-date op is incomplete too
    expect(
      matchesFilters(
        empty,
        f('is', { kind: 'range', start: '2026-11-01', end: '2026-11-02' }),
        [date],
        ctx,
      ),
    ).toBe(true)
  })

  it('NOTE-17: within ⇔ the spans share a day (sample grid)', () => {
    const cells = RANGES.slice(0, 3)
    const refs: DateRangeValue[] = [
      { start: '2026-11-01', end: '2026-11-02' },
      { start: '2026-11-07', end: '2026-11-08' },
      { start: '2024-03-01', end: '2024-03-05' },
      { start: '2024-01-01', end: '2024-02-27' },
    ]
    for (const cell of cells)
      for (const ref of refs) {
        const hit = matchesFilters(
          row('x', { [date.id]: cell }),
          f('within', { kind: 'range', ...ref }),
          [date],
          ctx,
        )
        let shared = false
        for (let d = cell.start; d <= cell.end && !shared; d = addDays(d, 1))
          shared = d >= ref.start && d <= ref.end
        expect(hit).toBe(shared)
      }
  })
})

describe('calendar ranges', () => {
  it('NOTE-17: a range goes to `ranges` and to every covered shown day, not to `rows`', () => {
    const rows = [
      row('span', { [date.id]: { start: '2026-10-30', end: '2026-11-04' } }),
      row('one', { [date.id]: '2026-11-03' }),
      row('far', { [date.id]: { start: '2027-01-01', end: '2027-01-05' } }),
      row('past', { [date.id]: { start: '2026-09-01', end: '2026-09-05' } }),
    ]
    const out = calendarMonth({ year: 2026, month: 11 }, rows, date.id, [], [date], ctx)
    expect(out.ranges.map((x) => x.row.id)).toEqual(['span'])
    const days = out.weeks.flat()
    const covered = days.filter((d) => d.rangeRows.some((x) => x.id === 'span')).map((d) => d.date)
    expect(covered).toEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
    ])
    expect(days.find((d) => d.date === '2026-11-03')!.rows.map((x) => x.id)).toEqual(['one'])
    expect(out.noDate).toEqual([])
  })

  it('NOTE-17: a range wider than the shown weeks is clipped to them', () => {
    const rows = [row('wide', { [date.id]: { start: '2026-09-01', end: '2027-03-01' } })]
    const out = calendarMonth({ year: 2026, month: 11 }, rows, date.id, [], [date], ctx)
    expect(out.weeks.flat().every((d) => d.rangeRows.length === 1)).toBe(true)
    expect(out.ranges).toEqual([{ row: rows[0], start: '2026-09-01', end: '2027-03-01' }])
  })
})

describe('calendar move / resize helpers', () => {
  it('NOTE-17: shift keeps the length and moves by the given days', () => {
    for (const r of RANGES)
      for (const by of [-400, -1, 0, 3, 366]) {
        const moved = shiftDateRange(r, by)
        expect(diffDays(moved.start, moved.end)).toBe(diffDays(r.start, r.end))
        expect(diffDays(r.start, moved.start)).toBe(by)
      }
  })

  it('NOTE-17: resize moves one edge and never inverts the range', () => {
    const r = { start: '2026-11-03', end: '2026-11-07' }
    expect(resizeDateRange(r, 'start', '2026-11-01')).toEqual({
      start: '2026-11-01',
      end: '2026-11-07',
    })
    expect(resizeDateRange(r, 'start', '2026-11-10')).toEqual({
      start: '2026-11-07',
      end: '2026-11-07',
    })
    expect(resizeDateRange(r, 'end', '2026-11-09')).toEqual({
      start: '2026-11-03',
      end: '2026-11-09',
    })
    expect(resizeDateRange(r, 'end', '2026-10-01')).toEqual({
      start: '2026-11-03',
      end: '2026-11-03',
    })
    for (const rr of RANGES)
      for (const to of ['1990-01-01', '2026-11-05', '2030-06-30'])
        for (const edge of ['start', 'end'] as const) {
          const out = resizeDateRange(rr, edge, to)
          expect(isDateRangeValue(out)).toBe(true)
          expect(edge === 'start' ? out.end : out.start).toBe(edge === 'start' ? rr.end : rr.start)
        }
  })
})
