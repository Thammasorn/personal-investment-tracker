/**
 * The one validator for note content (BR-N1 / BR-N2): editor saves, the Notes API, templates and seeds.
 * Isomorphic (no server imports). Accepts full BlockNote blocks and partial blocks (string content, string table
 * cells, no ids). Unknown block types, bad props and unsafe links are rejected; image / file blocks pointing
 * outside /api/files/<uuid> are converted by `sanitizeContent` (the service stores parsed + sanitised output,
 * never the raw input). Ported from planner-system `src/lib/schemas/page-content.ts`.
 */
import { z } from 'zod'
import {
  FILE_URL_RE,
  MENTION_KINDS,
  NOTE_BLOCK_TYPES,
  isSafeHref,
  type NoteBlock,
  type NoteBlockType,
} from '@/domain/markdown'

export { isSafeHref, NOTE_BLOCK_TYPES as BLOCK_TYPES }
export type BlockType = NoteBlockType
export type BlockInput = NoteBlock
export type PageContent = NoteBlock[]

/** BR-N2 */
export const PAGE_CONTENT_MAX_BYTES = 2 * 1024 * 1024
export const PAGE_MAX_BLOCKS = 5000
export const PAGE_MAX_NESTING = 20
export const PAGE_TITLE_MAX = 200

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s)

export type ContentIssue = 'notArray' | 'tooLarge' | 'tooDeep' | 'tooManyBlocks' | 'invalid'
export type PrecheckResult = { ok: true; blocks: number } | { ok: false; reason: Exclude<ContentIssue, 'invalid'> }

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

/**
 * Cheap structural pre-check before zod walks the document (zod recursion is bounded by this). ITERATIVE
 * (explicit stack) so a 100 000-deep `children` chain fails fast without a stack overflow. Nesting counts block
 * levels (top-level blocks = 1); blocks counts every block at every level; size = UTF-8 bytes of the JSON.
 */
export function precheckContent(raw: unknown): PrecheckResult {
  if (!Array.isArray(raw)) return { ok: false, reason: 'notArray' }
  let blocks = 0
  const stack: [unknown[], number][] = [[raw, 1]]
  while (stack.length > 0) {
    const [list, level] = stack.pop()!
    if (level > PAGE_MAX_NESTING) return { ok: false, reason: 'tooDeep' }
    for (const b of list) {
      blocks += 1
      if (blocks > PAGE_MAX_BLOCKS) return { ok: false, reason: 'tooManyBlocks' }
      if (isObj(b) && Array.isArray(b.children) && b.children.length > 0) stack.push([b.children, level + 1])
    }
  }
  let bytes: number
  try {
    bytes = new TextEncoder().encode(JSON.stringify(raw)).length
  } catch {
    return { ok: false, reason: 'tooDeep' } // cyclic or pathologically nested non-block values
  }
  if (bytes > PAGE_CONTENT_MAX_BYTES) return { ok: false, reason: 'tooLarge' }
  return { ok: true, blocks }
}

const Styles = z.record(z.string().max(40), z.union([z.boolean(), z.string().max(40)]))
const Text = z.object({ type: z.literal('text'), text: z.string().max(100_000), styles: Styles.optional() })
const Link = z.object({
  type: z.literal('link'),
  href: z.string().max(2048).refine(isSafeHref),
  content: z.union([z.string().max(100_000), z.array(Text).max(500)]),
})
const Mention = z.object({
  type: z.literal('mention'),
  props: z.object({ kind: z.enum(MENTION_KINDS), id: z.string().min(1).max(64) }),
})
const Inline = z.union([z.string().max(100_000), z.discriminatedUnion('type', [Text, Link, Mention])])
const InlineContent = z.union([z.string().max(100_000), z.array(Inline).max(2000)])
const Prop = z.union([z.string().max(2048), z.number(), z.boolean(), z.null()])
const Props = z.record(z.string().max(40), Prop)
const Cell = z.union([
  InlineContent,
  z.looseObject({ type: z.literal('tableCell'), props: Props.optional(), content: InlineContent.optional() }),
])
const TableContent = z.looseObject({
  type: z.literal('tableContent'),
  // nullish: BlockNote keeps `undefined` widths in memory (JSON turns them into null).
  columnWidths: z.array(z.number().nullish()).max(100).optional(),
  headerRows: z.number().int().min(0).max(1).optional(),
  headerCols: z.number().int().min(0).max(1).optional(),
  rows: z.array(z.object({ cells: z.array(Cell).max(100) })).max(1000),
})

