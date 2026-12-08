/**
 * Pure helpers for the sortable page tree (NOTE-01: nested ≤ 10 levels, drag to reorder / nest).
 * Ported from planner-system `src/lib/tree/{projection,ops}.ts` (adapted from dnd-kit's SortableTree example) with:
 *  - a depth cap that accounts for the height of the dragged subtree
 *  - an explicit "invalid" result when no depth satisfies both the cap and the neighbour constraints
 *  - sibling lookup that skips deeper rows (needed to compute the fractional-index position)
 * Order keys are compared in byte order with < / > only (fractional-indexing keys are base-62).
 */

/** NOTE-01: depth index 0..9 (ten levels). */
export const PAGE_MAX_DEPTH_INDEX = 9

export type FlatItem = { id: string; parentId: string | null; depth: number; position: string }
export type Projection =
  | {
      valid: true
      depth: number
      parentId: string | null
      prevSiblingId: string | null
      nextSiblingId: string | null
    }
  | { valid: false }

function arrayMove<T>(arr: readonly T[], from: number, to: number): T[] {
  const copy = [...arr]
  const [item] = copy.splice(from, 1)
  if (item !== undefined) copy.splice(to, 0, item)
  return copy
}

/** Height of the subtree rooted at index `start` (0 = leaf). `items` must be in DFS order. */
export function subtreeHeight(items: readonly FlatItem[], id: string): number {
  const start = items.findIndex((i) => i.id === id)
  const root = items[start]
  if (!root) return 0
  let h = 0
  for (let k = start + 1; k < items.length; k++) {
    const it = items[k]
    if (!it || it.depth <= root.depth) break
    h = Math.max(h, it.depth - root.depth)
  }
  return h
}

/** Remove descendants of `ids` (the dragged item's children travel with it and are hidden while dragging). */
export function removeChildrenOf(items: readonly FlatItem[], ids: readonly string[]): FlatItem[] {
  const excluded = new Set(ids)
  return items.filter((i) => {
    if (i.parentId !== null && excluded.has(i.parentId)) {
      excluded.add(i.id)
      return false
    }
    return true
  })
}

/**
 * @param visible        flattened rows WITHOUT the active item's descendants (see removeChildrenOf)
 * @param activeHeight   subtreeHeight(fullItems, activeId) computed on the FULL list
 * @param maxDepthIndex  deepest allowed depth: tasks 2 (3 levels), pages 9 (10 levels)
 */
export function getProjection(
  visible: readonly FlatItem[],
  activeId: string,
  overId: string,
  dragOffsetX: number,
  indent: number,
  maxDepthIndex: number,
  activeHeight: number,
): Projection {
  const activeIndex = visible.findIndex((i) => i.id === activeId)
  const overIndex = visible.findIndex((i) => i.id === overId)
  const active = visible[activeIndex]
  if (!active || overIndex < 0) return { valid: false }
  const moved = arrayMove(visible, activeIndex, overIndex)
  const prev = moved[overIndex - 1]
  const next = moved[overIndex + 1]
  const projected = active.depth + Math.round(dragOffsetX / indent)
  const maxDepth = Math.min(prev ? prev.depth + 1 : 0, maxDepthIndex - activeHeight)
  const minDepth = next ? next.depth : 0 // shallower than `next` would adopt it as a child
  if (maxDepth < minDepth) return { valid: false }
  const depth = Math.min(Math.max(projected, minDepth), maxDepth)

  let parentId: string | null = null
  let prevSiblingId: string | null = null
  for (let k = overIndex - 1; k >= 0; k--) {
    const it = moved[k]
    if (!it) break
    if (it.depth === depth) {
      prevSiblingId = it.id
      parentId = it.parentId
      break
    }
    if (it.depth < depth) {
      parentId = it.id // first shallower row above is the parent
      break
    }
  }
  let nextSiblingId: string | null = null
  for (let k = overIndex + 1; k < moved.length; k++) {
    const it = moved[k]
    if (!it || it.depth < depth) break
    if (it.depth === depth) {
      nextSiblingId = it.id
      break
    }
  }
  return { valid: true, depth, parentId, prevSiblingId, nextSiblingId }
}
/** `afterId` null = first child of `parentId` (null = root level). */
export type Placement = { parentId: string | null; afterId: string | null }

export function compareKeys(a: string, b: string): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0
}

/** DFS order with depths; siblings by (position, id) in byte order. Orphans (parent missing) and their subtrees are dropped. */
export function flattenTree<T extends { id: string; parentId: string | null; position: string }>(
  nodes: readonly T[],
): (T & { depth: number })[] {
  const byParent = new Map<string | null, T[]>()
  for (const n of nodes) {
    const list = byParent.get(n.parentId)
    if (list) list.push(n)
    else byParent.set(n.parentId, [n])
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => compareKeys(a.position, b.position) || compareKeys(a.id, b.id))
  }
  const out: (T & { depth: number })[] = []
  const visit = (parentId: string | null, depth: number) => {
    for (const n of byParent.get(parentId) ?? []) {
      out.push({ ...n, depth })
      visit(n.id, depth + 1)
    }
  }
  visit(null, 0)
  return out
}

/** Direct children of `parentId` (null = roots), in list order. */
export function childrenOf(items: readonly FlatItem[], parentId: string | null): FlatItem[] {
  return items.filter((i) => i.parentId === parentId)
}

