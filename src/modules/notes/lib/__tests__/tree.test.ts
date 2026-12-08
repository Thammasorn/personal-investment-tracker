// NOTE-01: page tree operations — flatten, depth cap (10 levels), drag projection, keyboard moves, placement.
import { describe, expect, it } from 'vitest'
import {
  PAGE_MAX_DEPTH_INDEX,
  appendPlacement,
  applyPlacement,
  childrenOf,
  compareKeys,
  currentPlacement,
  descendantIds,
  fitsDepth,
  flattenTree,
  folderTargets,
  getProjection,
  indentTarget,
  moveDownTarget,
  moveUpTarget,
  outdentTarget,
  removeChildrenOf,
  subtreeHeight,
  type FlatItem,
} from '../tree'

const n = (id: string, parentId: string | null, position: string) => ({ id, parentId, position })
// a ─ a1 ─ a1x        b        c ─ c1
//   └ a2
const NODES = [n('c1', 'c', 'a0'), n('c', null, 'a2'), n('a2', 'a', 'a1'), n('a', null, 'a0'), n('a1x', 'a1', 'a0'), n('b', null, 'a1'), n('a1', 'a', 'a0')]
const flat = (): FlatItem[] => flattenTree(NODES)
const ids = (items: readonly FlatItem[]) => items.map((i) => `${'·'.repeat(i.depth)}${i.id}`)

