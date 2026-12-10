/**
 * Notes services (NOTE-01…16): page tree, content with optimistic `version`, entity links, idea pipeline, search,
 * favourites / recent and the trash. Single-user port of planner-system's `pages` / `page-tree` services — no
 * collaboration, leases, authz matrix or audit. Every function takes `userId` explicitly and never reads the
 * request, so the same code runs behind server actions, route handlers (token-authenticated AI API) and jobs.
 */
import { randomUUID } from 'node:crypto'
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm'
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'
import { db, type DbOrTx } from '@/db'
import { aiReports, buckets, files, goals, instruments, noteDatabases, noteDbRows, noteLinks, notePages, portfolios, type NoteProps } from '@/db/schema'
import { IDEA_STATUSES, NOTE_LINK_ENTITIES, NOTE_TYPES, type IdeaStatus, type NoteLinkEntity, type NoteType } from '@/domain/enums'
import { routes } from '@/lib/routes'
import {
  collectMentionIds,
  excerptOf,
  extractContentText,
  remapSubpageIds,
  snippetAround,
  stripBlockIds,
} from '@/modules/notes/lib/content-text'
import { isBlankContent } from '@/modules/notes/lib/blank'
import { toCeTitle } from '@/modules/notes/lib/era'
import { FOLDER_ICON } from '@/modules/notes/lib/icons'
import { PAGE_TITLE_MAX, isUuid, validateContent, type ContentIssue, type PageContent } from '@/modules/notes/lib/page-content'
import { NOTE_TYPE_META, templateContent } from '@/modules/notes/lib/templates'
import { PAGE_MAX_DEPTH_INDEX, compareKeys, flattenTree } from '@/modules/notes/lib/tree'
import type {
  IdeaCard,
  LinkChip,
  LookupItem,
  PageCrumb,
  PageMeta,
  PageView,
  RefsResponse,
  SearchHit,
  TrashItem,
  TreeNode,
} from '@/modules/notes/lib/types'
import { AppError, invalid, notFound } from '../errors'
import { copyDatabaseRows } from './databases/copy'
import { rowRefOfPage } from './databases/row-pages'
import { reconcileDetached } from './databases/service'

export type PageRow = typeof notePages.$inferSelect
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Editor = 'USER' | 'AI' | 'SYSTEM'
export type LinkInput = { entityType: NoteLinkEntity; entityId: string }

const MSG = {
  notFound: 'ไม่พบหน้าโน้ตนี้',
  parentMissing: 'ไม่พบหน้าแม่ที่จะสร้างหน้าย่อย',
  maxDepth: 'ซ้อนหน้าได้สูงสุด 10 ชั้น',
  cycle: 'ย้ายหน้าไปไว้ใต้หน้าย่อยของตัวเองไม่ได้',
  treeChanged: 'รายการหน้าเปลี่ยนไปแล้ว ลองใหม่อีกครั้ง',
  conflict: 'หน้านี้ถูกแก้จากที่อื่นแล้ว โหลดใหม่เพื่อดูฉบับล่าสุด',
  titleTooLong: `ชื่อหน้ายาวเกิน ${PAGE_TITLE_MAX} ตัวอักษร`,
  restoreParentDeleted: 'กู้คืนไม่ได้ เพราะหน้าแม่ยังอยู่ในถังขยะ — กู้คืนหน้าแม่ก่อน',
  restoreTooDeep: 'กู้คืนไม่ได้ เพราะจะซ้อนลึกเกิน 10 ชั้น',
  linkTarget: 'ไม่พบสิ่งที่จะผูกกับโน้ต',
  rowBody: 'หน้านี้เป็นรายละเอียดของแถวในฐานข้อมูล — จัดการได้จากฐานข้อมูลนั้น',
  folderContent: 'โฟลเดอร์เก็บเนื้อหาเองไม่ได้ — สร้างหน้าไว้ในโฟลเดอร์แทน',
  folderNotBlank: 'หน้านี้มีเนื้อหาอยู่ จึงเปลี่ยนเป็นโฟลเดอร์ไม่ได้ — สร้างโฟลเดอร์ใหม่แล้วย้ายหน้านี้เข้าไปแทน',
  folderSystem: 'โฟลเดอร์ของระบบเปลี่ยนเป็นอย่างอื่นไม่ได้',
} as const

const CONTENT_MSG: Record<ContentIssue, string> = {
  notArray: 'เนื้อหาของหน้าไม่ถูกต้อง',
  invalid: 'เนื้อหาของหน้าไม่ถูกต้อง',
  tooDeep: 'เนื้อหาซ้อนกันลึกเกินไป',
  tooManyBlocks: 'เนื้อหายาวเกินไป (สูงสุด 5,000 บล็อกต่อหน้า)',
  tooLarge: 'เนื้อหายาวเกินไป (สูงสุด 2 MB ต่อหน้า)',
}

const iso = (d: Date): string => d.toISOString()
const live = (userId: string): SQL => and(eq(notePages.userId, userId), isNull(notePages.deletedAt))!
/** Live pages of the tree: row bodies (NOTE-17) live beside their host page but are never listed in the tree. */
const visible = (userId: string): SQL => and(live(userId), isNull(notePages.databaseRowId))!
/** A row body whose row is live and whose database block is still on its page (search hits). */
const liveRowBody = (): SQL => sql`exists (select 1 from ${noteDbRows} join ${noteDatabases} on ${noteDatabases.id} = ${noteDbRows.databaseId}
  where ${noteDbRows.id} = ${notePages.databaseRowId} and ${noteDbRows.deletedAt} is null and ${noteDatabases.detachedAt} is null)`
/** Not a container: system folders and the user's own folders (NOTE-18) hold pages, they are not notes to read. */
const isNote = (): SQL => sql`(${notePages.props}->>'systemKey' is null and ${notePages.props}->>'folder' is distinct from 'true')`
const likeEscape = (s: string): string => s.replace(/[\\%_]/g, '\\$&')

