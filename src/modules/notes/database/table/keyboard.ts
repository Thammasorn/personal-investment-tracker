/**
 * Keyboard of the table view while no cell is being edited (NOTE-17) — pure: a key + the grid state → what to do.
 * Arrows move · Home / End first / last cell of the row · Tab / Shift+Tab next / previous cell (wrapping rows; leaves
 * the grid at the ends) · Enter edits (checkbox: toggles; on "+ แถวใหม่": creates) · Esc clears the selection ·
 * Delete / Backspace clears the cell or deletes the selected rows · Space opens the row on a title cell / toggles a
 * checkbox · typing a character starts editing with it (replace, like a spreadsheet) · Alt+↑/↓ moves the row (manual
 * order only). Read-only cells (LIVE) never edit or clear. Row index `rowCount` is the "+ แถวใหม่" row.
 */
import type { DbColumnType } from '@/domain/note-db/types'

export interface CellPos {
  row: number
  col: number
}

export interface KeyInput {
  key: string
  code: string
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  ctrlKey: boolean
}

export interface GridKeyState {
  rowCount: number
  colCount: number
  /** The "+ แถวใหม่" row exists (editable table). */
  hasNewRow: boolean
  canEdit: boolean
  active: CellPos
  typeAt: (col: number) => DbColumnType
  hasSelection: boolean
  /** Rows can be reordered (editable, the view has no sorts). */
  canMoveRows: boolean
}

export type KeyAction =
  | { kind: 'move'; to: CellPos }
  | { kind: 'edit'; initialText?: string }
  | { kind: 'toggle' }
  | { kind: 'clear' }
  | { kind: 'open' }
  | { kind: 'createRow' }
  | { kind: 'clearSelection' }
  | { kind: 'deleteSelected' }
  | { kind: 'moveRow'; delta: -1 | 1 }

const is = (e: KeyInput, ...names: string[]): boolean => names.includes(e.code) || names.includes(e.key)

/** Cell types that never open an editor (CHECKBOX toggles in place; LIVE is read-only). */
export function isEditableType(type: DbColumnType): boolean {
  return type !== 'CHECKBOX' && type !== 'LIVE'
}

/** What a key does on the grid; null = not handled (the browser keeps it, e.g. Tab leaving the grid). */
export function tableKeyAction(e: KeyInput, s: GridKeyState): KeyAction | null {
  const { row, col } = s.active
  const lastRow = s.hasNewRow ? s.rowCount : s.rowCount - 1
  const onNewRow = s.hasNewRow && row === s.rowCount
  const move = (p: CellPos): KeyAction => ({
    kind: 'move',
    to: { row: Math.max(0, Math.min(Math.max(0, lastRow), p.row)), col: Math.max(0, Math.min(s.colCount - 1, p.col)) },
  })
  if (e.altKey && !e.metaKey && !e.ctrlKey) {
    if (onNewRow || !s.canMoveRows || s.rowCount === 0) return null
    if (is(e, 'ArrowUp')) return { kind: 'moveRow', delta: -1 }
    if (is(e, 'ArrowDown')) return { kind: 'moveRow', delta: 1 }
    return null
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return null
  if (is(e, 'ArrowDown')) return move({ row: row + 1, col })
  if (is(e, 'ArrowUp')) return move({ row: row - 1, col })
  if (is(e, 'ArrowRight')) return onNewRow ? null : move({ row, col: col + 1 })
  if (is(e, 'ArrowLeft')) return onNewRow ? null : move({ row, col: col - 1 })
  if (is(e, 'Home')) return move({ row, col: 0 })
  if (is(e, 'End')) return move({ row, col: s.colCount - 1 })
  if (is(e, 'Tab')) {
    if (onNewRow) return null // leave the grid
    const next = e.shiftKey ? col - 1 : col + 1
    if (next >= 0 && next < s.colCount) return move({ row, col: next })
    const r = e.shiftKey ? row - 1 : row + 1
    if (r < 0 || r >= s.rowCount) return null // first / last cell: Tab leaves the grid
    return move({ row: r, col: e.shiftKey ? s.colCount - 1 : 0 })
  }
  if (is(e, 'Escape')) return s.hasSelection ? { kind: 'clearSelection' } : null
  if (onNewRow) return is(e, 'Enter', 'NumpadEnter', 'Space', ' ') ? { kind: 'createRow' } : null
  if (s.rowCount === 0) return null
  const type = s.typeAt(col)
  if (is(e, 'Enter', 'NumpadEnter')) {
    if (!s.canEdit) return type === 'TITLE' ? { kind: 'open' } : null
    if (type === 'CHECKBOX') return { kind: 'toggle' }
    return isEditableType(type) ? { kind: 'edit' } : null
  }
  if (is(e, 'Space', ' ')) {
    if (type === 'TITLE') return { kind: 'open' }
    if (type === 'CHECKBOX' && s.canEdit) return { kind: 'toggle' }
    return null
  }
  if (is(e, 'Delete', 'Backspace')) {
    if (!s.canEdit) return null
    if (s.hasSelection) return { kind: 'deleteSelected' }
    return type === 'LIVE' ? null : { kind: 'clear' }
  }
  if (s.canEdit && e.key.length === 1 && isEditableType(type)) return { kind: 'edit', initialText: e.key }
  return null
}

/**
 * Row selection with Shift ranges: toggles `id`; with `range` (and an anchor in the order) sets every row between
 * the anchor and `id` (inclusive) to the new state of `id` (on, unless both ends were already on).
 */
export function toggleSelection(prev: ReadonlySet<string>, order: readonly string[], anchor: string | null, id: string, range: boolean): Set<string> {
  const next = new Set(prev)
  if (range && anchor !== null && anchor !== id) {
    const i = order.indexOf(anchor)
    const j = order.indexOf(id)
    if (i >= 0 && j >= 0) {
      const on = !prev.has(id) || prev.has(anchor)
      for (const x of order.slice(Math.min(i, j), Math.max(i, j) + 1)) {
        if (on) next.add(x)
        else next.delete(x)
      }
      return next
    }
  }
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

/** Where the cell cursor goes after an editor closed with Tab / Shift+Tab (wrapping rows, clamped to the rows). */
export function afterTab(pos: CellPos, back: boolean, rowCount: number, colCount: number): CellPos {
  let { row, col } = pos
  col += back ? -1 : 1
  if (col >= colCount) {
    col = 0
    row += 1
  } else if (col < 0) {
    col = colCount - 1
    row -= 1
  }
  return { row: Math.max(0, Math.min(rowCount - 1, row)), col }
}
