/**
 * Numbered-list markers by nesting level: 1. → a. → i. → 1. … (decoration only; nothing is stored).
 * Core prints `attr(data-index) "."`, which CSS cannot restyle — this plugin adds `data-marker`, which
 * editor-theme.css prints instead. Ported from planner-system `src/lib/editor/list-marker.ts` (BlockNote 0.55).
 */
import { createExtension } from '@blocknote/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const NUMBERED = 'numberedListItem'

/** 1 → a … 26 → z, 27 → aa (bijective base 26, like CSS `lower-alpha`). */
export function toAlpha(n: number): string {
  let out = ''
  let rest = n
  while (rest > 0) {
    const r = (rest - 1) % 26
    out = String.fromCharCode(97 + r) + out
    rest = (rest - 1 - r) / 26
  }
  return out
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
]

/** Lowercase Roman numeral for 1–3999; plain digits outside that range (like CSS `lower-roman`). */
export function toRoman(n: number): string {
  if (n < 1 || n > 3999) return String(n)
  let out = ''
  let rest = n
  for (const [value, glyph] of ROMAN) {
    while (rest >= value) {
      out += glyph
      rest -= value
    }
  }
  return out
}

/** The marker text (without the dot) for the `index`-th item at nesting `depth` (0 = outermost list). */
export function listMarker(index: number, depth: number): string {
  if (index < 1) return String(index) // start: 0 or negative: nothing sensible to letter
  switch (depth % 3) {
    case 1:
      return toAlpha(index)
    case 2:
      return toRoman(index)
    default:
      return String(index)
  }
}

function numberedStart(container: PMNode): number {
  const start: unknown = container.firstChild?.attrs['start']
  return typeof start === 'number' && start !== 0 ? start : 1 // core: `start || 1`
}

/** Builds one node decoration per numbered item, on its block content (the node core's `data-index` sits on). */
export function buildMarkerDecorations(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = []

  // `group` is a blockGroup (or the doc's top-level group); `groupPos` is the position of its first child.
  const walkGroup = (group: PMNode, groupPos: number, depth: number): void => {
    let pos = groupPos
    let prev: number | null = null
    group.forEach((container) => {
      const content = container.firstChild
      const isNumbered = container.type.name === 'blockContainer' && content?.type.name === NUMBERED
      let childDepth = depth
      if (isNumbered && content) {
        const index: number = prev === null ? numberedStart(container) : prev + 1
        prev = index
        decorations.push(
          Decoration.node(pos + 1, pos + 1 + content.nodeSize, { 'data-marker': listMarker(index, depth) }),
        )
        childDepth = depth + 1
      } else {
        prev = null
      }
      // nested blockGroup (the container's last child, after its content)
      let inner = pos + 1
      container.forEach((child) => {
        if (child.type.name === 'blockGroup') walkGroup(child, inner + 1, childDepth)
        inner += child.nodeSize
      })
      pos += container.nodeSize
    })
  }

  // doc > blockGroup > blockContainer… (BlockNote's top level)
  let pos = 0
  doc.forEach((child) => {
    if (child.type.name === 'blockGroup') walkGroup(child, pos + 1, 0)
    pos += child.nodeSize
  })
  return decorations.length === 0 ? DecorationSet.empty : DecorationSet.create(doc, decorations)
}

const markersKey = new PluginKey<DecorationSet>('numbered-list-markers')

export function numberedListMarkersPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: markersKey,
    state: {
      init: (_config, state) => buildMarkerDecorations(state.doc),
      // selection-only transactions can't change numbering
      apply: (tr, previous) => (tr.docChanged ? buildMarkerDecorations(tr.doc) : previous),
    },
    props: {
      decorations(state) {
        return markersKey.getState(state) ?? DecorationSet.empty
      },
    },
  })
}

/** Register with `extensions: [numberedListMarkers]` on the editor (PageEditor). */
export const numberedListMarkers = createExtension({
  key: 'numberedListMarkers',
  prosemirrorPlugins: [numberedListMarkersPlugin()],
})
