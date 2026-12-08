/**
 * Plain-text extraction for `note_pages.content_text` (BR-N1, NOTE-10) plus small walkers over stored content.
 * PURE: no BlockNote / DOM import → runs in route handlers, server actions, scripts and Vitest (node env).
 * Input is UNTRUSTED JSON (client payload or DB row): walk defensively, never throw.
 * Accepts Block[] (editor.document) AND PartialBlock[] (templates / seed data written by hand).
 * Ported from planner-system `src/lib/editor/content-text.ts`.
 */

export type ContentTextOptions = {
  /** Resolve instrument-mention ids to a symbol (optional) so "NVDA" finds pages that mention it. Page mentions
   *  are never indexed (titles go stale on rename). */
  instrumentSymbol?: (id: string) => string | undefined
  /** Hard cap on output length (characters). Default 200_000. */
  maxLength?: number
  /** Max nesting depth walked (children). Default 64 (BlockNote UI can't realistically exceed this). */
  maxDepth?: number
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const str = (x: unknown): string => (typeof x === 'string' ? x : '')

/** One inline container (block content, table cell, link content) → ONE string.
 *  Styled runs are concatenated WITHOUT separators: Thai has no spaces between words, so
 *  "ตัว"+"หนา" must stay "ตัวหนา" for ILIKE '%ตัวหนา%'. */
function inlineText(content: unknown, opts: ContentTextOptions): string {
  if (typeof content === 'string') return content // PartialBlock shorthand
  if (!Array.isArray(content)) return ''
  let run = ''
  for (const ic of content) {
    if (typeof ic === 'string') {
      run += ic // PartialInlineContent shorthand
      continue
    }
    if (!isObj(ic)) continue
    switch (ic.type) {
      case 'text':
        run += str(ic.text)
        break
      case 'link':
        run += inlineText(ic.content, opts) // link text only (href not indexed)
        break
      case 'mention': {
        const p = isObj(ic.props) ? ic.props : {}
        if (p.kind === 'instrument' && opts.instrumentSymbol) {
          const n = opts.instrumentSymbol(str(p.id))
          if (n) run += `@${n}`
        }
        break
      }
      default:
        // unknown/custom inline content with styled content
        run += inlineText(ic.content, opts)
    }
  }
  return run
}

function tableText(content: Obj, out: string[], opts: ContentTextOptions): void {
  const rows = content.rows
  if (!Array.isArray(rows)) return
  for (const row of rows) {
    if (!isObj(row) || !Array.isArray(row.cells)) continue
    for (const cell of row.cells) {
      // cell = { type: "tableCell", props, content: InlineContent[] } | InlineContent[] | string (partial)
      const t =
        isObj(cell) && cell.type === 'tableCell' ? inlineText(cell.content, opts) : inlineText(cell, opts)
      if (t) out.push(t)
    }
  }
}

function blockText(
  block: unknown,
  out: string[],
  opts: Required<Pick<ContentTextOptions, 'maxDepth'>> & ContentTextOptions,
  depth: number,
): void {
  if (!isObj(block) || depth > opts.maxDepth) return
  const content = block.content
  if (isObj(content) && content.type === 'tableContent') tableText(content, out, opts)
  else {
    const t = inlineText(content, opts) // inline | plain (code block) | string | undefined ("none")
    if (t) out.push(t)
  }
  const type = str(block.type)
  const props = isObj(block.props) ? block.props : {}
  if (type === 'image' || type === 'file' || type === 'video' || type === 'audio') {
    if (str(props.name)) out.push(str(props.name)) // "สัญญา.pdf" is searchable
    if (str(props.caption)) out.push(str(props.caption))
  }
  // subpage: its title is indexed on its own row → not duplicated here.
  const children = block.children
  if (Array.isArray(children)) for (const c of children) blockText(c, out, opts, depth + 1)
}

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g

export function extractContentText(doc: unknown, options: ContentTextOptions = {}): string {
  const opts = { maxDepth: 64, ...options }
  const out: string[] = []
  if (Array.isArray(doc)) for (const b of doc) blockText(b, out, opts, 0)
  const text = out.join(' ').normalize('NFC').replace(ZERO_WIDTH, '').replace(/\s+/g, ' ').trim()
  const max = opts.maxLength ?? 200_000
  return text.length > max ? text.slice(0, max) : text
}

/** First ~`max` characters of the body for lists and cards (cut at a word boundary when there is one). */
export function excerptOf(contentText: string, max = 160): string {
  const text = contentText.trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** A ~`radius`-character window around the first match of `query` (search results, NOTE-10); '' when no match. */
export function snippetAround(contentText: string, query: string, radius = 70): string {
  const q = query.trim().toLowerCase()
  if (q === '') return ''
  const at = contentText.toLowerCase().indexOf(q)
  if (at < 0) return ''
  const start = Math.max(0, at - radius)
  const end = Math.min(contentText.length, at + q.length + radius)
  return `${start > 0 ? '…' : ''}${contentText.slice(start, end).trim()}${end < contentText.length ? '…' : ''}`
}

/** Ids referenced by a document (resolving labels in one query). */
export function collectMentionIds(doc: unknown): { instruments: Set<string>; pages: Set<string> } {
  const instruments = new Set<string>()
  const pages = new Set<string>()
  const visitInline = (content: unknown): void => {
    if (!Array.isArray(content)) return
    for (const ic of content) {
      if (!isObj(ic)) continue
      if (ic.type === 'mention' && isObj(ic.props)) {
        const id = str(ic.props.id)
        if (id) (ic.props.kind === 'instrument' ? instruments : pages).add(id)
      } else if (ic.type === 'link') visitInline(ic.content)
    }
  }
  const visitBlock = (b: unknown, depth: number): void => {
    if (!isObj(b) || depth > 64) return
    if (isObj(b.content) && b.content.type === 'tableContent' && Array.isArray(b.content.rows)) {
      for (const r of b.content.rows)
        if (isObj(r) && Array.isArray(r.cells)) for (const c of r.cells) visitInline(isObj(c) ? c.content : c)
    } else visitInline(b.content)
    if (b.type === 'subpage' && isObj(b.props) && str(b.props.pageId)) pages.add(str(b.props.pageId))
    if (Array.isArray(b.children)) for (const c of b.children) visitBlock(c, depth + 1)
  }
  if (Array.isArray(doc)) for (const b of doc) visitBlock(b, 0)
  return { instruments, pages }
}

/**
 * Duplicate (NOTE-01): deep copy of `doc` where every `subpage` block whose `props.pageId` (and every `database`
 * block whose `props.databaseId`, NOTE-17) is a key of `map` gets the mapped id; everything else (mentions included)
 * is untouched. The input is never mutated; non-array → [].
 */
export function remapSubpageIds(doc: unknown, map: ReadonlyMap<string, string>): unknown[] {
  if (!Array.isArray(doc)) return []
  const root = structuredClone(doc) as unknown[]
  const stack: unknown[] = [...root]
  while (stack.length > 0) {
    const b = stack.pop()
    if (!isObj(b)) continue
    if (b.type === 'subpage' && isObj(b.props)) {
      const next = map.get(str(b.props.pageId))
      if (next !== undefined) b.props.pageId = next
    }
    if (b.type === 'database' && isObj(b.props)) {
      const next = map.get(str(b.props.databaseId))
      if (next !== undefined) b.props.databaseId = next
    }
    if (Array.isArray(b.children)) for (const c of b.children) stack.push(c)
  }
  return root
}

/** NOTE-17: ids of the `database` blocks of a document (nested children included). */
export function collectDatabaseIds(doc: unknown): Set<string> {
  const out = new Set<string>()
  const stack: unknown[] = Array.isArray(doc) ? [...doc] : []
  for (let guard = 0; stack.length > 0 && guard < 100_000; guard++) {
    const b = stack.pop()
    if (!isObj(b)) continue
    if (b.type === 'database' && isObj(b.props) && str(b.props.databaseId)) out.add(str(b.props.databaseId))
    if (Array.isArray(b.children)) for (const c of b.children) stack.push(c)
  }
  return out
}

/** Drops block ids (duplicate / templates: BlockNote assigns fresh ones on load). Never mutates the input. */
export function stripBlockIds(doc: unknown): unknown[] {
  if (!Array.isArray(doc)) return []
  const root = structuredClone(doc) as unknown[]
  const stack: unknown[] = [...root]
  while (stack.length > 0) {
    const b = stack.pop()
    if (!isObj(b)) continue
    delete b.id
    if (Array.isArray(b.children)) for (const c of b.children) stack.push(c)
  }
  return root
}
