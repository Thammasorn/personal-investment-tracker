/**
 * BlockNote page content ↔ Markdown (NOTE-09 / NOTE-13 / AI-11). PURE: no BlockNote runtime, no DOM, no IO —
 * runs in route handlers, jobs, seeds and tests. Ported from planner-system `src/lib/mcp/markdown.ts`.
 * Stored content is trusted-ish JSON (walked defensively); input Markdown is UNTRUSTED.
 *
 * Supported subset (both directions): headings 1–3 (#### and deeper → 3), paragraphs (a line break inside a
 * block = a new line), **bold**, *italic* (also __bold__ / _italic_ on input), ~~strike~~, <u>underline</u>,
 * `code`, [links](https://…), bullet (-), numbered (1.), check (- [ ] / - [x]) and toggle (+) list items with
 * nesting by indentation, > quotes, fenced code blocks with a language, GFM pipe tables (an empty header row =
 * a table without a header row), --- dividers, uploaded images `![caption](/api/files/<id>)`, attachments
 * `[📎 name](/api/files/<id>)` and mentions `@[label](mention:page|instrument:<id>)`.
 *
 * Lossy on purpose: a sub-page card renders as a page mention (and comes back as a paragraph with that mention);
 * external images become links (no hot-linking); colours, alignment, empty paragraphs, column widths, merged
 * cells and the numbered-list start number are not kept.
 */

export const NOTE_BLOCK_TYPES = [
  'paragraph',
  'heading',
  'bulletListItem',
  'numberedListItem',
  'checkListItem',
  'toggleListItem',
  'quote',
  'codeBlock',
  'divider',
  'table',
  'image',
  'file',
  'subpage',
  'database',
] as const
export type NoteBlockType = (typeof NOTE_BLOCK_TYPES)[number]

/** A BlockNote block or partial block (string content, no id) as stored in `note_pages.content`. */
export interface NoteBlock {
  id?: string
  type: NoteBlockType
  props?: Record<string, string | number | boolean | null>
  content?: unknown
  children?: NoteBlock[]
}
type BlockInput = NoteBlock

export const MENTION_KINDS = ['page', 'instrument'] as const
export type MentionKind = (typeof MENTION_KINDS)[number]

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/

/**
 * Allowed link targets: http(s), mailto, tel, or a same-origin path ('/x', never '//' or '/\\' which browsers
 * treat as protocol-relative). Leading/trailing whitespace is ignored; control characters anywhere → unsafe.
 */
export function isSafeHref(href: string): boolean {
  if (CONTROL_CHARS.test(href)) return false
  const h = href.trim()
  if (/^(https?:|mailto:|tel:)/i.test(h)) return true
  return h.startsWith('/') && !h.startsWith('//') && !h.startsWith('/\\')
}

/** A same-origin uploaded-file URL as stored in image / file blocks (BR-N2). */
export const FILE_URL_RE = /^\/api\/files\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const str = (x: unknown): string => (typeof x === 'string' ? x : '')

/** Block types this module writes; anything else (a future block type) contributes only its children. */
const KNOWN_TYPES = new Set<string>(NOTE_BLOCK_TYPES)
const LIST_TYPES = new Set(['bulletListItem', 'numberedListItem', 'checkListItem', 'toggleListItem'])
/** Deepest block level the parser creates (PAGE_MAX_NESTING = 20); deeper indentation is flattened. */
const MAX_LEVEL = 19

/** NOTE-17: a database block's data as text, for Markdown export and Claude's read path. */
export interface DatabaseTable {
  title: string
  header: string[]
  rows: string[][]
}

export interface RenderContext {
  /** Visible label of a mention chip / sub-page card: the page title or the instrument symbol. */
  mentionLabel: (kind: MentionKind, id: string) => string
  /** NOTE-17: the data of a `database` block (preloaded by the server); absent → the block is left out. */
  databaseTable?: (id: string) => DatabaseTable | undefined
}

// ── rendering ────────────────────────────────────────────────────────────────────────────────────────────────────

type StyleKey = 'bold' | 'italic' | 'strike' | 'underline'
const STYLE_KEYS: readonly StyleKey[] = ['bold', 'italic', 'strike', 'underline']

