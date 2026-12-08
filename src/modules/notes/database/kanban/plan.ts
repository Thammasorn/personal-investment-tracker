/**
 * Pure helpers of the database kanban view (NOTE-17): what a card drop writes and the values a new card of a group
 * starts with. No React — unit tested in ./__tests__.
 */
import { dropOnGroup, type DbColumnLike, type GroupKey } from '@/domain/note-db'
import type { CellValue } from '@/domain/note-db/types'

export interface PlannedDrop {
  cells?: Record<string, CellValue | null>
  move?: { afterRowId: string | null }
}

function arrayMove<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list]
  const [item] = out.splice(from, 1)
  out.splice(to, 0, item as T)
  return out
}

/**
 * What dropping the card of `rowId` from group index `from` onto group `to` writes: the group value (domain
 * dropOnGroup) when the group changes and — when the view has no sorts — the position: before the card it lands on
 * (`overRowId`; after it when moving down inside the same group), after the group's last card when dropped on the
 * group itself (nothing for an empty group), `null` = first. Null = nothing to write.
 */
export function planKanbanDrop(p: {
  groups: readonly { key: GroupKey; rows: readonly { id: string }[] }[]
  col: DbColumnLike
  hasSorts: boolean
  rowId: string
  from: number
  to: number
  overRowId: string | null
}): PlannedDrop | null {
  const src = p.groups[p.from]
  const dst = p.groups[p.to]
  if (!src || !dst || !src.rows.some((r) => r.id === p.rowId)) return null
  const out: PlannedDrop = {}
  if (p.from !== p.to) out.cells = { [p.col.id]: dropOnGroup(p.col, dst.key) }
  if (!p.hasSorts) {
    const ids = dst.rows.map((r) => r.id)
    let after: string | null | undefined
    if (p.from === p.to) {
      const a = ids.indexOf(p.rowId)
      const b = p.overRowId === null ? -1 : ids.indexOf(p.overRowId)
      if (b < 0 || a === b) return out.cells ? out : null
      const moved = arrayMove(ids, a, b)
      const at = moved.indexOf(p.rowId)
      after = at > 0 ? moved[at - 1]! : null
    } else {
      const rest = ids.filter((id) => id !== p.rowId)
      if (p.overRowId === null) after = rest.length > 0 ? rest[rest.length - 1]! : undefined
      else {
        const at = rest.indexOf(p.overRowId)
        after = at > 0 ? rest[at - 1]! : at === 0 ? null : undefined
      }
    }
    if (after !== undefined) out.move = { afterRowId: after }
  }
  return out.cells || out.move ? out : null
}

/** The value a new card of a group starts with: option id, `true`; none / unchecked → null (no value). */
export function groupValue(key: GroupKey): CellValue | null {
  if (key.kind === 'option') return key.id
  if (key.kind === 'checked') return true
  return null
}

/** Cells of a card created in a group: the values inherited from the view's filters, then the group's value. */
export function newCardCells(key: GroupKey, columnId: string, inherited: Record<string, CellValue>): Record<string, CellValue> {
  const cells: Record<string, CellValue> = { ...inherited }
  const v = groupValue(key)
  if (v === null) delete cells[columnId]
  else cells[columnId] = v
  return cells
}
