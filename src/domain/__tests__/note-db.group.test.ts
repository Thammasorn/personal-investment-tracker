// NOTE-17 database-in-page: kanban grouping by SELECT / CHECKBOX and the value a dropped card takes.
import { describe, expect, it } from 'vitest'
import {
  DbDomainError,
  GROUPABLE_TYPES,
  dropOnGroup,
  groupKeyId,
  groupRows,
  parseGroupKeyId,
  type GroupKey,
  type ViewConfig,
} from '../note-db'
import { OPT_DOING, OPT_DONE, OPT_TODO, ctx, col, liveCol, row } from './note-db.fixtures'

const title = col('TITLE')
const sel = col('SELECT')
const check = col('CHECKBOX')
const multi = col('MULTI_SELECT')
const num = col('NUMBER')
const inst = col('INSTRUMENT')
const cols = [title, sel, check, multi, num, inst]

const view = (config: ViewConfig) => ({ config })
const summary = (r: ReturnType<typeof groupRows>) =>
  r.ok ? r.groups.map((g) => [groupKeyId(g.key), g.rows.map((x) => x.id)]) : r.reason

describe('groupRows', () => {
  it('NOTE-17: needs a SELECT / CHECKBOX column', () => {
    expect([...GROUPABLE_TYPES].sort()).toEqual(['CHECKBOX', 'SELECT'])
    for (const groupByColumnId of [undefined, 'gone', multi.id, num.id, inst.id, title.id]) {
      expect(groupRows([], view({ groupByColumnId }), cols, ctx)).toEqual({
        ok: false,
        reason: 'NO_GROUP_COLUMN',
      })
    }
  })
  it('NOTE-17: SELECT — "none" first, then option order incl. empty options; deleted options fall into none', () => {
    const rows = [
      row('a', { [sel.id]: OPT_DONE.id }),
      row('b'),
      row('c', { [sel.id]: 'o-gone' }),
      row('d', { [sel.id]: OPT_DONE.id }, { position: 'Z' }),
    ]
    const out = groupRows(rows, view({ groupByColumnId: sel.id }), cols, ctx)
    expect(summary(out)).toEqual([
      ['none', ['b', 'c']],
      ['option:o-todo', []],
      ['option:o-doing', []],
      ['option:o-done', ['d', 'a']],
    ])
    expect(out.ok && out.groups[3]).toMatchObject({ label: OPT_DONE.name, color: 'mint' })
    expect(out.ok && out.groups[0]).toMatchObject({ label: null, color: null })
  })
  it('NOTE-17: hideEmptyGroups drops groups without cards', () => {
    const out = groupRows(
      [row('a', { [sel.id]: OPT_DOING.id })],
      view({ groupByColumnId: sel.id, hideEmptyGroups: true }),
      cols,
      ctx,
    )
    expect(summary(out)).toEqual([['option:o-doing', ['a']]])
  })
  it('NOTE-17: CHECKBOX — unchecked, then checked; no "none" group', () => {
    const rows = [row('a', { [check.id]: true }), row('b'), row('c', { [check.id]: 'true' })]
    const out = groupRows(rows, view({ groupByColumnId: check.id }), cols, ctx)
    expect(summary(out)).toEqual([
      ['unchecked', ['b', 'c']],
      ['checked', ['a']],
    ])
    expect(out.ok && out.groups.every((g) => g.label === null && g.color === null)).toBe(true)
    expect(
      summary(
        groupRows(
          [row('b')],
          view({ groupByColumnId: check.id, hideEmptyGroups: true }),
          cols,
          ctx,
        ),
      ),
    ).toEqual([['unchecked', ['b']]])
  })
  it('NOTE-17: in-group order follows the view sorts', () => {
    const rows = [
      row('a', { [num.id]: '1' }),
      row('b', { [num.id]: '3' }),
      row('c', { [num.id]: '2' }),
    ]
    const out = groupRows(
      rows,
      view({ groupByColumnId: check.id, sorts: [{ columnId: num.id, dir: 'DESC' }] }),
      cols,
      ctx,
    )
    expect(summary(out)).toEqual([
      ['unchecked', ['b', 'c', 'a']],
      ['checked', []],
    ])
  })
  it('NOTE-17: every row lands in exactly one group', () => {
    const values = [
      OPT_TODO.id,
      undefined,
      OPT_DONE.id,
      'o-gone',
      OPT_DOING.id,
      OPT_TODO.id,
      undefined,
    ]
    const rows = values.map((v, i) => row(`r${i}`, v === undefined ? {} : { [sel.id]: v }))
    const out = groupRows(rows, view({ groupByColumnId: sel.id }), cols, ctx)
    expect(out.ok).toBe(true)
    if (!out.ok) return
    const placed = out.groups.flatMap((g) => g.rows.map((r) => r.id))
    expect(placed.sort()).toEqual(rows.map((r) => r.id).sort())
  })
})

describe('groupKeyId / parseGroupKeyId', () => {
  it.each([
    [{ kind: 'option', id: 'x' }, 'option:x'],
    [{ kind: 'option', id: 'a:b' }, 'option:a:b'],
    [{ kind: 'checked' }, 'checked'],
    [{ kind: 'unchecked' }, 'unchecked'],
    [{ kind: 'none' }, 'none'],
  ] as const)('NOTE-17: %j ↔ %s', (k, id) => {
    expect(groupKeyId(k)).toBe(id)
    expect(parseGroupKeyId(id)).toEqual(k)
  })
  it.each([['person:u'], ['Checked'], [''], ['opt:x']])(
    'NOTE-17: parseGroupKeyId(%j) = null',
    (id) => {
      expect(parseGroupKeyId(id)).toBeNull()
    },
  )
})

describe('dropOnGroup', () => {
  const opt = (id: string): GroupKey => ({ kind: 'option', id })
  const none: GroupKey = { kind: 'none' }

  it('NOTE-17: SELECT — set an option / clear on "none"', () => {
    expect(dropOnGroup(sel, opt(OPT_DONE.id))).toBe(OPT_DONE.id)
    expect(dropOnGroup(sel, none)).toBeNull()
  })
  it('NOTE-17: CHECKBOX — set / clear', () => {
    expect(dropOnGroup(check, { kind: 'checked' })).toBe(true)
    expect(dropOnGroup(check, { kind: 'unchecked' })).toBeNull()
  })
  it('NOTE-17: a key that does not fit the column throws GROUP_KEY', () => {
    expect(() => dropOnGroup(sel, { kind: 'checked' })).toThrow(new DbDomainError('GROUP_KEY'))
    expect(() => dropOnGroup(sel, { kind: 'unchecked' })).toThrow(new DbDomainError('GROUP_KEY'))
    expect(() => dropOnGroup(check, none)).toThrow(new DbDomainError('GROUP_KEY'))
    expect(() => dropOnGroup(check, opt(OPT_DONE.id))).toThrow(new DbDomainError('GROUP_KEY'))
  })
  it('NOTE-17: a non-group column throws GROUP_COLUMN', () => {
    for (const c of [multi, num, inst, title, liveCol(inst)]) {
      expect(() => dropOnGroup(c, opt(OPT_DONE.id))).toThrow(new DbDomainError('GROUP_COLUMN'))
    }
  })
})