interface Seg {
  text: string
  styles: Set<StyleKey>
  code: boolean
}

/** Escapes characters that the inline parser would read as syntax. */
function escapeText(s: string): string {
  return s.replace(/[\\*`[\]~<_]/g, (c) => `\\${c}`)
}

function codeSpan(text: string): string {
  let n = 1
  while (text.includes('`'.repeat(n))) n += 1
  const fence = '`'.repeat(n)
  // the parser strips one space on each side when both are present (CommonMark) → pad to keep them
  const spaced = text.startsWith(' ') && text.endsWith(' ') && text.trim() !== ''
  const pad = text.startsWith('`') || text.endsWith('`') || spaced ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

function open(k: StyleKey): string {
  return k === 'bold' ? '**' : k === 'italic' ? '*' : k === 'strike' ? '~~' : '<u>'
}
function close(k: StyleKey): string {
  return k === 'underline' ? '</u>' : open(k)
}

/** Text runs as segments; adjacent runs with the same styles merge (two code spans side by side would read as one). */
function segsOf(items: readonly unknown[]): Seg[] {
  const out: Seg[] = []
  for (const ic of items) {
    let seg: Seg | null = null
    if (typeof ic === 'string') seg = { text: ic, styles: new Set(), code: false }
    else if (isObj(ic) && ic.type === 'text') {
      const st = isObj(ic.styles) ? ic.styles : {}
      seg = {
        text: str(ic.text),
        styles: new Set(STYLE_KEYS.filter((k) => st[k] === true)),
        code: st.code === true,
      }
    }
    if (!seg || seg.text === '') continue
    const prev = out[out.length - 1]
    const same =
      prev && prev.code === seg.code && STYLE_KEYS.every((k) => prev.styles.has(k) === seg.styles.has(k))
    if (prev && same) prev.text += seg.text
    else out.push(seg)
  }
  return out
}

/** Styled runs with transition-only delimiters (so `***` always means bold+italic toggles). Closes everything at the
 *  end. Whitespace never sits right after an opening delimiter (it moves before it). */
function renderRuns(segs: readonly Seg[], escape: (s: string) => string): string {
  let out = ''
  let active = new Set<StyleKey>()
  const transition = (next: Set<StyleKey>): string => {
    let d = ''
    for (const k of [...STYLE_KEYS].reverse()) if (active.has(k) && !next.has(k)) d += close(k)
    for (const k of STYLE_KEYS) if (!active.has(k) && next.has(k)) d += open(k)
    active = next
    return d
  }
  for (const s of segs) {
    if (s.text === '') continue
    let text = s.text
    const opening = STYLE_KEYS.some((k) => s.styles.has(k) && !active.has(k))
    if (opening && !s.code) {
      const lead = /^\s+/.exec(text)?.[0] ?? ''
      if (lead) {
        out += transition(new Set([...active].filter((k) => s.styles.has(k)))) + escape(lead)
        text = text.slice(lead.length)
      }
    }
    if (text === '') continue
    out += transition(new Set(s.styles))
    out += s.code ? codeSpan(text) : escape(text)
  }
  return out + transition(new Set())
}

function encodeHref(href: string): string {
  return href.trim().replace(/[ ()<>]/g, (c) => encodeURIComponent(c))
}

/** Inline content (string | InlineContent[]) → Markdown on one logical line (may contain "\n"). */
export function renderInline(content: unknown, ctx: RenderContext, escape = escapeText): string {
  if (typeof content === 'string') return escape(content)
  if (!Array.isArray(content)) return ''
  let out = ''
  let pending: unknown[] = []
  const flush = (): void => {
    out += renderRuns(segsOf(pending), escape)
    pending = []
  }
  for (const ic of content) {
    if (typeof ic === 'string' || (isObj(ic) && ic.type === 'text')) {
      pending.push(ic)
      continue
    }
    flush()
    if (!isObj(ic)) continue
    if (ic.type === 'link') {
      const inner =
        typeof ic.content === 'string' ? escape(ic.content) : renderRuns(segsOf(arr(ic.content)), escape)
      out += `[${inner}](${encodeHref(str(ic.href))})`
    } else if (ic.type === 'mention' && isObj(ic.props)) {
      const kind: MentionKind = ic.props.kind === 'instrument' ? 'instrument' : 'page'
      const id = str(ic.props.id)
      out += `@[${escape(ctx.mentionLabel(kind, id))}](mention:${kind}:${id})`
    } else if (Array.isArray(ic.content)) {
      out += renderRuns(segsOf(ic.content), escape) // unknown inline type with styled content: its text
    }
  }
  flush()
  return out
}

const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])

/** Escapes a line start that the block parser would read as a block (heading, list, quote, table, marker…). */
function escapeLineStart(line: string): string {
  return line.replace(/^(\s*)([#>+\-|_])/, '$1\\$2').replace(/^(\s*)(\d{1,9})([.)])/, '$1$2\\$3')
}

function cellInline(cell: unknown, ctx: RenderContext): string {
  const content = isObj(cell) && cell.type === 'tableCell' ? cell.content : cell
  const md = renderInline(content, ctx, (s) => escapeText(s).replace(/\|/g, '\\|'))
  return md.replace(/\n/g, '<br>')
}

function renderTable(block: BlockInput, ctx: RenderContext, pad: string): string[] {
  const c = block.content as Obj
  const rows = arr(c.rows).map((r) => arr(isObj(r) ? r.cells : []).map((cell) => cellInline(cell, ctx)))
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 1)
  const line = (cells: string[]): string =>
    `${pad}| ${Array.from({ length: cols }, (_, i) => cells[i] ?? '').join(' | ')} |`
  const header = c.headerRows === 1 && rows.length > 0 ? rows[0]! : []
  const body = c.headerRows === 1 ? rows.slice(1) : rows
  return [line(header), `${pad}|${' --- |'.repeat(cols)}`, ...body.map(line)]
}

/** NOTE-17: a database as a bold title line and a pipe table (the data lives in tables, not in the block). */
function renderDatabase(b: BlockInput, ctx: RenderContext, pad: string): string[] {
  const t = ctx.databaseTable?.(str(b.props?.databaseId))
  if (!t || t.header.length === 0) return []
  const cell = (s: string): string => escapeText(s).replace(/\|/g, '\\|').replace(/\n/g, '<br>')
  const line = (cells: readonly string[]): string => `${pad}| ${t.header.map((_, i) => cell(cells[i] ?? '')).join(' | ')} |`
  return [...(t.title.trim() ? [`${pad}**${escapeText(t.title.trim())}**`, ''] : []), line(t.header), `${pad}|${' --- |'.repeat(t.header.length)}`, ...t.rows.map(line)]
}

interface RenderState {
  ctx: RenderContext
}

/** image / file / sub-page blocks as one Markdown line ('' = nothing to write, e.g. an empty upload placeholder). */
function mediaLine(b: BlockInput, ctx: RenderContext): string {
  const props = b.props ?? {}
  if (b.type === 'subpage') {
    const id = str(props.pageId)
    return id === '' ? '' : `@[${escapeText(ctx.mentionLabel('page', id))}](mention:page:${id})`
  }
  const url = str(props.url)
  if (url === '') return ''
  const name = str(props.name)
  if (b.type === 'image') return `![${escapeText(str(props.caption) || name)}](${encodeHref(url)})`
  return `[📎 ${escapeText(name || url)}](${encodeHref(url)})`
}

const MEDIA_TYPES = new Set(['image', 'file', 'subpage'])

function renderBlocks(blocks: readonly BlockInput[], pad: string, out: string[], st: RenderState): void {
  let prevList = false
  let num = 0
  for (const b of blocks) {
    const known = KNOWN_TYPES.has(b.type)
    const isList = LIST_TYPES.has(b.type)
    num = b.type === 'numberedListItem' ? num + 1 : 0
    const media = MEDIA_TYPES.has(b.type) ? mediaLine(b, st.ctx) : ''
    const text = known && !MEDIA_TYPES.has(b.type) && b.type !== 'database' ? renderInline(b.content, st.ctx) : ''
    const table = b.type === 'database' ? renderDatabase(b, st.ctx, pad) : []
    if (
      !known ||
      (b.type === 'paragraph' && text.trim() === '') ||
      (MEDIA_TYPES.has(b.type) && media === '') ||
      (b.type === 'database' && table.length === 0)
    ) {
      // unknown types, empty paragraphs and empty upload placeholders carry no Markdown; children stay at this level
      if (b.children?.length) renderBlocks(b.children, pad, out, st)
      continue
    }
    if (out.length > 0 && !(prevList && isList)) out.push('')
    prevList = isList
    let childPad = `${pad}  `
    // leading whitespace would read as nesting → dropped (FR-1806: whitespace-only lines become block breaks)
    const lines = (t: string): string[] => t.split('\n').map((l) => escapeLineStart(l.trimStart()))
    switch (b.type) {
      case 'heading': {
        const level = b.props?.level === 2 ? 2 : b.props?.level === 3 ? 3 : 1
        out.push(`${pad}${'#'.repeat(level)} ${escapeLineStart(text.replace(/\n/g, ' ')).trimStart()}`)
        break
      }
      case 'quote': {
        for (const l of text.split('\n')) out.push(`${pad}> ${l}`.trimEnd())
        break
      }
      case 'codeBlock': {
        const raw =
          typeof b.content === 'string'
            ? b.content
            : segsOf(arr(b.content))
                .map((s) => s.text)
                .join('')
        let fence = '```'
        while (raw.includes(fence)) fence += '`'
        const lang = str(b.props?.language)
        out.push(`${pad}${fence}${lang === 'text' ? '' : lang}`)
        for (const l of raw.split('\n')) out.push(`${pad}${l}`)
        out.push(`${pad}${fence}`)
        break
      }
      case 'divider':
        out.push(`${pad}---`)
        break
      case 'image':
      case 'file':
      case 'subpage':
        out.push(`${pad}${media}`)
        break
      case 'table':
        out.push(...renderTable(b, st.ctx, pad))
        break
      case 'database':
        out.push(...table)
        break
      case 'bulletListItem':
      case 'numberedListItem':
      case 'checkListItem':
      case 'toggleListItem': {
        const marker =
          b.type === 'numberedListItem'
            ? `${num}. `
            : b.type === 'toggleListItem'
              ? '+ '
              : b.type === 'checkListItem'
                ? `- [${b.props?.checked === true ? 'x' : ' '}] `
                : '- '
        const markerWidth = b.type === 'checkListItem' ? 2 : marker.length
        childPad = pad + ' '.repeat(markerWidth)
        const [first = '', ...rest] = lines(text)
        out.push(`${pad}${marker}${first}`.trimEnd())
        for (const l of rest) out.push(`${childPad}${l}`.trimEnd())
        break
      }
      default: {
        for (const l of lines(text)) out.push(`${pad}${l}`.trimEnd())
      }
    }
    if (b.children?.length) {
      const sub: string[] = []
      renderBlocks(b.children, childPad, sub, st)
      if (sub.length > 0) {
        // nested list items stay tight under a list item; any other child needs a blank line (FR-1806 grammar)
        const tight = isList && LIST_TYPES.has(b.children[0]!.type)
        if (!tight) out.push('')
        out.push(...sub)
      }
    }
  }
}

const NO_LABELS: RenderContext = { mentionLabel: (_kind, id) => id }

/** Stored page content → Markdown. Without a context, mentions are labelled with their id. */
export function renderMarkdown(doc: readonly BlockInput[], ctx: RenderContext = NO_LABELS): string {
  const out: string[] = []
  renderBlocks(doc, '', out, { ctx })
  return out.join('\n')
}

// ── parsing ──────────────────────────────────────────────────────────────────────────────────────────────────────

type TextItem = { type: 'text'; text: string; styles: Record<string, boolean> }
type InlineItem =
  | TextItem
  | { type: 'link'; href: string; content: TextItem[] }
  | { type: 'mention'; props: { kind: MentionKind; id: string } }

const ASCII_PUNCT = /[!-/:-@[-`{-~]/
const MENTION_RE = /^@\[((?:\\.|[^\]\\])*)\]\(mention:(page|instrument):([A-Za-z0-9_-]{1,64})\)/

/** Index of the `]` closing the `[` at `start` (escapes and nesting respected), or -1. */
function closingBracket(src: string, start: number): number {
  let depth = 0
  for (let i = start; i < src.length; i += 1) {
    const c = src[i]
    if (c === '\\') i += 1
    else if (c === '[') depth += 1
    else if (c === ']') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/** `(href)` or `(<href>)` at `start` → [href, end index after `)`], else null. An optional "title" is ignored. */
function linkTarget(src: string, start: number): [string, number] | null {
  if (src[start] !== '(') return null
  if (src[start + 1] === '<') {
    const end = src.indexOf('>', start + 2)
    if (end < 0 || src[end + 1] !== ')') return null
    return [src.slice(start + 2, end), end + 2]
  }
  const m = /^\(\s*([^\s()]*)(?:\s+"[^"]*")?\s*\)/.exec(src.slice(start))
  if (!m) return null
  return [m[1]!, start + m[0].length]
}

function decodeHref(href: string): string {
  try {
    return decodeURI(href)
  } catch {
    return href
  }
}

function hasLater(src: string, from: number, delim: string): boolean {
  for (let i = from; i < src.length; i += 1) {
    if (src[i] === '\\') {
      i += 1
      continue
    }
    if (src.startsWith(delim, i)) return true
  }
  return false
}

/** Markdown inline text → BlockNote inline content. `textOnly` (link text) drops mentions/links/equations to text. */
export function parseInline(src: string, textOnly = false): InlineItem[] {
  const out: InlineItem[] = []
  const active: Record<StyleKey, boolean> = { bold: false, italic: false, strike: false, underline: false }
  /** styles opened by an underscore delimiter (they only close on one) */
  const underscore: Record<StyleKey, boolean> = { bold: false, italic: false, strike: false, underline: false }
  let buf = ''
  const pushText = (text: string, extra?: Record<string, boolean>): void => {
    if (text === '') return
    const styles: Record<string, boolean> = {}
    for (const k of STYLE_KEYS) if (active[k]) styles[k] = true
    Object.assign(styles, extra)
    const prev = out[out.length - 1]
    if (prev && prev.type === 'text' && sameStyles(prev.styles, styles)) prev.text += text
    else out.push({ type: 'text', text, styles })
  }
  const flush = (): void => {
    pushText(buf)
    buf = ''
  }
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (c === '\\' && i + 1 < src.length && ASCII_PUNCT.test(src[i + 1]!)) {
      buf += src[i + 1]
      i += 2
      continue
    }
    if (c === '`') {
      let n = 1
      while (src[i + n] === '`') n += 1
      const fence = '`'.repeat(n)
      let end = src.indexOf(fence, i + n)
      while (end >= 0 && src[end + n] === '`') end = src.indexOf(fence, end + n + 1)
      if (end >= 0) {
        let code = src.slice(i + n, end)
        if (code.length > 1 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '')
          code = code.slice(1, -1)
        flush()
        pushText(code, { code: true })
        i = end + n
        continue
      }
      buf += fence
      i += n
      continue
    }
    if (!textOnly && c === '@' && src[i + 1] === '[') {
      const m = MENTION_RE.exec(src.slice(i))
      if (m) {
        flush()
        out.push({ type: 'mention', props: { kind: m[2] as MentionKind, id: m[3]! } })
        i += m[0].length
        continue
      }
    }
    if (c === '[' || (c === '!' && src[i + 1] === '[')) {
      const lb = c === '!' ? i + 1 : i
      const rb = closingBracket(src, lb)
      const target = rb > 0 ? linkTarget(src, rb + 1) : null
      if (target) {
        const label = src.slice(lb + 1, rb)
        const href = decodeHref(target[0])
        const inner = parseInline(label, true).filter((x): x is TextItem => x.type === 'text')
        flush()
        if (!textOnly && href !== '' && isSafeHref(href)) {
          // an inline image ![alt](url) becomes a link (images are blocks; external ones are never hot-linked)
          out.push({ type: 'link', href, content: inner.length > 0 ? inner : [plain(href)] })
        } else {
          for (const t of inner) pushText(t.text, t.styles)
        }
        i = target[1]
        continue
      }
    }
    if (c === '<') {
      const rest = src.slice(i, i + 6).toLowerCase()
      if (rest.startsWith('<u>') || rest.startsWith('</u>')) {
        flush()
        active.underline = rest.startsWith('<u>')
        i += rest.startsWith('<u>') ? 3 : 4
        continue
      }
      const br = /^<br\s*\/?>/i.exec(src.slice(i))
      if (br) {
        buf += '\n'
        i += br[0].length
        continue
      }
      const auto = /^<(https?:\/\/[^\s<>]+)>/i.exec(src.slice(i))
      if (auto && !textOnly) {
        flush()
        out.push({ type: 'link', href: auto[1]!, content: [plain(auto[1]!)] })
        i += auto[0].length
        continue
      }
    }
    if (c === '~' && src[i + 1] === '~') {
      if (
        active.strike ||
        (src[i + 2] !== undefined && !/\s/.test(src[i + 2]!) && hasLater(src, i + 2, '~~'))
      ) {
        flush()
        active.strike = !active.strike
        i += 2
        continue
      }
      buf += '~~'
      i += 2
      continue
    }
    if (c === '*') {
      let n = 0
      while (src[i + n] === '*') n += 1
      const after = src[i + n]
      const canOpen = after !== undefined && !/\s/.test(after)
      let consumed = 0
      let rest = n
      let changed = false
      while (rest > 0) {
        const k: StyleKey = rest >= 2 ? 'bold' : 'italic'
        const d = k === 'bold' ? '**' : '*'
        if (active[k] || (canOpen && hasLater(src, i + n, d))) {
          if (!changed) flush()
          changed = true
          active[k] = !active[k]
        } else {
          buf += d
        }
        consumed += d.length
        rest -= d.length
      }
      i += consumed
      continue
    }
    if (c === '_') {
      // __bold__ / _italic_ (input only; rendering always uses *). Never inside a word: snake_case stays text.
      let n = 0
      while (src[i + n] === '_') n += 1
      const before = i === 0 ? ' ' : src[i - 1]!
      const after = src[i + n]
      const edge = (ch: string | undefined): boolean => ch === undefined || /\s/.test(ch) || ASCII_PUNCT.test(ch)
      if (n <= 2) {
        const k: StyleKey = n === 2 ? 'bold' : 'italic'
        const d = '_'.repeat(n)
        const canOpen = !underscore[k] && !active[k] && edge(before) && after !== undefined && !/\s/.test(after) && hasLater(src, i + n, d)
        const canClose = underscore[k] && !/\s/.test(before) && edge(after)
        if (canOpen || canClose) {
          flush()
          active[k] = canOpen
          underscore[k] = canOpen
          i += n
          continue
        }
      }
      buf += '_'.repeat(n)
      i += n
      continue
    }
    buf += c
    i += 1
  }
  flush()
  return out
}

const plain = (text: string): TextItem => ({ type: 'text', text, styles: {} })

function sameStyles(a: Record<string, boolean>, b: Record<string, boolean>): boolean {
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k])
}