/** Index range [start, end) of the row and its descendants (contiguous in DFS order); null when unknown. */
function blockOf(
  items: readonly FlatItem[],
  id: string,
): { start: number; end: number; root: FlatItem } | null {
  const start = items.findIndex((i) => i.id === id)
  const root = items[start]
  if (!root) return null
  let end = start + 1
  while (end < items.length && (items[end] as FlatItem).depth > root.depth) end++
  return { start, end, root }
}

/** Ids of every descendant of `id`, in DFS order. */
export function descendantIds(items: readonly FlatItem[], id: string): string[] {
  const b = blockOf(items, id)
  return b ? items.slice(b.start + 1, b.end).map((i) => i.id) : []
}

/** BR-30: a subtree of height `height` fits at `newDepth`. */
export function fitsDepth(newDepth: number, height: number, maxDepthIndex: number): boolean {
  return newDepth + height <= maxDepthIndex
}

function siblingsAround(items: readonly FlatItem[], id: string) {
  const item = items.find((i) => i.id === id)
  if (!item) return null
  const siblings = childrenOf(items, item.parentId)
  const k = siblings.findIndex((s) => s.id === id)
  return {
    item,
    prev: siblings[k - 1] ?? null,
    prev2: siblings[k - 2] ?? null,
    next: siblings[k + 1] ?? null,
  }
}

/** Tab: the previous sibling becomes the parent, appended after its last child; null when no previous sibling or too deep. */
export function indentTarget(
  items: readonly FlatItem[],
  id: string,
  maxDepthIndex: number,
): Placement | null {
  const s = siblingsAround(items, id)
  if (!s?.prev) return null
  if (!fitsDepth(s.prev.depth + 1, subtreeHeight(items, id), maxDepthIndex)) return null
  const kids = childrenOf(items, s.prev.id)
  return { parentId: s.prev.id, afterId: kids[kids.length - 1]?.id ?? null }
}

/** Shift+Tab: into the grandparent, right after the old parent; null at the root. */
export function outdentTarget(items: readonly FlatItem[], id: string): Placement | null {
  const item = items.find((i) => i.id === id)
  if (!item || item.parentId === null) return null
  const parent = items.find((i) => i.id === item.parentId)
  if (!parent) return null
  return { parentId: parent.parentId, afterId: parent.id }
}

/** Swap with the previous sibling; null for a first child. */
export function moveUpTarget(items: readonly FlatItem[], id: string): Placement | null {
  const s = siblingsAround(items, id)
  if (!s?.prev) return null
  return { parentId: s.item.parentId, afterId: s.prev2?.id ?? null }
}

/** Place after the next sibling; null for a last child. */
export function moveDownTarget(items: readonly FlatItem[], id: string): Placement | null {
  const s = siblingsAround(items, id)
  if (!s?.next) return null
  return { parentId: s.item.parentId, afterId: s.next.id }
}

/** Where the row is now (for undo). RangeError for an unknown id. */
export function currentPlacement(items: readonly FlatItem[], id: string): Placement {
  const s = siblingsAround(items, id)
  if (!s) throw new RangeError(`unknown tree item ${id}`)
  return { parentId: s.item.parentId, afterId: s.prev?.id ?? null }
}

/**
 * Optimistic move: re-parent the subtree of `id` to `to`, give the root `provisionalPosition`, recompute depths and
 * return the new DFS list. RangeError when the id, the parent or `afterId` is not valid for this list.
 */
export function applyPlacement(
  items: readonly FlatItem[],
  id: string,
  to: Placement,
  provisionalPosition: string,
): FlatItem[] {
  const b = blockOf(items, id)
  if (!b) throw new RangeError(`unknown tree item ${id}`)
  const rest = [...items.slice(0, b.start), ...items.slice(b.end)]
  let parentDepth = -1
  let insertAt = 0
  if (to.parentId !== null) {
    const pi = rest.findIndex((i) => i.id === to.parentId)
    if (pi < 0) throw new RangeError(`parent ${to.parentId} is unknown or inside the moved subtree`)
    parentDepth = (rest[pi] as FlatItem).depth
    insertAt = pi + 1
  }
  if (to.afterId !== null) {
    const after = blockOf(rest, to.afterId)
    if (!after || after.root.parentId !== to.parentId) {
      throw new RangeError(`${to.afterId} is not a child of ${String(to.parentId)}`)
    }
    insertAt = after.end
  }
  const delta = parentDepth + 1 - b.root.depth
  const moved = items
    .slice(b.start, b.end)
    .map((i, k) =>
      k === 0
        ? { ...i, parentId: to.parentId, position: provisionalPosition, depth: i.depth + delta }
        : { ...i, depth: i.depth + delta },
    )
  return [...rest.slice(0, insertAt), ...moved, ...rest.slice(insertAt)]
}

/** Last child of `parentId` (null = end of the root level), not counting `id` itself — where "move to…" drops a row. */
export function appendPlacement(items: readonly FlatItem[], id: string, parentId: string | null): Placement {
  const kids = childrenOf(items, parentId).filter((k) => k.id !== id)
  return { parentId, afterId: kids[kids.length - 1]?.id ?? null }
}

/**
 * NOTE-18: the folders `id` can be moved into — never itself or a folder inside it (cycle), and only where the
 * whole subtree still fits the depth cap. The folder it is already in stays in the list (shown as "here").
 */
export function folderTargets<T extends FlatItem & { folder: boolean }>(items: readonly T[], id: string, maxDepthIndex: number): T[] {
  const inside = new Set([id, ...descendantIds(items, id)])
  const height = subtreeHeight(items, id)
  return items.filter((i) => i.folder && !inside.has(i.id) && fitsDepth(i.depth + 1, height, maxDepthIndex))
}
