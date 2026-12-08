'use client'
/** Row checkboxes of the table (NOTE-17): toggle one, Shift = the range from the last toggled row, select all, and
 * pruning when rows disappear (deleted / filtered out). */
import { useCallback, useMemo, useRef, useState } from 'react'
import { toggleSelection } from './keyboard'

export interface RowSelection {
  selected: ReadonlySet<string>
  isSelected: (id: string) => boolean
  /** Toggles `id`; with `range` selects every row between the anchor and `id` (inclusive). */
  toggle: (id: string, range: boolean) => void
  setAll: (on: boolean) => void
  clear: () => void
  allSelected: boolean
  someSelected: boolean
}

export function useRowSelection(order: readonly string[]): RowSelection {
  const [raw, setRaw] = useState<ReadonlySet<string>>(() => new Set())
  const anchor = useRef<string | null>(null)
  const selected = useMemo(() => {
    const live = new Set(order)
    const next = new Set([...raw].filter((id) => live.has(id)))
    return next.size === raw.size ? raw : next
  }, [raw, order])

  const toggle = useCallback(
    (id: string, range: boolean) => {
      const a = anchor.current // read now: the updater runs later, after the anchor moved
      setRaw((prev) => toggleSelection(prev, order, a, id, range))
      anchor.current = id
    },
    [order],
  )
  const setAll = useCallback((on: boolean) => setRaw(on ? new Set(order) : new Set()), [order])
  const clear = useCallback(() => setRaw(new Set()), [])
  return {
    selected,
    isSelected: (id) => selected.has(id),
    toggle,
    setAll,
    clear,
    allSelected: order.length > 0 && selected.size === order.length,
    someSelected: selected.size > 0 && selected.size < order.length,
  }
}