interface Line {
  indent: number
  /** After the indentation, trailing whitespace trimmed (block detection). */
  text: string
  /** After the indentation, untrimmed (code block bodies). */
  rest: string
}

const FENCE_RE = /^(`{3,}|~{3,})\s*([^`\s]*)\s*$/
const COMMENT_RE = /^<!--[^]*-->\s*$/
const HEADING_RE = /^(#{1,6})(?:\s+(.*?))?\s*$/
const DIVIDER_RE = /^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/
const QUOTE_RE = /^>\s?(.*)$/
const LIST_RE = /^([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/
const TABLE_SEP_RE = /^\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/

function toLines(md: string): Line[] {
  return md
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => {
      const lead = /^[ \t]*/.exec(raw)![0]
      const indent = [...lead].reduce((n, ch) => n + (ch === '\t' ? 4 : 1), 0)
      const rest = raw.slice(lead.length)
      return { indent, text: rest.trimEnd(), rest }
    })
}

const blank = (l: Line | undefined): boolean => l !== undefined && l.text === ''

function isTableStart(lines: readonly Line[], i: number): boolean {
  const l = lines[i]
  const next = lines[i + 1]
  return l !== undefined && l.text.startsWith('|') && next !== undefined && TABLE_SEP_RE.test(next.text)
}

function isBlockStart(lines: readonly Line[], i: number): boolean {
  const t = lines[i]!.text
  return (
    FENCE_RE.test(t) ||
    COMMENT_RE.test(t) ||
    HEADING_RE.test(t) ||
    DIVIDER_RE.test(t) ||
    QUOTE_RE.test(t) ||
    LIST_RE.test(t) ||
    isTableStart(lines, i)
  )
}

type ParsedNode = BlockInput
type ParsedBlock = BlockInput

const LINK_LINE_RE = /^(!?)\[((?:\\.|[^\]\\])*)\]\((\/api\/files\/[0-9a-f-]{36})\)$/

/** A line that is exactly one uploaded image / attachment link → its block (null otherwise). */
function mediaBlock(line: string): ParsedBlock | null {
  const m = LINK_LINE_RE.exec(line)
  if (!m || !FILE_URL_RE.test(m[3]!)) return null
  const label = parseInline(m[2]!, true)
    .map((x) => (x.type === 'text' ? x.text : ''))
    .join('')
  if (m[1] === '!') return { type: 'image', props: { url: m[3]!, name: label, caption: label } }
  if (!label.startsWith('📎')) return null
  return { type: 'file', props: { url: m[3]!, name: label.replace(/^📎\s*/, '') } }
}

function splitCells(text: string): string[] {
  let t = text.trim()
  if (t.startsWith('|')) t = t.slice(1)
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < t.length; i += 1) {
    if (t[i] === '\\' && t[i + 1] === '|') {
      cur += '|'
      i += 1
    } else if (t[i] === '|') {
      cells.push(cur.trim())
      cur = ''
    } else cur += t[i]
  }
  cells.push(cur.trim())
  return cells
}

