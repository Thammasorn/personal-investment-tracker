'use client'
/**
 * Sortable page tree (NOTE-01: drag to reorder / nest, ≤ 10 levels). Ported from planner-system
 * `components/tree/SortableTree.tsx`: intent-only onMove (the server makes the order key), an icon + text for an
 * invalid drop, and the vertical-axis modifier only on <DragOverlay> — never on DndContext, where it would zero
 * delta.x and the depth would never change. Mouse: drag the row after 5 px. Touch: long-press, then drag.
 */
import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { getProjection, removeChildrenOf, subtreeHeight, type FlatItem } from '../lib/tree'

export const TREE_INDENT = 16

export type MoveIntent = { id: string; parentId: string | null; afterId: string | null }

export interface TreeRowState {
  depth: number
  /** The dragged row has no valid drop position (depth cap): render an icon + text, not colour only. */
  invalid: boolean
  dragging: boolean
  overlay: boolean
}

export interface SortableTreeProps<T extends FlatItem> {
  /** Visible rows in DFS order (collapsed subtrees removed). */
  items: readonly T[]
  /** Every row (subtree heights of collapsed rows). */
  fullItems: readonly FlatItem[]
  maxDepthIndex: number
  onMove: (m: MoveIntent) => void
  renderRow: (item: T, s: TreeRowState) => ReactNode
}

const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 })

export function SortableTree<T extends FlatItem>({ items, fullItems, maxDepthIndex, onMove, renderRow }: SortableTreeProps<T>) {
  // a stable id: dnd-kit's own counter differs between the server render and hydration (aria-describedby)
  const dndId = useId()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [offsetX, setOffsetX] = useState(0)
  // removeChildrenOf filters, so the objects are still T
  const visible = useMemo(() => (activeId ? (removeChildrenOf(items, [activeId]) as T[]) : [...items]), [items, activeId])
  const projection = activeId && overId ? getProjection(visible, activeId, overId, offsetX, TREE_INDENT, maxDepthIndex, subtreeHeight(fullItems, activeId)) : null
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 6 } }),
  )

  const reset = () => {
    setActiveId(null)
    setOverId(null)
    setOffsetX(0)
  }
  const active = activeId ? items.find((i) => i.id === activeId) : undefined

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={({ active: a }: DragStartEvent) => {
        setActiveId(String(a.id))
        setOverId(String(a.id))
      }}
      onDragMove={({ delta }: DragMoveEvent) => setOffsetX(delta.x)}
      onDragOver={({ over }: DragOverEvent) => setOverId(over ? String(over.id) : null)}
      onDragEnd={({ active: a }: DragEndEvent) => {
        const p = projection
        reset()
        if (!p || !p.valid) return // invalid drop: nothing happens
        const id = String(a.id)
        const item = items.find((i) => i.id === id)
        if (!item) return
        if (item.parentId === p.parentId && currentPrevSibling(fullItems, id) === p.prevSiblingId) return // same place
        onMove({ id, parentId: p.parentId, afterId: p.prevSiblingId })
      }}
      onDragCancel={reset}
    >
      <SortableContext items={visible.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        {visible.map((item) => (
          <SortableRow
            key={item.id}
            item={item}
            depth={item.id === activeId && projection?.valid ? projection.depth : item.depth}
            invalid={item.id === activeId && projection?.valid === false}
            renderRow={renderRow}
          />
        ))}
      </SortableContext>
      <DragOverlay modifiers={[restrictToVerticalAxis]} dropAnimation={null}>
        {active ? renderRow(active, { depth: 0, invalid: false, dragging: true, overlay: true }) : null}
      </DragOverlay>
    </DndContext>
  )
}

/** The previous sibling of `id` in DFS order (null for a first child). */
function currentPrevSibling(items: readonly FlatItem[], id: string): string | null {
  const item = items.find((i) => i.id === id)
  if (!item) return null
  let prev: string | null = null
  for (const i of items) {
    if (i.id === id) return prev
    if (i.parentId === item.parentId) prev = i.id
  }
  return prev
}

function SortableRow<T extends FlatItem>({ item, depth, invalid, renderRow }: { item: T; depth: number; invalid: boolean; renderRow: SortableTreeProps<T>['renderRow'] }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  // dnd-kit's role="button" / tabIndex would turn every row into a second tab stop: the row's own link is the control
  const { role: _role, tabIndex: _tabIndex, ...rest } = attributes
  return (
    <div
      ref={setNodeRef}
      {...rest}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.45 : 1, touchAction: 'manipulation' }}
    >
      {renderRow(item, { depth, invalid, dragging: isDragging, overlay: false })}
    </div>
  )
}
