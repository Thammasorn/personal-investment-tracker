/**
 * NOTES — public server contract of the NOTE module (NOTE-01…16, AI-11 service side).
 * AI / WATCH / REV / other modules import these; names and signatures are stable. Every function takes `userId`
 * explicitly and never touches the request, so it works from token-authenticated API routes and from jobs.
 */
import type { NoteProps } from '@/db/schema'
import type { IdeaStatus, NoteLinkEntity, NoteType } from '@/domain/enums'
import { parseMarkdown, renderMarkdown, splitTitle, type NoteBlock } from '@/domain/markdown'
import { db } from '@/db'
import { instruments, notePages } from '@/db/schema'
import { and, eq, inArray } from 'drizzle-orm'
import { collectMentionIds, excerptOf } from '@/modules/notes/lib/content-text'
import { isUuid } from '@/modules/notes/lib/page-content'
import { invalid } from '../errors'
import {
  addLink,
  appendContent,
  createPage,
  ensureFolder,
  getPageRow,
  listForEntity,
  rawLinks,
  searchRows,
  thesisPages,
  type SummaryRow,
} from './pages'
import { databaseTablesOf } from './databases/text'

export type NoteLinkInput = { entityType: NoteLinkEntity; entityId: string }

export type CreateNoteInput = {
  parentId?: string | null
  type?: NoteType
  title: string
  icon?: string | null
  /** body as Markdown (converted to BlockNote blocks) … */
  markdown?: string
  /** … or as BlockNote Block[] JSON */
  content?: unknown[]
  props?: NoteProps
  links?: NoteLinkInput[]
  aiReportId?: string
  lastEditedBy?: 'USER' | 'AI' | 'SYSTEM'
  /** apply a built-in template when no markdown/content is given */
  templateKey?: string
}

export type NoteSummary = {
  id: string
  title: string
  icon: string | null
  type: NoteType
  parentId: string | null
  updatedAt: Date
  isFavorite: boolean
  props: NoteProps
  /** first ~160 chars of the body */
  excerpt: string
}

export type NoteMarkdown = NoteSummary & { markdown: string; version: number; links: NoteLinkInput[] }

const MARKDOWN_MAX_CHARS = 2 * 1024 * 1024

export function toSummary(r: SummaryRow): NoteSummary {
  return {
    id: r.id,
    title: r.title,
    icon: r.icon,
    type: r.type,
    parentId: r.parentId,
    updatedAt: r.updatedAt,
    isFavorite: r.isFavorite,
    props: r.props,
    excerpt: excerptOf(r.contentText),
  }
}

function blocksFromMarkdown(markdown: string): NoteBlock[] {
  if (markdown.length > MARKDOWN_MAX_CHARS) throw invalid('เนื้อหายาวเกินไป (สูงสุด 2 MB ต่อหน้า)')
  return parseMarkdown(markdown)
}

/**
 * Creates a page from Markdown, BlockNote blocks or a built-in template (`templateKey`: IDEA | THESIS | RESEARCH |
 * JOURNAL | REVIEW). With `aiReportId` the call is idempotent — the page already created for that report is
 * returned (BR-N4). A leading `# heading` in the Markdown that repeats the title is dropped.
 */
export async function createNotePage(userId: string, input: CreateNoteInput): Promise<{ id: string }> {
  let content = input.content
  if (content === undefined && input.markdown !== undefined) {
    const blocks = blocksFromMarkdown(input.markdown)
    const split = splitTitle(blocks)
    content = split.title !== '' && split.title === input.title.replace(/\s+/g, ' ').trim() ? split.body : blocks
  }
  const row = await createPage(userId, {
    parentId: input.parentId ?? null,
    type: input.type,
    title: input.title,
    icon: input.icon,
    content,
    templateKey: content === undefined ? input.templateKey : undefined,
    props: input.props,
    links: input.links,
    aiReportId: input.aiReportId,
    lastEditedBy: input.lastEditedBy ?? 'USER',
  })
  return { id: row.id }
}

/** Appends Markdown to the end of a page (AI-11). */
export async function appendMarkdownToPage(
  userId: string,
  pageId: string,
  markdown: string,
  by: 'USER' | 'AI' | 'SYSTEM' = 'AI',
): Promise<{ version: number }> {
  const blocks = blocksFromMarkdown(markdown)
  if (blocks.length === 0) {
    const row = await getPageRow(userId, pageId)
    return { version: row.version }
  }
  return appendContent(userId, pageId, blocks, by)
}

/** The page as Markdown (mentions labelled with the page title / instrument symbol they point to). */
export async function getNotePageMarkdown(userId: string, pageId: string): Promise<NoteMarkdown> {
  const row = await getPageRow(userId, pageId)
  const ids = collectMentionIds(row.content)
  const pageIds = [...ids.pages].filter(isUuid)
  const instrumentIds = [...ids.instruments].filter(isUuid)
  const [pages, ins, links] = await Promise.all([
    pageIds.length ? db.select({ id: notePages.id, title: notePages.title }).from(notePages).where(and(eq(notePages.userId, userId), inArray(notePages.id, pageIds))) : [],
    instrumentIds.length ? db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(inArray(instruments.id, instrumentIds)) : [],
    rawLinks(row.id),
  ])
  const tables = await databaseTablesOf(userId, row.id, row.content)
  const titles = new Map(pages.map((p) => [p.id, p.title || 'ไม่มีชื่อ']))
  const symbols = new Map(ins.map((i) => [i.id, i.symbol]))
  const markdown = renderMarkdown(row.content as Parameters<typeof renderMarkdown>[0], {
    mentionLabel: (kind, id) => (kind === 'instrument' ? symbols.get(id) : titles.get(id)) ?? id,
    databaseTable: (id) => tables.get(id),
  })
  return { ...toSummary(row), markdown, version: row.version, links }
}