const TABLE_MAX_COLS = 100
const TABLE_MAX_ROWS = 1000

function tableBlock(rows: string[][]): ParsedBlock {
  const header = rows[0] ?? []
  const headerless = header.every((c) => c === '')
  const all = (headerless ? rows.slice(1) : rows).slice(0, TABLE_MAX_ROWS)
  const cols = Math.min(
    TABLE_MAX_COLS,
    rows.reduce((m, r) => Math.max(m, r.length), 1),
  )
  return {
    type: 'table',
    content: {
      type: 'tableContent',
      ...(headerless ? {} : { headerRows: 1 }),
      rows: all.map((r) => ({
        cells: Array.from({ length: cols }, (_, i) => ({
          type: 'tableCell',
          content: parseInline(r[i] ?? ''),
        })),
      })),
    },
  }
}

function dedent(lines: readonly Line[]): Line[] {
  const min = lines.reduce((m, l) => (blank(l) ? m : Math.min(m, l.indent)), Number.MAX_SAFE_INTEGER)
  return lines.map((l) => (blank(l) ? l : { ...l, indent: l.indent - min }))
}

function textBlock(type: BlockInput['type'], text: string, props?: BlockInput['props']): ParsedBlock {
  return { type, ...(props ? { props } : {}), content: parseInline(text) }
}