const isTableContent = (c: unknown): boolean => isObj(c) && c.type === 'tableContent'

/** Per-type rules. One `if (block.type === …)` branch per rule. */
function checkBlockProps(block: BlockInput, ctx: z.RefinementCtx): void {
  const props = block.props ?? {}
  const fail = (path: (string | number)[]): void => {
    ctx.addIssue({ code: 'custom', message: 'invalid', path })
  }
  if (block.type === 'heading') {
    if (props.level !== undefined && props.level !== 1 && props.level !== 2 && props.level !== 3) fail(['props', 'level'])
  }
  if (block.type === 'subpage') {
    const id = props.pageId
    if (id !== undefined && (typeof id !== 'string' || (id !== '' && !UUID_RE.test(id)))) fail(['props', 'pageId'])
  }
  if (block.type === 'database') {
    const id = props.databaseId
    if (id !== undefined && (typeof id !== 'string' || (id !== '' && !UUID_RE.test(id)))) fail(['props', 'databaseId'])
  }
  if (block.type === 'file') {
    const size = props.size
    if (size !== undefined && (typeof size !== 'number' || !Number.isInteger(size) || size < 0)) fail(['props', 'size'])
  }
  if (block.type === 'image' || block.type === 'file') {
    if (props.url !== undefined && typeof props.url !== 'string') fail(['props', 'url'])
  }
  if (block.type === 'table') {
    if (block.content !== undefined && !isTableContent(block.content)) fail(['content'])
  } else if (isTableContent(block.content)) fail(['content'])
  if (block.type === 'codeBlock') {
    const c = block.content
    const plain =
      c === undefined || typeof c === 'string' || (Array.isArray(c) && c.every((ic) => isObj(ic) && ic.type === 'text'))
    if (!plain) fail(['content'])
  }
}

// Object shapes: block / inline objects use z.object (unknown keys stripped); TableContent and the tableCell
// object use z.looseObject so BlockNote table internals survive a save.
export const blockSchema: z.ZodType<BlockInput> = z.lazy(() =>
  z
    .object({
      id: z.string().max(64).optional(),
      type: z.enum(NOTE_BLOCK_TYPES),
      props: Props.optional(),
      content: z.union([InlineContent, TableContent]).optional(),
      children: z.array(blockSchema).max(1000).optional(),
    })
    .superRefine(checkBlockProps),
)

const blocksSchema = z.array(blockSchema).max(PAGE_MAX_BLOCKS)

export type ValidateResult = { ok: true; content: PageContent } | { ok: false; issue: ContentIssue }

/** Pre-check first (no deep recursion in zod for hostile input), then the structural schema, then sanitising. */
export function validateContent(raw: unknown): ValidateResult {
  const pre = precheckContent(raw)
  if (!pre.ok) return { ok: false, issue: pre.reason }
  const parsed = blocksSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, issue: 'invalid' }
  return { ok: true, content: sanitizeContent(parsed.data) }
}

const isHttp = (url: string): boolean => /^https?:\/\//i.test(url)

/** Label of the link that replaces an external image (no hot-linking, BR-N2). */
export const EXTERNAL_IMAGE_LABEL = 'รูปภาพ (ลิงก์ภายนอก)'

/**
 * Deep copy where every image / file block whose `props.url` is neither '' nor `/api/files/<uuid>` becomes a
 * paragraph: a link to the url (http/https) or the file name (anything else, e.g. data: URLs). Children are kept;
 * nothing else changes. Input is validated content (nesting ≤ 20).
 */
export function sanitizeContent(doc: PageContent): PageContent {
  return doc.map(sanitizeBlock)
}

function sanitizeBlock(block: BlockInput): BlockInput {
  const children = block.children?.map(sanitizeBlock)
  const url = block.props?.url
  if ((block.type === 'image' || block.type === 'file') && typeof url === 'string' && url !== '' && !FILE_URL_RE.test(url)) {
    const name = typeof block.props?.name === 'string' ? block.props.name : ''
    const out: BlockInput = {
      type: 'paragraph',
      content: isHttp(url) ? [{ type: 'link', href: url, content: name || EXTERNAL_IMAGE_LABEL }] : name,
    }
    if (block.id !== undefined) out.id = block.id
    if (children !== undefined) out.children = children
    return out
  }
  const { children: _children, ...rest } = block
  const copy: BlockInput = structuredClone(rest)
  if (children !== undefined) copy.children = children
  return copy
}