describe('flattenTree', () => {
  it('NOTE-01: DFS order with depths, siblings by (position, id) in byte order, orphans dropped', () => {
    expect(ids(flat())).toEqual(['a', '·a1', '··a1x', '·a2', 'b', 'c', '·c1'])
    expect(flattenTree([...NODES, n('orphan', 'missing', 'a0')])).toHaveLength(7)
    // fractional-indexing keys are base-62: 'Zz' < 'a0' in byte order (a locale compare would flip them)
    expect(compareKeys('Zz', 'a0')).toBe(-1)
    expect(compareKeys('a0', 'a0')).toBe(0)
    expect(ids(flattenTree([n('x', null, 'a0'), n('y', null, 'Zz')]))).toEqual(['y', 'x'])
  })

  it('subtree helpers', () => {
    const f = flat()
    expect(subtreeHeight(f, 'a')).toBe(2)
    expect(subtreeHeight(f, 'b')).toBe(0)
    expect(subtreeHeight(f, 'nope')).toBe(0)
    expect(descendantIds(f, 'a')).toEqual(['a1', 'a1x', 'a2'])
    expect(descendantIds(f, 'nope')).toEqual([])
    expect(childrenOf(f, null).map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(ids(removeChildrenOf(f, ['a']))).toEqual(['a', 'b', 'c', '·c1'])
    expect(fitsDepth(8, 1, PAGE_MAX_DEPTH_INDEX)).toBe(true)
    expect(fitsDepth(9, 1, PAGE_MAX_DEPTH_INDEX)).toBe(false)
  })
})

describe('keyboard moves', () => {
  it('NOTE-01: indent / outdent / up / down targets', () => {
    const f = flat()
    expect(indentTarget(f, 'b', PAGE_MAX_DEPTH_INDEX)).toEqual({ parentId: 'a', afterId: 'a2' })
    expect(indentTarget(f, 'a', PAGE_MAX_DEPTH_INDEX)).toBeNull() // no previous sibling
    expect(indentTarget(f, 'c', 1)).toBeNull() // c has a child: would reach depth 2 > cap 1
    expect(outdentTarget(f, 'a1x')).toEqual({ parentId: 'a', afterId: 'a1' })
    expect(outdentTarget(f, 'a')).toBeNull()
    expect(moveUpTarget(f, 'c')).toEqual({ parentId: null, afterId: 'a' })
    expect(moveUpTarget(f, 'b')).toEqual({ parentId: null, afterId: null })
    expect(moveUpTarget(f, 'a')).toBeNull()
    expect(moveDownTarget(f, 'a')).toEqual({ parentId: null, afterId: 'b' })
    expect(moveDownTarget(f, 'c')).toBeNull()
    expect(currentPlacement(f, 'a2')).toEqual({ parentId: 'a', afterId: 'a1' })
    expect(() => currentPlacement(f, 'nope')).toThrow(RangeError)
  })

  it('applyPlacement moves the whole subtree and recomputes depths', () => {
    const moved = applyPlacement(flat(), 'a', { parentId: 'c', afterId: 'c1' }, 'a1')
    expect(ids(moved)).toEqual(['b', 'c', '·c1', '·a', '··a1', '···a1x', '··a2'])
    expect(ids(applyPlacement(flat(), 'c1', { parentId: null, afterId: null }, 'Zz'))[0]).toBe('c1')
    expect(() => applyPlacement(flat(), 'a', { parentId: 'a1', afterId: null }, 'a0')).toThrow(RangeError) // into itself
    expect(() => applyPlacement(flat(), 'b', { parentId: null, afterId: 'a1' }, 'a0')).toThrow(RangeError)
    expect(() => applyPlacement(flat(), 'nope', { parentId: null, afterId: null }, 'a0')).toThrow(RangeError)
  })
})

describe('getProjection (drag and drop)', () => {
  const INDENT = 20
  it('NOTE-01: dragging right nests under the row above; left un-nests', () => {
    const visible = removeChildrenOf(flat(), ['b'])
    const nest = getProjection(visible, 'b', 'b', INDENT, INDENT, PAGE_MAX_DEPTH_INDEX, 0)
    expect(nest).toEqual({ valid: true, depth: 1, parentId: 'a', prevSiblingId: 'a2', nextSiblingId: null })
    const stay = getProjection(visible, 'b', 'b', 0, INDENT, PAGE_MAX_DEPTH_INDEX, 0)
    expect(stay).toEqual({ valid: true, depth: 0, parentId: null, prevSiblingId: 'a', nextSiblingId: 'c' })
    const far = getProjection(visible, 'b', 'b', 10 * INDENT, INDENT, PAGE_MAX_DEPTH_INDEX, 0)
    expect(far).toMatchObject({ valid: true, depth: 2, parentId: 'a2' }) // clamped to one deeper than the row above
  })

  it('reorders among siblings when dropped over another row', () => {
    const visible = removeChildrenOf(flat(), ['c'])
    const p = getProjection(visible, 'c', 'a', 0, INDENT, PAGE_MAX_DEPTH_INDEX, 1)
    expect(p).toEqual({ valid: true, depth: 0, parentId: null, prevSiblingId: null, nextSiblingId: 'a' })
  })

  it('NOTE-01: a drop that would exceed 10 levels is invalid', () => {
    // a chain 0..9 deep, plus a root page "x" with one child: x cannot go under the row at depth 8
    const chain: FlatItem[] = Array.from({ length: 9 }, (_, i) => ({ id: `d${i}`, parentId: i === 0 ? null : `d${i - 1}`, depth: i, position: 'a0' }))
    const full: FlatItem[] = [...chain, { id: 'x', parentId: null, depth: 0, position: 'a1' }, { id: 'x1', parentId: 'x', depth: 1, position: 'a0' }]
    const visible = removeChildrenOf(full, ['x'])
    const deep = getProjection(visible, 'x', 'x', 9 * INDENT, INDENT, PAGE_MAX_DEPTH_INDEX, subtreeHeight(full, 'x'))
    expect(deep).toMatchObject({ valid: true, depth: 8 }) // capped: 8 + height 1 = 9
    const tooTall = getProjection(visible, 'x', 'd8', 0, INDENT, 3, 1)
    expect(tooTall).toEqual({ valid: false })
    expect(getProjection(visible, 'nope', 'x', 0, INDENT, 9, 0)).toEqual({ valid: false })
  })
})

describe('folders', () => {
  // docs ─ deep ─ leaf      page      empty      (docs, deep and empty are folders)
  const tree = () =>
    flattenTree([n('docs', null, 'a0'), n('deep', 'docs', 'a0'), n('leaf', 'deep', 'a0'), n('page', null, 'a1'), n('empty', null, 'a2')]).map((i) => ({
      ...i,
      folder: ['docs', 'deep', 'empty'].includes(i.id),
    }))
  const targets = (id: string, max = PAGE_MAX_DEPTH_INDEX) => folderTargets(tree(), id, max).map((i) => i.id)

  it('NOTE-18: a page can go into any folder; pages are never targets', () => {
    expect(targets('page')).toEqual(['docs', 'deep', 'empty'])
    expect(targets('leaf')).toEqual(['docs', 'deep', 'empty']) // the folder it is already in stays listed
  })

  it('NOTE-18: a folder cannot go into itself or a folder inside it, and the subtree must fit the depth cap', () => {
    expect(targets('docs')).toEqual(['empty'])
    expect(targets('deep')).toEqual(['docs', 'empty'])
    expect(targets('docs', 2)).toEqual([]) // docs is 2 levels tall: under `empty` it would reach depth 3
    expect(targets('page', 1)).toEqual(['docs', 'empty']) // `deep` is already at the last level
  })

  it('NOTE-18: "move to" appends after the last child, ignoring the moved row itself', () => {
    expect(appendPlacement(tree(), 'page', 'docs')).toEqual({ parentId: 'docs', afterId: 'deep' })
    expect(appendPlacement(tree(), 'page', 'empty')).toEqual({ parentId: 'empty', afterId: null })
    expect(appendPlacement(tree(), 'leaf', null)).toEqual({ parentId: null, afterId: 'empty' })
    expect(appendPlacement(tree(), 'empty', null)).toEqual({ parentId: null, afterId: 'page' })
    expect(appendPlacement(tree(), 'leaf', 'deep')).toEqual({ parentId: 'deep', afterId: null })
  })
})