/** Title + body search, newest first within title hits / body hits. An empty query lists the latest pages. */
export async function searchNotes(
  userId: string,
  query: string,
  opts: { type?: NoteType; limit?: number; entityType?: NoteLinkEntity; entityId?: string } = {},
): Promise<NoteSummary[]> {
  return (await searchRows(userId, query, opts)).map(toSummary)
}

/**
 * Finds or creates a system folder page identified by props.systemKey
 * (e.g. 'AI_ROOT', 'AI_MONTH:2026-12', 'JOURNAL_ROOT', 'REVIEW_ROOT').
 */
export async function ensureSystemFolder(
  userId: string,
  systemKey: string,
  opts: { title: string; icon?: string; parentId?: string | null },
): Promise<string> {
  return ensureFolder(userId, systemKey, opts)
}

/** Pages linked to an entity (NOTE-05), newest first. */
export async function listNotesForEntity(userId: string, entityType: NoteLinkEntity, entityId: string): Promise<NoteSummary[]> {
  return (await listForEntity(userId, entityType, entityId)).map(toSummary)
}

/** Idempotent. */
export async function linkNoteToEntity(userId: string, pageId: string, link: NoteLinkInput): Promise<void> {
  await addLink(userId, pageId, link)
}

/**
 * NOTE-07: the long-form thesis note per instrument (key = instrumentId) — the page the thesis points to while it
 * is live, else the newest live THESIS page linked to the instrument. Instruments without one are absent.
 */
export async function findThesisNotes(userId: string, refs: readonly { instrumentId: string; notePageId: string | null }[]): Promise<Map<string, NoteSummary>> {
  const rows = await thesisPages(userId, refs)
  return new Map([...rows].map(([instrumentId, r]) => [instrumentId, toSummary(r)]))
}

export type IdeaCardSource = 'STOCK_IDEAS' | 'AI_REPORT' | 'USER'

export type IdeaCardInput = {
  title: string
  instrumentId?: string | null
  /** tickers shown on the card (defaults to the instrument's symbol) */
  symbols?: string[]
  /** where the idea came from — written as a tag so the card says "จาก …" */
  source: IdeaCardSource
  /** body as Markdown; the IDEA template is used when absent */
  markdown?: string
  conviction?: number | null
  status?: IdeaStatus
}

const IDEA_SOURCE_TAG: Record<IdeaCardSource, string> = { STOCK_IDEAS: 'จากไอเดียหุ้น', AI_REPORT: 'จากรายงาน AI', USER: 'จดเอง' }

/**
 * NOTE-06: puts an idea on the "ไอเดียที่กำลังศึกษา" board (an IDEA page, status NEW by default) from outside the
 * notes module — e.g. "เก็บเข้าบอร์ด" on /ideas. Idempotent per instrument: when a live IDEA page linked to the
 * instrument is still on the board (not ACTED / DROPPED), that page is returned instead of a new one.
 */
export async function addIdeaCard(userId: string, input: IdeaCardInput): Promise<{ id: string; created: boolean }> {
  const title = input.title.trim()
  if (!title) throw invalid('ต้องมีชื่อไอเดีย')
  const instrumentId = input.instrumentId && isUuid(input.instrumentId) ? input.instrumentId : null
  let symbols = input.symbols?.filter(Boolean) ?? []
  if (instrumentId) {
    const existing = (await listForEntity(userId, 'INSTRUMENT', instrumentId)).find(
      (r) => r.type === 'IDEA' && r.props.status !== 'ACTED' && r.props.status !== 'DROPPED',
    )
    if (existing) return { id: existing.id, created: false }
    if (symbols.length === 0) {
      const [inst] = await db.select({ symbol: instruments.symbol }).from(instruments).where(eq(instruments.id, instrumentId))
      if (inst) symbols = [inst.symbol]
    }
  }
  const conviction = input.conviction && input.conviction >= 1 && input.conviction <= 5 ? Math.round(input.conviction) : undefined
  const page = await createNotePage(userId, {
    type: 'IDEA',
    title,
    icon: '💡',
    markdown: input.markdown,
    templateKey: input.markdown === undefined ? 'IDEA' : undefined,
    props: {
      status: input.status ?? 'NEW',
      ...(symbols.length ? { symbols } : {}),
      ...(conviction ? { conviction } : {}),
      tags: [IDEA_SOURCE_TAG[input.source]],
    },
    links: instrumentId ? [{ entityType: 'INSTRUMENT', entityId: instrumentId }] : [],
    lastEditedBy: input.source === 'USER' ? 'USER' : 'SYSTEM',
  })
  return { id: page.id, created: true }
}
