import { describe, expect, it } from 'vitest'
import type { DbColumnType } from '@/domain/note-db/types'
import { afterTab, type GridKeyState, type KeyInput, tableKeyAction, toggleSelection } from '../keyboard'

const TYPES: DbColumnType[] = ['TITLE', 'TEXT', 'CHECKBOX', 'LIVE', 'INSTRUMENT']

function key(k: string, mods: Partial<KeyInput> = {}): KeyInput {
  const code = k === ' ' ? 'Space' : k.length === 1 ? `Key${k.toUpperCase()}` : k
  return { key: k, code, shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, ...mods }
}

function state(over: Partial<GridKeyState> = {}): GridKeyState {
  return {
    rowCount: 3,
    colCount: TYPES.length,
    hasNewRow: true,
    canEdit: true,
    active: { row: 0, col: 0 },
    typeAt: (c) => TYPES[c] ?? 'TEXT',
    hasSelection: false,
    canMoveRows: true,
    ...over,
  }
}

describe('table keyboard (NOTE-17)', () => {
  it('NOTE-17: arrows move the cell cursor and clamp at the edges (down reaches "+ แถวใหม่")', () => {
    expect(tableKeyAction(key('ArrowRight'), state())).toEqual({ kind: 'move', to: { row: 0, col: 1 } })
    expect(tableKeyAction(key('ArrowLeft'), state())).toEqual({ kind: 'move', to: { row: 0, col: 0 } })
    expect(tableKeyAction(key('ArrowDown'), state({ active: { row: 2, col: 1 } }))).toEqual({ kind: 'move', to: { row: 3, col: 1 } })
    expect(tableKeyAction(key('ArrowDown'), state({ active: { row: 3, col: 1 } }))).toEqual({ kind: 'move', to: { row: 3, col: 1 } })
    expect(tableKeyAction(key('ArrowDown'), state({ hasNewRow: false, canEdit: false, active: { row: 2, col: 0 } }))).toEqual({ kind: 'move', to: { row: 2, col: 0 } })
    expect(tableKeyAction(key('End'), state())).toEqual({ kind: 'move', to: { row: 0, col: TYPES.length - 1 } })
  })

  it('NOTE-17: Tab wraps to the next row and leaves the grid at the last cell', () => {
    const last = TYPES.length - 1
    expect(tableKeyAction(key('Tab'), state({ active: { row: 0, col: last } }))).toEqual({ kind: 'move', to: { row: 1, col: 0 } })
    expect(tableKeyAction(key('Tab', { shiftKey: true }), state({ active: { row: 1, col: 0 } }))).toEqual({ kind: 'move', to: { row: 0, col: last } })
    expect(tableKeyAction(key('Tab'), state({ active: { row: 2, col: last } }))).toBeNull()
    expect(tableKeyAction(key('Tab', { shiftKey: true }), state())).toBeNull()
  })

  it('NOTE-17: Enter edits, toggles a checkbox, never edits a LIVE cell; Space opens the row on the title', () => {
    expect(tableKeyAction(key('Enter'), state())).toEqual({ kind: 'edit' })
    expect(tableKeyAction(key('Enter'), state({ active: { row: 0, col: 2 } }))).toEqual({ kind: 'toggle' })
    expect(tableKeyAction(key('Enter'), state({ active: { row: 0, col: 3 } }))).toBeNull()
    expect(tableKeyAction(key(' '), state())).toEqual({ kind: 'open' })
    expect(tableKeyAction(key(' '), state({ active: { row: 0, col: 2 } }))).toEqual({ kind: 'toggle' })
    expect(tableKeyAction(key('Enter'), state({ canEdit: false, hasNewRow: false }))).toEqual({ kind: 'open' })
  })

  it('NOTE-17: typing a character starts editing with it (type-to-replace), except read-only and checkbox cells', () => {
    expect(tableKeyAction(key('a'), state({ active: { row: 1, col: 1 } }))).toEqual({ kind: 'edit', initialText: 'a' })
    expect(tableKeyAction(key('ก'), state({ active: { row: 1, col: 4 } }))).toEqual({ kind: 'edit', initialText: 'ก' })
    expect(tableKeyAction(key('a'), state({ active: { row: 1, col: 3 } }))).toBeNull()
    expect(tableKeyAction(key('a'), state({ active: { row: 1, col: 2 } }))).toBeNull()
    expect(tableKeyAction(key('a'), state({ canEdit: false }))).toBeNull()
    expect(tableKeyAction(key('a', { metaKey: true }), state())).toBeNull()
  })

  it('NOTE-17: Delete clears the cell (not LIVE) or deletes the selected rows; Esc clears the selection', () => {
    expect(tableKeyAction(key('Delete'), state({ active: { row: 0, col: 1 } }))).toEqual({ kind: 'clear' })
    expect(tableKeyAction(key('Backspace'), state({ active: { row: 0, col: 3 } }))).toBeNull()
    expect(tableKeyAction(key('Delete'), state({ hasSelection: true }))).toEqual({ kind: 'deleteSelected' })
    expect(tableKeyAction(key('Escape'), state({ hasSelection: true }))).toEqual({ kind: 'clearSelection' })
    expect(tableKeyAction(key('Escape'), state())).toBeNull()
  })

  it('NOTE-17: Enter / Space on "+ แถวใหม่" creates a row; Alt+↑/↓ moves a row only in manual order', () => {
    const onNew = state({ active: { row: 3, col: 0 } })
    expect(tableKeyAction(key('Enter'), onNew)).toEqual({ kind: 'createRow' })
    expect(tableKeyAction(key(' '), onNew)).toEqual({ kind: 'createRow' })
    expect(tableKeyAction(key('ArrowRight'), onNew)).toBeNull()
    expect(tableKeyAction(key('ArrowUp', { altKey: true }), state({ active: { row: 1, col: 0 } }))).toEqual({ kind: 'moveRow', delta: -1 })
    expect(tableKeyAction(key('ArrowDown', { altKey: true }), state({ canMoveRows: false }))).toBeNull()
  })

  it('NOTE-17: after an editor closes with Tab the cursor wraps rows and stays inside the rows', () => {
    expect(afterTab({ row: 0, col: 4 }, false, 3, 5)).toEqual({ row: 1, col: 0 })
    expect(afterTab({ row: 1, col: 0 }, true, 3, 5)).toEqual({ row: 0, col: 4 })
    expect(afterTab({ row: 2, col: 4 }, false, 3, 5)).toEqual({ row: 2, col: 0 })
  })

  it('NOTE-17: Shift selects the range from the anchor; a plain click toggles one row', () => {
    const order = ['a', 'b', 'c', 'd']
    expect([...toggleSelection(new Set(), order, null, 'b', false)]).toEqual(['b'])
    expect([...toggleSelection(new Set(['b']), order, 'b', 'd', true)].sort()).toEqual(['b', 'c', 'd'])
    expect([...toggleSelection(new Set(['b', 'c', 'd']), order, 'b', 'c', true)].sort()).toEqual(['b', 'c', 'd'])
    expect([...toggleSelection(new Set(['c', 'd']), order, 'b', 'd', true)]).toEqual([])
    expect([...toggleSelection(new Set(['a']), order, 'a', 'a', true)]).toEqual([])
  })
})
