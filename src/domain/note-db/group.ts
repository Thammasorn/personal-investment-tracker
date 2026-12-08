/** Kanban grouping by a SELECT / CHECKBOX column, and the value a card takes when dropped on another group. */
import { optionsOf, readCell, type DbColumnLike } from './cells'
import { DbDomainError } from './limits'
import { sortRows } from './sort'
import type { CellValue, DbCtx, DbRowModel, OptionColor, ViewConfig } from './types'

export type GroupKey = { kind: 'option'; id: string } | { kind: 'checked' } | { kind: 'unchecked' } | { kind: 'none' }

export interface DbGroup<R extends DbRowModel = DbRowModel> {
  key: GroupKey
  /** Option name; null for checked / unchecked / none (UI texts come from the dictionary). */
  label: string | null
  /** Option colour; null otherwise. */
  color: OptionColor | null
  rows: R[]
}

export type GroupRowsResult<R extends DbRowModel = DbRowModel> =
  | { ok: true; groups: DbGroup<R>[] }
  | { ok: false; reason: 'NO_GROUP_COLUMN' }

/** Stable string id of a group (dnd ids, React keys): `option:<id>`, `checked`, `unchecked`, `none`. */
export function groupKeyId(key: GroupKey): string {
  return key.kind === 'option' ? `option:${key.id}` : key.kind
}

/** The inverse of groupKeyId (null for anything else). */
export function parseGroupKeyId(id: string): GroupKey | null {
  if (id.startsWith('option:')) return { kind: 'option', id: id.slice(7) }
  return id === 'checked' || id === 'unchecked' || id === 'none' ? { kind: id } : null
}

export const GROUPABLE_TYPES: ReadonlySet<string> = new Set(['SELECT', 'CHECKBOX'])

/**
 * Groups of `rows` (already filtered by the view) for `view.config.groupByColumnId`; in-group order = the view's
 * sorts. SELECT = none, then option order (empty options too) · CHECKBOX = unchecked, checked. `hideEmptyGroups`
 * drops groups without cards.
 */
export function groupRows<R extends DbRowModel>(
  rows: readonly R[],
  view: { config: ViewConfig },
  cols: readonly DbColumnLike[],
  ctx: DbCtx,
): GroupRowsResult<R> {
  const col = cols.find((c) => c.id === view.config.groupByColumnId)
  if (!col || !GROUPABLE_TYPES.has(col.type)) return { ok: false, reason: 'NO_GROUP_COLUMN' }
  const sorted = sortRows(rows, view.config.sorts ?? [], cols, ctx)
  let groups: DbGroup<R>[]
  if (col.type === 'CHECKBOX') {
    const checked: DbGroup<R> = { key: { kind: 'checked' }, label: null, color: null, rows: [] }
    const unchecked: DbGroup<R> = { key: { kind: 'unchecked' }, label: null, color: null, rows: [] }
    for (const r of sorted) (readCell(col, r.cells[col.id]) === true ? checked : unchecked).rows.push(r)
    groups = [unchecked, checked]
  } else {
    const none: DbGroup<R> = { key: { kind: 'none' }, label: null, color: null, rows: [] }
    const byId = new Map<string, DbGroup<R>>()
    for (const o of optionsOf(col)) {
      byId.set(o.id, { key: { kind: 'option', id: o.id }, label: o.name, color: o.color, rows: [] })
    }
    for (const r of sorted) {
      const v = readCell(col, r.cells[col.id]) as string | null
      ;(v === null ? none : byId.get(v)!).rows.push(r)
    }
    groups = [none, ...byId.values()]
  }
  return { ok: true, groups: view.config.hideEmptyGroups ? groups.filter((g) => g.rows.length > 0) : groups }
}

/**
 * The new value of the group column when a card is dropped on group `to` (null = delete the key). Throws
 * DbDomainError for a non-group column or a key of the wrong kind.
 */
export function dropOnGroup(col: DbColumnLike, to: GroupKey): CellValue | null {
  switch (col.type) {
    case 'SELECT':
      if (to.kind === 'none') return null
      if (to.kind === 'option') return to.id
      throw new DbDomainError('GROUP_KEY')
    case 'CHECKBOX':
      if (to.kind === 'checked') return true
      if (to.kind === 'unchecked') return null
      throw new DbDomainError('GROUP_KEY')
    default:
      throw new DbDomainError('GROUP_COLUMN')
  }
}