/** One writer at a time per notebook: order keys and system folders are computed between real neighbours. */
async function lockNotebook(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`notes:${userId}`}))`)
}

/** BR-N1 / BR-N2: parsed + sanitised content, or a VALIDATION error with a Thai message. */
export function parseContent(raw: unknown): PageContent {
  const r = validateContent(raw)
  if (!r.ok) throw invalid(CONTENT_MSG[r.issue])
  return r.content
}

export function cleanTitle(raw: string): string {
  const title = raw.replace(/\s+/g, ' ').trim()
  if ([...title].length > PAGE_TITLE_MAX) throw invalid(MSG.titleTooLong, { title: MSG.titleTooLong })
  return title
}

/** content → content_text (BR-N1); instrument mentions are indexed by symbol so "NVDA" finds the page. */
async function deriveText(tx: DbOrTx, content: unknown[]): Promise<string> {
  const ids = [...collectMentionIds(content).instruments].filter(isUuid)
  const symbols = new Map<string, string>()
  if (ids.length > 0) {
    const rows = await tx.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(inArray(instruments.id, ids))
    for (const r of rows) symbols.set(r.id, r.symbol)
  }
  return extractContentText(content, { instrumentSymbol: (id) => symbols.get(id) })
}

function sanitizeProps(type: NoteType, raw: NoteProps | undefined): NoteProps {
  const p = raw ?? {}
  const out: NoteProps = {}
  if (p.status && (IDEA_STATUSES as readonly string[]).includes(p.status)) out.status = p.status
  if (typeof p.conviction === 'number' && Number.isFinite(p.conviction)) out.conviction = Math.min(5, Math.max(1, Math.round(p.conviction)))
  const strings = (xs: unknown, max: number): string[] | undefined => {
    if (!Array.isArray(xs)) return undefined
    const list = [...new Set(xs.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 40)).filter(Boolean))]
    return list.length > 0 ? list.slice(0, max) : undefined
  }
  const symbols = strings(p.symbols, 20)?.map((s) => s.toUpperCase())
  if (symbols) out.symbols = [...new Set(symbols)]
  const tags = strings(p.tags, 20)
  if (tags) out.tags = tags
  if (typeof p.systemKey === 'string' && p.systemKey !== '') out.systemKey = p.systemKey.slice(0, 80)
  if (p.folder === true) out.folder = true
  if (type === 'IDEA' && !out.status) out.status = 'NEW' // NOTE-06: every idea is somewhere in the pipeline
  return out
}

/* ───────────────────────────── reads ───────────────────────────── */

export async function getPageRow(userId: string, pageId: string, opts: { includeDeleted?: boolean } = {}, tx: DbOrTx = db): Promise<PageRow> {
  if (!isUuid(pageId)) throw notFound(MSG.notFound)
  const [row] = await tx.select().from(notePages).where(and(eq(notePages.id, pageId), eq(notePages.userId, userId)))
  if (!row || (row.deletedAt !== null && !opts.includeDeleted)) throw notFound(MSG.notFound)
  return row
}

export function toMeta(r: PageRow): PageMeta {
  return {
    id: r.id,
    parentId: r.parentId,
    depth: r.depth,
    type: r.type,
    title: r.title,
    icon: r.icon,
    props: r.props,
    version: r.version,
    isFavorite: r.isFavorite,
    fullWidth: r.fullWidth,
    aiReportId: r.aiReportId,
    lastEditedBy: r.lastEditedBy,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    deletedAt: r.deletedAt ? iso(r.deletedAt) : null,
    deletedBatch: r.deletedBatch,
    databaseRowId: r.databaseRowId,
  }
}

const treeColumns = {
  id: notePages.id,
  parentId: notePages.parentId,
  depth: notePages.depth,
  position: notePages.position,
  title: notePages.title,
  icon: notePages.icon,
  type: notePages.type,
  isFavorite: notePages.isFavorite,
  updatedAt: notePages.updatedAt,
  props: notePages.props,
}

/** NOTE-01: every live page in DFS order (siblings by order key). A single owner's notebook is small enough to
 *  load whole — no lazy levels. */
export async function listTree(userId: string, tx: DbOrTx = db): Promise<TreeNode[]> {
  const rows = await tx.select(treeColumns).from(notePages).where(visible(userId))
  return flattenTree(rows).map((r) => ({
    id: r.id,
    parentId: r.parentId,
    depth: r.depth,
    position: r.position,
    title: r.title,
    icon: r.icon,
    type: r.type,
    isFavorite: r.isFavorite,
    updatedAt: iso(r.updatedAt),
    system: typeof r.props.systemKey === 'string',
    folder: r.props.folder === true,
  }))
}

/** Ancestors of the page, root first, the page itself excluded (stops at a deleted or missing parent). */
export async function getBreadcrumb(userId: string, page: Pick<PageRow, 'parentId'>, tx: DbOrTx = db): Promise<PageCrumb[]> {
  const out: PageCrumb[] = []
  let parentId = page.parentId
  for (let i = 0; parentId !== null && i <= PAGE_MAX_DEPTH_INDEX; i++) {
    const [p] = await tx
      .select({ id: notePages.id, title: notePages.title, icon: notePages.icon, parentId: notePages.parentId })
      .from(notePages)
      .where(and(eq(notePages.id, parentId), live(userId)))
    if (!p) break
    out.unshift({ id: p.id, title: p.title, icon: p.icon })
    parentId = p.parentId
  }
  return out
}

/** The page with everything its screen needs. Trashed pages are returned too (`deletedAt` set) so the screen can
 *  offer "restore" instead of a dead end (NOTE-12). */
export async function getPageView(userId: string, pageId: string): Promise<PageView> {
  const row = await getPageRow(userId, pageId, { includeDeleted: true })
  const [breadcrumb, links, kids, dbRow] = await Promise.all([
    getBreadcrumb(userId, row),
    listLinks(userId, row.id),
    db
      .select({ id: notePages.id, title: notePages.title, icon: notePages.icon, position: notePages.position })
      .from(notePages)
      .where(and(eq(notePages.parentId, row.id), visible(userId))),
    row.databaseRowId ? rowRefOfPage(userId, row.databaseRowId) : null,
  ])
  kids.sort((a, b) => compareKeys(a.position, b.position) || compareKeys(a.id, b.id))
  return {
    page: { ...toMeta(row), content: row.content },
    breadcrumb,
    links,
    children: kids.map((k) => ({ id: k.id, title: k.title, icon: k.icon })),
    dbRow,
  }
}

export type SummaryRow = Pick<PageRow, 'id' | 'title' | 'icon' | 'type' | 'parentId' | 'updatedAt' | 'isFavorite' | 'props' | 'contentText'>
export const summaryColumns = {
  id: notePages.id,
  title: notePages.title,
  icon: notePages.icon,
  type: notePages.type,
  parentId: notePages.parentId,
  updatedAt: notePages.updatedAt,
  isFavorite: notePages.isFavorite,
  props: notePages.props,
  contentText: notePages.contentText,
}

/** NOTE-11: recently edited pages (folders excluded — they are containers, not notes). */
export async function listRecent(userId: string, limit = 8, opts: { type?: NoteType } = {}): Promise<SummaryRow[]> {
  return db
    .select(summaryColumns)
    .from(notePages)
    .where(and(visible(userId), isNote(), opts.type ? eq(notePages.type, opts.type) : undefined))
    .orderBy(desc(notePages.updatedAt))
    .limit(limit)
}

/* ───────────────────────────── entity links (NOTE-05) ───────────────────────────── */

/** Labels + in-app links of entities, in one query per entity type. Unknown / foreign ids are simply absent. */
export async function resolveEntities(userId: string, refs: readonly LinkInput[]): Promise<Map<string, LinkChip>> {
  const by = (t: NoteLinkEntity): string[] => [...new Set(refs.filter((r) => r.entityType === t && isUuid(r.entityId)).map((r) => r.entityId))]
  const out = new Map<string, LinkChip>()
  const put = (c: LinkChip): void => void out.set(`${c.entityType}:${c.entityId}`, c)
  const [ins, pfs, gls, bks, ais] = await Promise.all([
    by('INSTRUMENT').length ? db.select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name }).from(instruments).where(inArray(instruments.id, by('INSTRUMENT'))) : [],
    by('PORTFOLIO').length ? db.select({ id: portfolios.id, name: portfolios.name }).from(portfolios).where(and(eq(portfolios.userId, userId), inArray(portfolios.id, by('PORTFOLIO')))) : [],
    by('GOAL').length ? db.select({ id: goals.id, name: goals.name, icon: goals.icon }).from(goals).where(and(eq(goals.userId, userId), inArray(goals.id, by('GOAL')))) : [],
    by('BUCKET').length ? db.select({ id: buckets.id, name: buckets.name, icon: buckets.icon }).from(buckets).where(and(eq(buckets.userId, userId), inArray(buckets.id, by('BUCKET')))) : [],
    by('AI_REPORT').length ? db.select({ id: aiReports.id, type: aiReports.type, periodEnd: aiReports.periodEnd }).from(aiReports).where(and(eq(aiReports.userId, userId), inArray(aiReports.id, by('AI_REPORT')))) : [],
  ])
  for (const r of ins) put({ entityType: 'INSTRUMENT', entityId: r.id, label: r.symbol, sublabel: r.name, href: routes.instrument(r.id) })
  for (const r of pfs) put({ entityType: 'PORTFOLIO', entityId: r.id, label: r.name, href: routes.portfolio(r.id) })
  for (const r of gls) put({ entityType: 'GOAL', entityId: r.id, label: `${r.icon ? `${r.icon} ` : ''}${r.name}`, href: routes.goal(r.id) })
  for (const r of bks) put({ entityType: 'BUCKET', entityId: r.id, label: `${r.icon ? `${r.icon} ` : ''}${r.name}`, href: routes.bucket(r.id) })
  for (const r of ais) put({ entityType: 'AI_REPORT', entityId: r.id, label: `AI ${r.type}${r.periodEnd ? ` · ${r.periodEnd}` : ''}`, href: routes.aiReport(r.id) })
  return out
}

async function linksOfPages(userId: string, pageIds: readonly string[]): Promise<Map<string, LinkChip[]>> {
  const out = new Map<string, LinkChip[]>()
  if (pageIds.length === 0) return out
  const rows = await db
    .select({ pageId: noteLinks.pageId, entityType: noteLinks.entityType, entityId: noteLinks.entityId })
    .from(noteLinks)
    .where(inArray(noteLinks.pageId, [...pageIds]))
    .orderBy(noteLinks.createdAt)
  const chips = await resolveEntities(userId, rows)
  for (const r of rows) {
    const chip = chips.get(`${r.entityType}:${r.entityId}`)
    if (!chip) continue // the entity is gone: the link is kept but not shown
    const list = out.get(r.pageId) ?? []
    list.push(chip)
    out.set(r.pageId, list)
  }
  return out
}

export async function listLinks(userId: string, pageId: string): Promise<LinkChip[]> {
  return (await linksOfPages(userId, [pageId])).get(pageId) ?? []
}

export async function rawLinks(pageId: string, tx: DbOrTx = db): Promise<LinkInput[]> {
  return tx.select({ entityType: noteLinks.entityType, entityId: noteLinks.entityId }).from(noteLinks).where(eq(noteLinks.pageId, pageId)).orderBy(noteLinks.createdAt)
}

function assertLink(link: LinkInput): void {
  if (!(NOTE_LINK_ENTITIES as readonly string[]).includes(link.entityType) || !isUuid(link.entityId)) throw invalid(MSG.linkTarget)
}

/** Idempotent. `strict` (UI) also checks that the entity exists and belongs to the user. */
export async function addLink(userId: string, pageId: string, link: LinkInput, opts: { strict?: boolean } = {}): Promise<void> {
  assertLink(link)
  await getPageRow(userId, pageId)
  if (opts.strict && (await resolveEntities(userId, [link])).size === 0) throw invalid(MSG.linkTarget)
  await db.insert(noteLinks).values({ pageId, entityType: link.entityType, entityId: link.entityId }).onConflictDoNothing()
}

export async function removeLink(userId: string, pageId: string, link: LinkInput): Promise<void> {
  assertLink(link)
  await getPageRow(userId, pageId)
  await db.delete(noteLinks).where(and(eq(noteLinks.pageId, pageId), eq(noteLinks.entityType, link.entityType), eq(noteLinks.entityId, link.entityId)))
}

/** Pages linked to an entity (NOTE-05), newest first. */
export async function listForEntity(userId: string, entityType: NoteLinkEntity, entityId: string, limit = 50): Promise<SummaryRow[]> {
  if (!isUuid(entityId)) return []
  return db
    .select(summaryColumns)
    .from(notePages)
    .innerJoin(noteLinks, eq(noteLinks.pageId, notePages.id))
    .where(and(live(userId), eq(noteLinks.entityType, entityType), eq(noteLinks.entityId, entityId)))
    .orderBy(desc(notePages.updatedAt))
    .limit(limit)
}

/**
 * NOTE-07: the long-form thesis page of each instrument — the page its thesis points to while that page is live,
 * else the newest live THESIS page linked to the instrument (written in the notebook, or left behind by a thesis
 * that was deleted). Instruments without such a page are absent.
 */
export async function thesisPages(userId: string, refs: readonly { instrumentId: string; notePageId: string | null }[]): Promise<Map<string, SummaryRow>> {
  const out = new Map<string, SummaryRow>()
  const pointed = refs.filter((r): r is { instrumentId: string; notePageId: string } => r.notePageId !== null && isUuid(r.notePageId))
  if (pointed.length > 0) {
    const rows = await db
      .select(summaryColumns)
      .from(notePages)
      .where(and(visible(userId), inArray(notePages.id, pointed.map((r) => r.notePageId))))
    const byId = new Map(rows.map((r) => [r.id, r]))
    for (const r of pointed) {
      const row = byId.get(r.notePageId)
      if (row) out.set(r.instrumentId, row)
    }
  }
  const rest = refs.filter((r) => !out.has(r.instrumentId) && isUuid(r.instrumentId)).map((r) => r.instrumentId)
  if (rest.length > 0) {
    const rows = await db
      .select({ ...summaryColumns, instrumentId: noteLinks.entityId })
      .from(notePages)
      .innerJoin(noteLinks, eq(noteLinks.pageId, notePages.id))
      .where(and(visible(userId), isNote(), eq(notePages.type, 'THESIS'), eq(noteLinks.entityType, 'INSTRUMENT'), inArray(noteLinks.entityId, rest)))
      .orderBy(desc(notePages.updatedAt))
    for (const { instrumentId, ...row } of rows) if (!out.has(instrumentId)) out.set(instrumentId, row)
  }
  return out
}

/* ───────────────────────────── order keys ───────────────────────────── */

type Sibling = { id: string; position: string }

async function liveSiblings(tx: Tx, userId: string, parentId: string | null): Promise<Sibling[]> {
  const rows = await tx
    .select({ id: notePages.id, position: notePages.position })
    .from(notePages)
    .where(and(visible(userId), parentId === null ? isNull(notePages.parentId) : eq(notePages.parentId, parentId)))
  return rows.sort((a, b) => compareKeys(a.position, b.position) || compareKeys(a.id, b.id))
}

/**
 * Order key right after `afterId` (null = first, undefined = last) among the live children of `parentId`,
 * ignoring `excludeId` (the page being moved). A stale `afterId` → CONFLICT. Equal neighbour keys (rows inserted
 * with the column default) → the level is re-keyed first.
 */
async function keyAt(tx: Tx, userId: string, parentId: string | null, afterId: string | null | undefined, excludeId?: string): Promise<string> {
  let siblings = (await liveSiblings(tx, userId, parentId)).filter((s) => s.id !== excludeId)
  const index = afterId === undefined ? siblings.length - 1 : afterId === null ? -1 : siblings.findIndex((s) => s.id === afterId)
  if (typeof afterId === 'string' && index < 0) throw new AppError('CONFLICT', MSG.treeChanged)
  const between = (): string => generateKeyBetween(siblings[index]?.position ?? null, siblings[index + 1]?.position ?? null)
  try {
    return between()
  } catch {
    const keys = generateNKeysBetween(null, null, siblings.length)
    siblings = siblings.map((s, i) => ({ id: s.id, position: keys[i]! }))
    for (const s of siblings) await tx.update(notePages).set({ position: s.position, updatedAt: sql`${notePages.updatedAt}` }).where(eq(notePages.id, s.id))
    return between()
  }
}

/* ───────────────────────────── writes ───────────────────────────── */

export type CreatePage = {
  parentId?: string | null
  /** null = first child, undefined = last */
  afterId?: string | null
  type?: NoteType
  title?: string
  icon?: string | null
  content?: unknown[]
  templateKey?: string
  props?: NoteProps
  links?: LinkInput[]
  aiReportId?: string
  lastEditedBy?: Editor
  /** NOTE-18: make a folder — no type, template or content */
  folder?: boolean
}

async function insertPage(tx: Tx, userId: string, input: CreatePage): Promise<PageRow> {
  const folder = input.folder === true
  const type: NoteType = !folder && input.type && (NOTE_TYPES as readonly string[]).includes(input.type) ? input.type : 'GENERAL'
  const parentId = input.parentId ?? null
  let depth = 0
  if (parentId !== null) {
    if (!isUuid(parentId)) throw invalid(MSG.parentMissing)
    const [parent] = await tx.select({ depth: notePages.depth }).from(notePages).where(and(eq(notePages.id, parentId), visible(userId)))
    if (!parent) throw invalid(MSG.parentMissing)
    depth = parent.depth + 1
    if (depth > PAGE_MAX_DEPTH_INDEX) throw invalid(MSG.maxDepth)
  }
  const raw = folder ? [] : (input.content ?? (input.templateKey ? templateContent(input.templateKey) : []))
  const content = raw.length > 0 ? parseContent(raw) : []
  const position = await keyAt(tx, userId, parentId, input.afterId)
  const [row] = await tx
    .insert(notePages)
    .values({
      userId,
      parentId,
      depth,
      type,
      // generated titles (AI / system) always carry ค.ศ. years; what the user types is kept as typed
      title: cleanTitle((input.lastEditedBy ?? 'USER') === 'USER' ? (input.title ?? '') : toCeTitle(input.title ?? '')),
      icon: input.icon ?? (folder ? FOLDER_ICON : type === 'GENERAL' ? null : NOTE_TYPE_META[type].icon),
      content,
      contentText: await deriveText(tx, content),
      props: sanitizeProps(type, { ...input.props, folder }), // a folder is made by `input.folder` only
      position,
      aiReportId: input.aiReportId && isUuid(input.aiReportId) ? input.aiReportId : null,
      lastEditedBy: input.lastEditedBy ?? 'USER',
    })
    .returning()
  const links = (input.links ?? []).filter((l) => (NOTE_LINK_ENTITIES as readonly string[]).includes(l.entityType) && isUuid(l.entityId))
  if (links.length > 0) {
    await tx.insert(noteLinks).values(links.map((l) => ({ pageId: row!.id, entityType: l.entityType, entityId: l.entityId }))).onConflictDoNothing()
  }
  return row!
}

/**
 * NOTE-01 / NOTE-04 / NOTE-08. With `aiReportId` the call is idempotent (BR-N4): a page already created for that
 * report is returned instead of a second one — even when the user has moved it to the trash.
 */
export async function createPage(userId: string, input: CreatePage): Promise<PageRow> {
  return db.transaction(async (tx) => {
    await lockNotebook(tx, userId)
    if (input.aiReportId && isUuid(input.aiReportId)) {
      const [existing] = await tx
        .select()
        .from(notePages)
        .where(and(eq(notePages.userId, userId), eq(notePages.aiReportId, input.aiReportId)))
        .orderBy(sql`${notePages.deletedAt} nulls first`, notePages.createdAt)
        .limit(1)
      if (existing) return existing
    }
    return insertPage(tx, userId, input)
  })
}

/** Finds or creates the folder page identified by `props.systemKey` (live pages only). */
export async function ensureFolder(userId: string, systemKey: string, opts: { title: string; icon?: string; parentId?: string | null }): Promise<string> {
  return db.transaction(async (tx) => {
    await lockNotebook(tx, userId)
    const [existing] = await tx
      .select({ id: notePages.id })
      .from(notePages)
      .where(and(live(userId), sql`${notePages.props}->>'systemKey' = ${systemKey}`))
      .orderBy(notePages.createdAt)
      .limit(1)
    if (existing) return existing.id
    const row = await insertPage(tx, userId, {
      parentId: opts.parentId ?? null,
      type: 'GENERAL',
      title: opts.title,
      icon: opts.icon ?? '📁',
      props: { systemKey },
      lastEditedBy: 'SYSTEM',
    })
    return row.id
  })
}

export type MetaPatch = {
  title?: string
  icon?: string | null
  type?: NoteType
  props?: NoteProps
  isFavorite?: boolean
  fullWidth?: boolean
}

/** Title / icon / type / properties / favourite. Never bumps the content `version` (a rename must not conflict
 *  with an open editor); `updatedAt` moves only for changes the user would call an edit. */
export async function updateMeta(userId: string, pageId: string, patch: MetaPatch): Promise<PageMeta> {
  const row = await getPageRow(userId, pageId)
  const set: Partial<typeof notePages.$inferInsert> = {}
  if (patch.title !== undefined) set.title = cleanTitle(patch.title)
  if (patch.icon !== undefined) set.icon = patch.icon === null || patch.icon === '' ? null : [...patch.icon].slice(0, 8).join('')
  const folder = row.props.folder === true // a folder has no note type; `setFolder` is the only way in or out
  const type = !folder && patch.type !== undefined && (NOTE_TYPES as readonly string[]).includes(patch.type) ? patch.type : row.type
  if (type !== row.type) {
    set.type = type
    // a page that still carries the default icon of its old type follows the new type
    if (patch.icon === undefined && (row.icon === null || row.icon === NOTE_TYPE_META[row.type].icon)) set.icon = type === 'GENERAL' ? null : NOTE_TYPE_META[type].icon
  }
  if (patch.props !== undefined || type !== row.type) {
    const systemKey = row.props.systemKey // never settable from the UI
    set.props = { ...sanitizeProps(type, { ...row.props, ...patch.props, folder }), ...(systemKey ? { systemKey } : {}) }
  }
  if (patch.isFavorite !== undefined) set.isFavorite = patch.isFavorite
  if (patch.fullWidth !== undefined) set.fullWidth = patch.fullWidth
  if (Object.keys(set).length === 0) return toMeta(row)
  const quiet = Object.keys(set).every((k) => k === 'isFavorite' || k === 'fullWidth')
  const [next] = await db
    .update(notePages)
    .set(quiet ? { ...set, updatedAt: sql`${notePages.updatedAt}` } : set)
    .where(eq(notePages.id, row.id))
    .returning()
  return toMeta(next!)
}

/**
 * NOTE-18: turns a still-blank page into a folder, or a folder back into an ordinary page. A page with content
 * is refused (a folder shows no content, so it would silently disappear). Not an edit: `updatedAt` stays.
 */
export async function setFolder(userId: string, pageId: string, folder: boolean): Promise<PageMeta> {
  const row = await getPageRow(userId, pageId)
  if (row.databaseRowId !== null) throw invalid(MSG.rowBody)
  if (row.props.systemKey) throw invalid(MSG.folderSystem)
  if ((row.props.folder === true) === folder) return toMeta(row)
  if (folder && !isBlankContent(row.content)) throw invalid(MSG.folderNotBlank)
  const { folder: _was, ...rest } = row.props
  // the default icon follows the change; an icon the user picked stays
  const plain = row.icon === null || row.icon === NOTE_TYPE_META[row.type].icon
  const [next] = await db
    .update(notePages)
    .set({
      type: 'GENERAL',
      props: folder ? { ...rest, folder: true } : rest,
      icon: folder ? (plain ? FOLDER_ICON : row.icon) : row.icon === FOLDER_ICON ? null : row.icon,
      ...(folder ? { content: [], contentText: '' } : {}),
      updatedAt: sql`${notePages.updatedAt}`,
    })
    .where(eq(notePages.id, row.id))
    .returning()
  return toMeta(next!)
}

/**
 * NOTE-03: stores the document when `baseVersion` is still the stored version, then bumps it. A stale version
 * never overwrites: VERSION_CONFLICT (the editor shows "newer version — reload").
 */
export async function saveContent(userId: string, pageId: string, baseVersion: number, raw: unknown, by: Editor = 'USER'): Promise<{ version: number; updatedAt: string }> {
  if (!isUuid(pageId)) throw notFound(MSG.notFound)
  const content = parseContent(raw)
  const contentText = await deriveText(db, content)
  const [row] = await db
    .update(notePages)
    .set({ content, contentText, version: sql`${notePages.version} + 1`, lastEditedBy: by })
    .where(and(eq(notePages.id, pageId), live(userId), eq(notePages.version, baseVersion), sql`${notePages.props}->>'folder' is distinct from 'true'`))
    .returning({ version: notePages.version, updatedAt: notePages.updatedAt })
  if (row) {
    await reconcileDetached(db, pageId, content) // NOTE-17: database blocks removed / brought back by undo
    return { version: row.version, updatedAt: iso(row.updatedAt) }
  }
  const current = await getPageRow(userId, pageId) // NOT_FOUND when it is gone or in the trash
  if (current.props.folder) throw invalid(MSG.folderContent) // NOTE-18: nothing would ever show it
  throw new AppError('VERSION_CONFLICT', MSG.conflict)
}

/** Appends blocks to the end of the page (AI-11) — a read-modify-write retried on a concurrent save. */
export async function appendContent(userId: string, pageId: string, blocks: unknown[], by: Editor): Promise<{ version: number }> {
  for (let attempt = 0; ; attempt++) {
    const row = await getPageRow(userId, pageId)
    try {
      const r = await saveContent(userId, pageId, row.version, [...row.content, ...blocks], by)
      return { version: r.version }
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'VERSION_CONFLICT' || attempt >= 3) throw err
    }
  }
}

/** NOTE-04: fills a still-blank page with a built-in template (and switches its type to match). */
export async function applyTemplate(userId: string, pageId: string, templateKey: string): Promise<{ version: number; content: unknown[]; meta: PageMeta }> {
  const row = await getPageRow(userId, pageId)
  const content = templateContent(templateKey)
  const type = templateKey.toUpperCase() as NoteType
  const meta = await updateMeta(userId, pageId, { type })
  if (content.length === 0) return { version: row.version, content: row.content, meta }
  const saved = await saveContent(userId, pageId, row.version, content)
  return { version: saved.version, content: parseContent(content), meta: { ...meta, version: saved.version, updatedAt: saved.updatedAt } }
}

async function liveSubtree(tx: DbOrTx, userId: string, rootId: string): Promise<PageRow[]> {
  const rows = await tx.select().from(notePages).where(live(userId))
  const byParent = new Map<string, PageRow[]>()
  for (const r of rows) {
    if (r.parentId === null) continue
    const list = byParent.get(r.parentId) ?? []
    list.push(r)
    byParent.set(r.parentId, list)
  }
  const root = rows.find((r) => r.id === rootId)
  if (!root) throw notFound(MSG.notFound)
  const out: PageRow[] = []
  const stack = [root]
  while (stack.length > 0) {
    const r = stack.pop()!
    out.push(r) // parents before children
    stack.push(...(byParent.get(r.id) ?? []))
  }
  return out
}

/** NOTE-01: move within the tree (drag and drop / keyboard menu). `afterId` null = first child. */
export async function movePage(userId: string, input: { pageId: string; parentId: string | null; afterId: string | null }): Promise<void> {
  await db.transaction(async (tx) => {
    await lockNotebook(tx, userId)
    const sub = await liveSubtree(tx, userId, input.pageId)
    const page = sub[0]!
    if (page.databaseRowId !== null) throw invalid(MSG.rowBody)
    let newDepth = 0
    if (input.parentId !== null) {
      if (sub.some((r) => r.id === input.parentId)) throw invalid(MSG.cycle)
      const [parent] = isUuid(input.parentId)
        ? await tx.select({ depth: notePages.depth }).from(notePages).where(and(eq(notePages.id, input.parentId), visible(userId)))
        : []
      if (!parent) throw new AppError('CONFLICT', MSG.treeChanged)
      newDepth = parent.depth + 1
    }
    const height = Math.max(...sub.filter((r) => r.databaseRowId === null).map((r) => r.depth)) - page.depth
    if (newDepth + height > PAGE_MAX_DEPTH_INDEX) throw invalid(MSG.maxDepth)
    const position = await keyAt(tx, userId, input.parentId, input.afterId, page.id)
    const delta = newDepth - page.depth
    const keep = { updatedAt: sql`${notePages.updatedAt}` } // moving is not editing: "recent" stays honest
    if (delta !== 0 && sub.length > 1) {
      // row bodies (NOTE-17) keep the depth of their host page, so they move by the same delta
      await tx.update(notePages).set({ depth: sql`${notePages.depth} + ${delta}`, ...keep }).where(inArray(notePages.id, sub.slice(1).map((r) => r.id)))
    }
    await tx.update(notePages).set({ parentId: input.parentId, position, depth: newDepth, ...keep }).where(eq(notePages.id, page.id))
  })
}

/** NOTE-01: deep copy of the page and its sub-pages, placed right after the original. Links are copied; the
 *  pipeline state, favourite flag and AI-report binding are not. Databases on the pages (NOTE-17) are deep-copied
 *  too, with their row bodies. */
export async function duplicatePage(userId: string, pageId: string, copyTitle: (title: string) => string): Promise<{ id: string; count: number }> {
  return db.transaction(async (tx) => {
    await lockNotebook(tx, userId)
    const all = await liveSubtree(tx, userId, pageId)
    const source = all[0]!
    if (source.databaseRowId !== null) throw invalid(MSG.rowBody)
    const rows = all.filter((r) => r.databaseRowId === null)
    const bodies = all.filter((r) => r.databaseRowId !== null)
    const map = new Map<string, string>(all.map((r) => [r.id, randomUUID()]))
    const dbs = await tx
      .select()
      .from(noteDatabases)
      .where(and(inArray(noteDatabases.pageId, rows.map((r) => r.id)), isNull(noteDatabases.detachedAt)))
    for (const d of dbs) map.set(d.id, randomUUID()) // content remap: page ids and database ids are both uuids
    const rootPosition = await keyAt(tx, userId, source.parentId, source.id)
    const insertCopy = async (r: PageRow, extra: Partial<typeof notePages.$inferInsert> = {}): Promise<void> => {
      const isRoot = r.id === source.id
      const { systemKey: _systemKey, ...props } = r.props
      await tx.insert(notePages).values({
        id: map.get(r.id)!,
        userId,
        parentId: isRoot ? r.parentId : map.get(r.parentId!)!,
        depth: r.depth,
        position: isRoot ? rootPosition : r.position,
        type: r.type,
        title: isRoot ? copyTitle(r.title) : r.title,
        icon: r.icon,
        content: stripBlockIds(remapSubpageIds(r.content, map)),
        contentText: r.contentText,
        props,
        fullWidth: r.fullWidth,
        lastEditedBy: 'USER',
        ...extra,
      })
    }
    for (const r of rows) await insertCopy(r)
    const rowMap = new Map<string, string>()
    for (const d of dbs) for (const [from, to] of await copyDatabaseRows(tx, userId, d, map.get(d.pageId)!, map.get(d.id)!)) rowMap.set(from, to)
    for (const b of bodies) if (rowMap.has(b.databaseRowId!)) await insertCopy(b, { databaseRowId: rowMap.get(b.databaseRowId!)! })
    const links = await tx.select().from(noteLinks).where(inArray(noteLinks.pageId, rows.map((r) => r.id)))
    if (links.length > 0) {
      await tx.insert(noteLinks).values(links.map((l) => ({ pageId: map.get(l.pageId)!, entityType: l.entityType, entityId: l.entityId })))
    }
    return { id: map.get(source.id)!, count: rows.length }
  })
}

/** NOTE-12: soft delete of the page and all its sub-pages under one batch id. */
export async function softDelete(userId: string, pageId: string): Promise<{ batch: string; count: number; parentId: string | null }> {
  return db.transaction(async (tx) => {
    await lockNotebook(tx, userId)
    const rows = await liveSubtree(tx, userId, pageId)
    if (rows[0]!.databaseRowId !== null) throw invalid(MSG.rowBody)
    const batch = randomUUID()
    await tx
      .update(notePages)
      .set({ deletedAt: sql`now()`, deletedBatch: batch, isFavorite: false, updatedAt: sql`${notePages.updatedAt}` })
      .where(inArray(notePages.id, rows.map((r) => r.id)))
    return { batch, count: rows.length, parentId: rows[0]!.parentId }
  })
}

const trashed = (userId: string): SQL => and(eq(notePages.userId, userId), isNotNull(notePages.deletedAt))!

/** NOTE-12: one entry per delete (the root of each batch), newest first. */
export async function listTrash(userId: string): Promise<TrashItem[]> {
  const rows = await db
    .select({ id: notePages.id, parentId: notePages.parentId, title: notePages.title, icon: notePages.icon, type: notePages.type, deletedAt: notePages.deletedAt, batch: notePages.deletedBatch })
    .from(notePages)
    .where(and(trashed(userId), isNull(notePages.databaseRowId))) // row bodies go and come back with their host
  const byBatch = new Map<string, typeof rows>()
  for (const r of rows) {
    const key = r.batch ?? r.id
    byBatch.set(key, [...(byBatch.get(key) ?? []), r])
  }
  const out: TrashItem[] = []
  for (const [batch, group] of byBatch) {
    const ids = new Set(group.map((r) => r.id))
    for (const root of group.filter((r) => r.parentId === null || !ids.has(r.parentId))) {
      out.push({ id: root.id, title: root.title, icon: root.icon, type: root.type, deletedAt: iso(root.deletedAt!), batch, children: group.length - 1 })
    }
  }
  return out.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1))
}

async function batchRows(tx: DbOrTx, userId: string, batch: string): Promise<PageRow[]> {
  if (!isUuid(batch)) throw notFound(MSG.notFound)
  const rows = await tx.select().from(notePages).where(and(trashed(userId), eq(notePages.deletedBatch, batch)))
  if (rows.length === 0) throw notFound(MSG.notFound)
  return rows
}

/** NOTE-12: brings one delete back. The parent must be live (else: restore the parent first); the restored
 *  subtree goes back under it at the end of the list, with depths recomputed. */
export async function restoreBatch(userId: string, batch: string): Promise<{ ids: string[]; rootId: string }> {
  return db.transaction(async (tx) => {
    await lockNotebook(tx, userId)
    const rows = await batchRows(tx, userId, batch)
    const inBatch = new Set(rows.map((r) => r.id))
    const root = rows.find((r) => r.parentId === null || !inBatch.has(r.parentId))!
    let newDepth = 0
    if (root.parentId !== null) {
      const [parent] = await tx.select({ depth: notePages.depth }).from(notePages).where(and(eq(notePages.id, root.parentId), live(userId)))
      if (!parent) throw new AppError('CONFLICT', MSG.restoreParentDeleted)
      newDepth = parent.depth + 1
    }
    const delta = newDepth - root.depth
    if (Math.max(...rows.map((r) => r.depth)) + delta > PAGE_MAX_DEPTH_INDEX) throw new AppError('CONFLICT', MSG.restoreTooDeep)
    const position = await keyAt(tx, userId, root.parentId, undefined)
    const ids = rows.map((r) => r.id)
    const keep = { updatedAt: sql`${notePages.updatedAt}` }
    await tx.update(notePages).set({ deletedAt: null, deletedBatch: null, depth: sql`${notePages.depth} + ${delta}`, ...keep }).where(inArray(notePages.id, ids))
    await tx.update(notePages).set({ position, ...keep }).where(eq(notePages.id, root.id))
    return { ids, rootId: root.id }
  })
}

/**
 * NOTE-12: delete forever. Returns the storage keys of uploads that no remaining page uses, for the caller to
 * unlink (files a copy of the page still shows are re-homed to that copy instead).
 */
export async function purgeBatch(userId: string, batch: string | 'ALL'): Promise<{ count: number; storageKeys: string[] }> {
  return db.transaction(async (tx) => {
    await lockNotebook(tx, userId)
    const rows = batch === 'ALL' ? await tx.select().from(notePages).where(trashed(userId)) : await batchRows(tx, userId, batch)
    if (rows.length === 0) return { count: 0, storageKeys: [] }
    const ids = rows.map((r) => r.id)
    const owned = await tx.select().from(files).where(and(eq(files.userId, userId), inArray(files.pageId, ids)))
    const storageKeys: string[] = []
    for (const f of owned) {
      const [user] = await tx
        .select({ id: notePages.id })
        .from(notePages)
        .where(and(eq(notePages.userId, userId), sql`${notePages.id} not in ${ids}`, sql`${notePages.content}::text like ${`%/api/files/${f.id}%`}`))
        .limit(1)
      if (user) await tx.update(files).set({ pageId: user.id }).where(eq(files.id, f.id))
      else {
        await tx.delete(files).where(eq(files.id, f.id))
        storageKeys.push(f.storageKey)
      }
    }
    // children first is not needed: parent_id cascades, and every row of a batch is listed anyway
    await tx.delete(notePages).where(and(eq(notePages.userId, userId), inArray(notePages.id, ids)))
    return { count: rows.length, storageKeys }
  })
}

/* ───────────────────────────── search (NOTE-10) ───────────────────────────── */

export type SearchOpts = {
  type?: NoteType
  entityType?: NoteLinkEntity
  entityId?: string
  limit?: number
  titleOnly?: boolean
  /** NOTE-17: also find the bodies of live database rows (the search screen); off for pickers and the AI API */
  includeRowBodies?: boolean
}

function searchWhere(userId: string, query: string, opts: SearchOpts): { where: SQL; titleHit: SQL<boolean>; terms: string[] } {
  const terms = query.trim().split(/\s+/).filter(Boolean).slice(0, 8)
  const pattern = (term: string): string => `%${likeEscape(term)}%`
  const conds: (SQL | undefined)[] = [
    opts.includeRowBodies ? and(live(userId), sql`(${notePages.databaseRowId} is null or ${liveRowBody()})`) : visible(userId),
    isNote(),
  ]
  for (const term of terms) {
    conds.push(opts.titleOnly ? sql`${notePages.title} ilike ${pattern(term)}` : sql`(${notePages.title} ilike ${pattern(term)} or ${notePages.contentText} ilike ${pattern(term)})`)
  }
  if (opts.type) conds.push(eq(notePages.type, opts.type))
  if (opts.entityType && opts.entityId && isUuid(opts.entityId)) {
    conds.push(sql`exists (select 1 from ${noteLinks} where ${noteLinks.pageId} = ${notePages.id} and ${noteLinks.entityType} = ${opts.entityType} and ${noteLinks.entityId} = ${opts.entityId})`)
  }
  const titleHit = terms.length > 0 ? sql<boolean>`(${sql.join(terms.map((term) => sql`${notePages.title} ilike ${pattern(term)}`), sql` and `)})` : sql<boolean>`(${notePages.title} is null)` // always false, but not a constant (ORDER BY refuses those)
  return { where: and(...conds)!, titleHit, terms }
}

/** Title + body search (ILIKE on every word; Thai works because nothing is tokenised). Title hits first, then the
 *  most recently edited. An empty query lists the latest pages that match the filters. */
export async function searchRows(userId: string, query: string, opts: SearchOpts = {}): Promise<(SummaryRow & { matchedInTitle: boolean })[]> {
  const { where, titleHit } = searchWhere(userId, query.slice(0, 200), opts)
  return db
    .select({ ...summaryColumns, matchedInTitle: titleHit })
    .from(notePages)
    .where(where)
    .orderBy(desc(titleHit), desc(notePages.updatedAt))
    .limit(Math.min(Math.max(opts.limit ?? 30, 1), 100))
}

export async function searchHits(userId: string, query: string, opts: SearchOpts = {}): Promise<SearchHit[]> {
  const rows = await searchRows(userId, query, opts)
  if (rows.length === 0) return []
  const tree = await db.select({ id: notePages.id, parentId: notePages.parentId, title: notePages.title }).from(notePages).where(live(userId))
  const byId = new Map(tree.map((r) => [r.id, r]))
  const trail = (parentId: string | null): string[] => {
    const out: string[] = []
    for (let id = parentId, i = 0; id !== null && i < 12; i++) {
      const p = byId.get(id)
      if (!p) break
      out.unshift(p.title)
      id = p.parentId
    }
    return out
  }
  const first = query.trim().split(/\s+/)[0] ?? ''
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    icon: r.icon,
    type: r.type,
    trail: trail(r.parentId),
    snippet: snippetAround(r.contentText, first) || excerptOf(r.contentText, 140),
    matchedInTitle: r.matchedInTitle,
    updatedAt: iso(r.updatedAt),
  }))
}

/* ───────────────────────────── idea pipeline (NOTE-06) ───────────────────────────── */

export async function listIdeas(userId: string): Promise<IdeaCard[]> {
  const rows = await db.select(summaryColumns).from(notePages).where(and(live(userId), eq(notePages.type, 'IDEA'))).orderBy(desc(notePages.updatedAt))
  const links = await linksOfPages(userId, rows.map((r) => r.id))
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    icon: r.icon,
    status: (r.props.status ?? 'NEW') as IdeaStatus,
    conviction: r.props.conviction ?? null,
    symbols: r.props.symbols ?? [],
    excerpt: excerptOf(r.contentText, 110),
    updatedAt: iso(r.updatedAt),
    links: links.get(r.id) ?? [],
  }))
}

/* ───────────────────────────── editor lookups (NOTE-15, quick switcher, link picker) ───────────────────────────── */

export type LookupKind = LookupItem['kind']

/** Type-ahead over the owner's pages, the instruments table and their portfolios / goals / buckets. */
export async function lookup(userId: string, query: string, kinds: readonly LookupKind[], limit = 8): Promise<LookupItem[]> {
  const q = query.trim().slice(0, 100)
  const pat = `%${likeEscape(q)}%`
  const out: LookupItem[] = []
  if (kinds.includes('page')) {
    const rows = q === '' ? await listRecent(userId, limit) : await searchRows(userId, q, { limit })
    for (const r of rows) out.push({ kind: 'page', id: r.id, title: r.title, icon: r.icon, type: r.type, sublabel: q === '' ? undefined : snippetAround(r.contentText, q.split(/\s+/)[0] ?? '', 40) || undefined })
  }
  if (kinds.includes('instrument') && q !== '') {
    const rows = await db
      .select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name, market: instruments.market })
      .from(instruments)
      .where(and(ne(instruments.market, 'CASH'), sql`(${instruments.symbol} ilike ${pat} or ${instruments.name} ilike ${pat})`))
      .orderBy(desc(sql`${instruments.symbol} ilike ${`${likeEscape(q)}%`}`), instruments.symbol)
      .limit(limit)
    for (const r of rows) out.push({ kind: 'instrument', id: r.id, title: r.symbol, sublabel: r.name })
  }
  if (kinds.includes('portfolio')) {
    const rows = await db.select({ id: portfolios.id, name: portfolios.name, institution: portfolios.institution }).from(portfolios).where(and(eq(portfolios.userId, userId), q === '' ? undefined : sql`${portfolios.name} ilike ${pat}`)).limit(20)
    for (const r of rows) out.push({ kind: 'portfolio', id: r.id, title: r.name, sublabel: r.institution ?? undefined })
  }
  if (kinds.includes('goal')) {
    const rows = await db.select({ id: goals.id, name: goals.name, icon: goals.icon }).from(goals).where(and(eq(goals.userId, userId), q === '' ? undefined : sql`${goals.name} ilike ${pat}`)).limit(20)
    for (const r of rows) out.push({ kind: 'goal', id: r.id, title: r.name, icon: r.icon })
  }
  if (kinds.includes('bucket')) {
    const rows = await db.select({ id: buckets.id, name: buckets.name, icon: buckets.icon }).from(buckets).where(and(eq(buckets.userId, userId), q === '' ? undefined : sql`${buckets.name} ilike ${pat}`)).limit(20)
    for (const r of rows) out.push({ kind: 'bucket', id: r.id, title: r.name, icon: r.icon })
  }
  return out
}

/** Live titles for sub-page cards and mention chips (content stores ids only, so renames show everywhere). */
export async function resolveRefs(userId: string, pageIds: readonly string[], instrumentIds: readonly string[]): Promise<RefsResponse> {
  const pIds = [...new Set(pageIds.filter(isUuid))].slice(0, 200)
  const iIds = [...new Set(instrumentIds.filter(isUuid))].slice(0, 200)
  const [pages, ins] = await Promise.all([
    pIds.length ? db.select({ id: notePages.id, title: notePages.title, icon: notePages.icon, deletedAt: notePages.deletedAt }).from(notePages).where(and(eq(notePages.userId, userId), inArray(notePages.id, pIds))) : [],
    iIds.length ? db.select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name }).from(instruments).where(inArray(instruments.id, iIds)) : [],
  ])
  return {
    pages: Object.fromEntries(pages.map((p) => [p.id, { title: p.title, icon: p.icon, deleted: p.deletedAt !== null }])),
    instruments: Object.fromEntries(ins.map((i) => [i.id, { symbol: i.symbol, name: i.name }])),
  }
}

/**
 * One-off, idempotent: rewrites Buddhist-era years in the titles of generated pages (written by Claude or the
 * app, or of an AI / review type) to ค.ศ. — "9 ธ.ค. 2569" → "9 ธ.ค. 2026". Returns how many titles changed.
 */
export async function fixGeneratedTitleEra(userId: string): Promise<number> {
  const rows = await db
    .select({ id: notePages.id, title: notePages.title, type: notePages.type, lastEditedBy: notePages.lastEditedBy })
    .from(notePages)
    .where(and(eq(notePages.userId, userId), sql`${notePages.title} ~ '25[0-9]{2}'`))
  let changed = 0
  for (const r of rows) {
    if (r.lastEditedBy === 'USER' && r.type !== 'AI_RESEARCH' && r.type !== 'REVIEW') continue
    const title = toCeTitle(r.title)
    if (title === r.title) continue
    // keep updatedAt: a calendar fix is not an edit and must not reorder "แก้ล่าสุด"
    await db.update(notePages).set({ title, updatedAt: sql`${notePages.updatedAt}` }).where(and(eq(notePages.userId, userId), eq(notePages.id, r.id)))
    changed++
  }
  return changed
}

