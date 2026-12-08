import { describe, expect, it } from 'vitest'
import type { GroupKey } from '@/domain/note-db'
import { groupValue, newCardCells, planKanbanDrop } from '../plan'

const select = { id: 'st', type: 'SELECT' as const, config: { options: [] } }
const check = { id: 'ok', type: 'CHECKBOX' as const, config: {} }
const none: GroupKey = { kind: 'none' }
const todo: GroupKey = { kind: 'option', id: 'todo' }
const done: GroupKey = { kind: 'option', id: 'done' }
const groups = [
  { key: none, rows: [] as { id: string }[] },
  { key: todo, rows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
  { key: done, rows: [{ id: 'd' }, { id: 'e' }] },
]
const base = { groups, col: select, hasSorts: false }

describe('kanban drop planning', () => {
  it('NOTE-17: a drop on another group writes its option and lands before the card it is over', () => {
    expect(planKanbanDrop({ ...base, rowId: 'a', from: 1, to: 2, overRowId: 'e' })).toEqual({
      cells: { st: 'done' },
      move: { afterRowId: 'd' },
    })
    expect(planKanbanDrop({ ...base, rowId: 'a', from: 1, to: 2, overRowId: 'd' })).toEqual({
      cells: { st: 'done' },
      move: { afterRowId: null },
    })
  })

  it('NOTE-17: a drop on a group itself goes after its last card; an empty group only takes the value', () => {
    expect(planKanbanDrop({ ...base, rowId: 'a', from: 1, to: 2, overRowId: null })).toEqual({
      cells: { st: 'done' },
      move: { afterRowId: 'e' },
    })
    expect(planKanbanDrop({ ...base, rowId: 'a', from: 1, to: 0, overRowId: null })).toEqual({ cells: { st: null } })
  })

  it('NOTE-17: inside a group only the position changes (down = after the card, up = before it)', () => {
    expect(planKanbanDrop({ ...base, rowId: 'a', from: 1, to: 1, overRowId: 'c' })).toEqual({ move: { afterRowId: 'c' } })
    expect(planKanbanDrop({ ...base, rowId: 'c', from: 1, to: 1, overRowId: 'a' })).toEqual({ move: { afterRowId: null } })
    expect(planKanbanDrop({ ...base, rowId: 'c', from: 1, to: 1, overRowId: 'b' })).toEqual({ move: { afterRowId: 'a' } })
    expect(planKanbanDrop({ ...base, rowId: 'b', from: 1, to: 1, overRowId: 'b' })).toBeNull()
    expect(planKanbanDrop({ ...base, rowId: 'b', from: 1, to: 1, overRowId: null })).toBeNull()
  })

  it('NOTE-17: with sorts (or "move to…") only the value is written', () => {
    expect(planKanbanDrop({ ...base, hasSorts: true, rowId: 'a', from: 1, to: 2, overRowId: 'e' })).toEqual({ cells: { st: 'done' } })
    expect(planKanbanDrop({ ...base, hasSorts: true, rowId: 'a', from: 1, to: 1, overRowId: 'c' })).toBeNull()
  })

  it('NOTE-17: unknown groups or rows write nothing', () => {
    expect(planKanbanDrop({ ...base, rowId: 'zz', from: 1, to: 2, overRowId: null })).toBeNull()
    expect(planKanbanDrop({ ...base, rowId: 'a', from: 1, to: 9, overRowId: null })).toBeNull()
  })

  it('NOTE-17: checkbox groups write true / remove the value', () => {
    const g = [
      { key: { kind: 'unchecked' } as GroupKey, rows: [{ id: 'a' }] },
      { key: { kind: 'checked' } as GroupKey, rows: [] },
    ]
    expect(planKanbanDrop({ groups: g, col: check, hasSorts: false, rowId: 'a', from: 0, to: 1, overRowId: null })).toEqual({ cells: { ok: true } })
  })

  it('NOTE-17: a new card takes the group value over the inherited filter values', () => {
    expect(groupValue(todo)).toBe('todo')
    expect(groupValue({ kind: 'checked' })).toBe(true)
    expect(groupValue({ kind: 'unchecked' })).toBeNull()
    expect(newCardCells(todo, 'st', { st: 'done', x: 'y' })).toEqual({ st: 'todo', x: 'y' })
    expect(newCardCells(none, 'st', { st: 'done', x: 'y' })).toEqual({ x: 'y' })
  })
})