/** Parses the lines of one indentation region into sibling nodes. */
function parseRegion(lines: readonly Line[], level: number): ParsedNode[] {
  const out: ParsedNode[] = []
  let i = 0
  while (i < lines.length) {
    const L = lines[i]!
    if (blank(L)) {
      i += 1
      continue
    }
    const base = L.indent
    const t = L.text
    if (COMMENT_RE.test(t)) {
      i += 1 // HTML comments carry no content
      continue
    }
    let node: ParsedNode
    let next = i + 1
    let isList = false
    let m: RegExpExecArray | null
    if ((m = FENCE_RE.exec(t))) {
      const ch = m[1]![0]!
      const len = m[1]!.length
      const body: string[] = []
      while (next < lines.length) {
        const c = lines[next]!
        const close = new RegExp(`^\\${ch}{${len},}\\s*$`)
        if (close.test(c.text)) {
          next += 1
          break
        }
        body.push(blank(c) ? '' : ' '.repeat(Math.max(0, c.indent - base)) + c.rest)
        next += 1
      }
      node = { type: 'codeBlock', ...(m[2] ? { props: { language: m[2] } } : {}), content: body.join('\n') }
    } else if ((m = HEADING_RE.exec(t))) {
      node = textBlock('heading', m[2] ?? '', { level: Math.min(3, m[1]!.length) })
    } else if (DIVIDER_RE.test(t)) {
      node = { type: 'divider' }
    } else if (isTableStart(lines, i)) {
      const rows = [splitCells(t)]
      next = i + 2
      while (next < lines.length && lines[next]!.text.startsWith('|'))
        rows.push(splitCells(lines[next++]!.text))
      node = tableBlock(rows)
    } else if (QUOTE_RE.test(t)) {
      const body: string[] = []
      next = i
      while (next < lines.length && (m = QUOTE_RE.exec(lines[next]!.text))) {
        body.push(m[1]!)
        next += 1
      }
      node = textBlock('quote', body.join('\n'))
    } else if ((m = LIST_RE.exec(t))) {
      isList = true
      const marker = m[1]!
      let first = m[2] ?? ''
      let type: BlockInput['type'] = /\d/.test(marker) ? 'numberedListItem' : 'bulletListItem'
      let props: BlockInput['props'] | undefined
      if (marker === '+') type = 'toggleListItem'
      else if (type === 'bulletListItem') {
        const cm = /^\[([ xX])\](?:\s+|$)(.*)$/.exec(first)
        if (cm) {
          type = 'checkListItem'
          props = { checked: cm[1] !== ' ' }
          first = cm[2]!
        }
      }
      const body = [first]
      // continuation: the following non-blank lines that do not start a block (indented or lazy)
      while (next < lines.length && !blank(lines[next]) && !isBlockStart(lines, next))
        body.push(lines[next++]!.text)
      node = textBlock(type, body.join('\n'), props)
    } else {
      const body = [t]
      while (next < lines.length && !blank(lines[next]) && !isBlockStart(lines, next))
        body.push(lines[next++]!.text)
      node = (body.length === 1 ? mediaBlock(t) : null) ?? textBlock('paragraph', body.join('\n'))
    }
    // children: lines indented deeper than this block — right away for list items, after a blank line otherwise
    let end = next
    let sawBlank = false
    let lastChild = -1
    while (end < lines.length) {
      const c = lines[end]!
      if (blank(c)) sawBlank = true
      else if (c.indent > base && (isList || sawBlank)) lastChild = end
      else break
      end += 1
    }
    let children: ParsedNode[] = []
    if (lastChild >= 0) {
      children = parseRegion(dedent(lines.slice(next, lastChild + 1)), level + 1)
      next = lastChild + 1
    }
    if (level >= MAX_LEVEL) {
      out.push(node, ...children) // too deep → flattened
    } else {
      if (children.length > 0) node.children = children
      out.push(node)
    }
    i = next
  }
  return out
}

/** Markdown → BlockNote partial blocks (no ids; BlockNote assigns them on first load). */
export function parseMarkdown(md: string): NoteBlock[] {
  return parseRegion(toLines(md), 0)
}

/** Plain text of an inline-content value (title extraction). */
function plainText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((ic) => (typeof ic === 'string' ? ic : isObj(ic) ? (ic.type === 'link' ? plainText(ic.content) : str(ic.text)) : ''))
    .join('')
}

/**
 * Import helper (NOTE-13): when the document starts with a level-1 heading, that heading is the page title and is
 * removed from the body. Otherwise the title is '' and the body is unchanged.
 */
export function splitTitle(blocks: readonly NoteBlock[]): { title: string; body: NoteBlock[] } {
  const first = blocks[0]
  if (first && first.type === 'heading' && (first.props?.level ?? 1) === 1 && !first.children?.length) {
    const title = plainText(first.content).replace(/\s+/g, ' ').trim()
    if (title !== '') return { title, body: blocks.slice(1) }
  }
  return { title: '', body: [...blocks] }
}
