/**
 * NOTE-17 databases inside note pages. Single-user port of planner-system's database services — no authz matrix,
 * audit or leases: every call checks that the database belongs to `userId` and that its page is not in the trash,
 * then writes inside one transaction (an advisory lock per database serialises order keys and limits). Row bodies
 * are ordinary note pages (`note_pages.database_row_id`, parent = the host page) — see ./row-pages.
 */
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm'
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'
import { db, type DbOrTx } from '@/db'
import { instruments, noteDatabases, noteDbColumns, noteDbRows, noteDbViews, notePages } from '@/db/schema'
import {
  DB_LIMITS as L,
  GROUPABLE_TYPES,
  cellText,
  convertColumn,
  defaultColumnName,
  normalizeCellInput,
  type CellRejectReason,
  type CellValue,
  type ColumnConfig,
  type DbColumnType,
  type DbViewType,
  type InstrumentRef,
  type ViewConfig,
} from '@/domain/note-db'
import { todayBkk } from '@/domain/dates'
import {
  rowExpectMatches,
  type ChangeColumnTypeResult,
  type ColumnResult,
  type CreateDatabaseResult,
  type CreateRowsResult,
  type DatabaseResponse,
  type DbColumnDTO,
  type DbRowDTO,
  type DbViewDTO,
  type DeleteBatchResult,
  type RenameDatabaseResult,
  type RestoreColumnBatchResult,
  type RestoreRowBatchResult,
  type RestoreViewBatchResult,
  type RevertColumnTypeResult,
  type UpdateRowResult,
  type ViewResult,
} from '@/modules/notes/database/contract'
import {
  DB_MSG,
  liveConfigSchema,
  numberConfigSchema,
  selectConfigSchema,
  type ChangeColumnTypeInput,
  type CreateColumnInput,
  type CreateDatabaseInput,
  type CreateRowsInput,
  type CreateViewInput,
  type DeleteRowsInput,
  type RenameDatabaseInput,
  type RevertColumnTypeInput,
  type UpdateColumnInput,
  type UpdateRowInput,
  type UpdateViewInput,
} from '@/modules/notes/database/schemas'
import { collectDatabaseIds } from '@/modules/notes/lib/content-text'
import { PAGE_TITLE_MAX, isUuid } from '@/modules/notes/lib/page-content'
import { compareKeys } from '@/modules/notes/lib/tree'
import { AppError, invalid, notFound } from '../../errors'
import { getInstrumentRefs, getLiveData } from './live'

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type DatabaseRow = typeof noteDatabases.$inferSelect
type ColumnRow = typeof noteDbColumns.$inferSelect
type ViewRow = typeof noteDbViews.$inferSelect
type RowRow = typeof noteDbRows.$inferSelect

export const MSG = {
  notFound: 'ไม่พบฐานข้อมูลนี้ — อาจถูกลบไปแล้ว',
  conflict: 'ข้อมูลถูกแก้จากที่อื่นแล้ว โหลดใหม่เพื่อดูฉบับล่าสุด',
  databasesPerPage: `หน้าหนึ่งมีฐานข้อมูลได้สูงสุด ${L.databasesPerPage} ชุด`,
  nested: 'สร้างฐานข้อมูลซ้อนในแถวของฐานข้อมูลไม่ได้',
  unknownColumn: 'ไม่พบคอลัมน์นี้ — อาจถูกลบไปแล้ว',
  titleColumn: 'คอลัมน์ชื่อเปลี่ยนชนิดหรือลบไม่ได้',
  liveColumn: 'คอลัมน์ข้อมูลสดแก้ค่าเองไม่ได้ — ค่ามาจากราคาและพอร์ตของคุณ',
  liveSource: 'เลือกคอลัมน์หุ้น/กองทุนที่จะดึงข้อมูลสด',
  badUrl: 'ลิงก์ต้องขึ้นต้นด้วย http://, https:// หรือ mailto:',
  badInstrument: 'ไม่พบหุ้น/กองทุนที่เลือก',
  duplicateIds: 'มีค่าซ้ำกันในช่องเดียว',
  lastView: 'ต้องมีอย่างน้อยหนึ่งมุมมอง',
  revertBlocked: 'ย้อนกลับไม่ได้ เพราะคอลัมน์ถูกแก้ไปแล้ว',
} as const

const TYPE_NAMES: Record<Exclude<DbColumnType, 'TITLE' | 'LIVE'>, string> = {
  TEXT: 'ข้อความ',
  NUMBER: 'ตัวเลข',
  SELECT: 'ตัวเลือก',
  MULTI_SELECT: 'หลายตัวเลือก',
  DATE: 'วันที่',
  CHECKBOX: 'ช่องติ๊ก',
  URL: 'ลิงก์',
  INSTRUMENT: 'หุ้น/กองทุน',
}
const LIVE_NAMES = {
  price: 'ราคาล่าสุด',
  dayChangePct: 'เปลี่ยนแปลงวันนี้ (%)',
  quantity: 'จำนวนที่ถือ',
  valueThb: 'มูลค่า (บาท)',
  unrealizedThb: 'กำไร/ขาดทุน (บาท)',
  unrealizedPct: 'กำไร/ขาดทุน (%)',
} as const
const VIEW_NAMES: Record<DbViewType, string> = { TABLE: 'ตาราง', KANBAN: 'บอร์ด', CALENDAR: 'ปฏิทิน' }
const DEFAULTS = { title: 'ชื่อ', status: 'สถานะ', date: 'วันที่', copy: (n: string) => `${n} (สำเนา)` }

// ── DTOs ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export const columnDTO = (c: ColumnRow): DbColumnDTO => ({
  id: c.id,
  type: c.type,
  name: c.name,
  config: c.config as ColumnConfig,
  position: c.position,
  version: c.version,
})

export const viewDTO = (v: ViewRow): DbViewDTO => ({
  id: v.id,
  type: v.type,
  name: v.name,
  config: v.config as ViewConfig,
  position: v.position,
  version: v.version,
})

export const rowDTO = (r: RowRow, hasBody: boolean): DbRowDTO => ({
  id: r.id,
  title: r.title,
  cells: r.cells as Record<string, CellValue>,
  position: r.position,
  version: r.version,
  hasBody,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
})

const byKey = (x: { id: string; position: string }, y: { id: string; position: string }): number =>
  compareKeys(x.position, y.position) || compareKeys(x.id, y.id)

const columnLike = (c: ColumnRow): { id: string; type: DbColumnType; config: ColumnConfig } => ({
  id: c.id,
  type: c.type,
  config: c.config as ColumnConfig,
})

const asJson = (v: object): Record<string, unknown> => v as Record<string, unknown>
const conflict = (target: 'database' | 'row' | 'column' | 'view', current: unknown): AppError =>
  new AppError('VERSION_CONFLICT', MSG.conflict, undefined, { target, current })

// ── repo ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const listColumns = async (tx: DbOrTx, databaseId: string): Promise<ColumnRow[]> =>
  (await tx.select().from(noteDbColumns).where(and(eq(noteDbColumns.databaseId, databaseId), isNull(noteDbColumns.deletedAt)))).sort(byKey)
const listAllColumns = (tx: DbOrTx, databaseId: string): Promise<ColumnRow[]> =>
  tx.select().from(noteDbColumns).where(eq(noteDbColumns.databaseId, databaseId))
const listViews = async (tx: DbOrTx, databaseId: string): Promise<ViewRow[]> =>
  (await tx.select().from(noteDbViews).where(and(eq(noteDbViews.databaseId, databaseId), isNull(noteDbViews.deletedAt)))).sort(byKey)
const listRows = async (tx: DbOrTx, databaseId: string): Promise<RowRow[]> =>
  (await tx.select().from(noteDbRows).where(and(eq(noteDbRows.databaseId, databaseId), isNull(noteDbRows.deletedAt)))).sort(byKey)
const listAllRows = async (tx: DbOrTx, databaseId: string): Promise<RowRow[]> =>
  (await tx.select().from(noteDbRows).where(eq(noteDbRows.databaseId, databaseId))).sort(byKey)

/** Rows whose body page has something written in it. */
async function hasBodyOf(tx: DbOrTx, rowIds: readonly string[]): Promise<Set<string>> {
  if (rowIds.length === 0) return new Set()
  const rows = await tx
    .select({ rowId: notePages.databaseRowId })
    .from(notePages)
    .where(and(inArray(notePages.databaseRowId, [...rowIds]), sql`(${notePages.contentText} <> '' or ${notePages.content}::text like '%"type":"image"%')`))
  return new Set(rows.map((r) => r.rowId!))
}

async function rowDTOs(tx: DbOrTx, rows: readonly RowRow[]): Promise<DbRowDTO[]> {
  const withBody = await hasBodyOf(
    tx,
    rows.map((r) => r.id),
  )
  return rows.map((r) => rowDTO(r, withBody.has(r.id)))
}

// ── access ───────────────────────────────────────────────────────────────────────────────────────────────────────

async function lockDatabase(tx: Tx, databaseId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`notedb:${databaseId}`}))`)
}

/** The owner's database whose page is live (not in the trash); `lock` serialises writers of this database. */
export async function requireDatabase(tx: DbOrTx, userId: string, databaseId: string, opts: { lock?: boolean } = {}): Promise<DatabaseRow> {
  if (!isUuid(databaseId)) throw notFound(MSG.notFound)
  if (opts.lock) await lockDatabase(tx as Tx, databaseId)
  const [row] = await tx
    .select({ database: noteDatabases })
    .from(noteDatabases)
    .innerJoin(notePages, eq(notePages.id, noteDatabases.pageId))
    .where(and(eq(noteDatabases.id, databaseId), eq(noteDatabases.userId, userId), isNull(notePages.deletedAt)))
  if (!row) throw notFound(MSG.notFound)
  return row.database
}

async function requireRow(tx: Tx, userId: string, rowId: string, opts: { lock?: boolean } = {}): Promise<{ database: DatabaseRow; row: RowRow }> {
  const [r] = isUuid(rowId) ? await tx.select().from(noteDbRows).where(and(eq(noteDbRows.id, rowId), isNull(noteDbRows.deletedAt))) : []
  if (!r) throw notFound(MSG.notFound)
  const database = await requireDatabase(tx, userId, r.databaseId, opts)
  if (!opts.lock) return { database, row: r }
  const [fresh] = await tx.select().from(noteDbRows).where(and(eq(noteDbRows.id, rowId), isNull(noteDbRows.deletedAt)))
  if (!fresh) throw notFound(MSG.notFound)
  return { database, row: fresh }
}

async function requireColumn(tx: Tx, userId: string, columnId: string): Promise<{ database: DatabaseRow; column: ColumnRow }> {
  const [c] = isUuid(columnId) ? await tx.select().from(noteDbColumns).where(and(eq(noteDbColumns.id, columnId), isNull(noteDbColumns.deletedAt))) : []
  if (!c) throw notFound(MSG.unknownColumn)
  const database = await requireDatabase(tx, userId, c.databaseId, { lock: true })
  const [fresh] = await tx.select().from(noteDbColumns).where(and(eq(noteDbColumns.id, columnId), isNull(noteDbColumns.deletedAt)))
  if (!fresh) throw notFound(MSG.unknownColumn)
  return { database, column: fresh }
}

async function requireView(tx: Tx, userId: string, viewId: string): Promise<{ database: DatabaseRow; view: ViewRow }> {
  const [v] = isUuid(viewId) ? await tx.select().from(noteDbViews).where(and(eq(noteDbViews.id, viewId), isNull(noteDbViews.deletedAt))) : []
  if (!v) throw notFound(MSG.notFound)
  const database = await requireDatabase(tx, userId, v.databaseId, { lock: true })
  return { database, view: v }
}

// ── order keys ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Key among `siblings` (sorted): undefined = last, null = first, id = right after it (unknown id → last). Equal
 * neighbour keys → the whole level is re-keyed first through `rekey`.
 */
async function keyAmong(
  siblings: { id: string; position: string }[],
  afterId: string | null | undefined,
  rekey: (id: string, position: string) => Promise<void>,
): Promise<string> {
  const found = typeof afterId === 'string' ? siblings.findIndex((s) => s.id === afterId) : -2
  const index = afterId === undefined || found === -1 ? siblings.length - 1 : afterId === null ? -1 : found
  const between = (): string => generateKeyBetween(siblings[index]?.position ?? null, siblings[index + 1]?.position ?? null)
  try {
    return between()
  } catch {
    const keys = generateNKeysBetween(null, null, siblings.length)
    for (const [i, s] of siblings.entries()) {
      s.position = keys[i]!
      await rekey(s.id, s.position)
    }
    return between()
  }
}

const rowKey = (tx: Tx, siblings: { id: string; position: string }[], afterId: string | null | undefined): Promise<string> =>
  keyAmong(siblings, afterId, async (id, position) => {
    await tx.update(noteDbRows).set({ position, updatedAt: sql`${noteDbRows.updatedAt}` }).where(eq(noteDbRows.id, id))
  })
const columnKey = (tx: Tx, siblings: { id: string; position: string }[], afterId: string | null | undefined): Promise<string> =>
  keyAmong(siblings, afterId, async (id, position) => {
    await tx.update(noteDbColumns).set({ position }).where(eq(noteDbColumns.id, id))
  })
const viewKey = (tx: Tx, siblings: { id: string; position: string }[], afterId: string | null | undefined): Promise<string> =>
  keyAmong(siblings, afterId, async (id, position) => {
    await tx.update(noteDbViews).set({ position }).where(eq(noteDbViews.id, id))
  })

// ── reads ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The whole database (one query per table) + instrument refs and live values for INSTRUMENT / LIVE columns. */
export async function loadResponse(tx: DbOrTx, userId: string, database: DatabaseRow): Promise<DatabaseResponse> {
  const [columns, views, rows] = await Promise.all([listColumns(tx, database.id), listViews(tx, database.id), listRows(tx, database.id)])
  const instrumentCols = columns.filter((c) => c.type === 'INSTRUMENT').map((c) => c.id)
  const ids = new Set<string>()
  for (const r of rows) for (const c of instrumentCols) if (typeof r.cells[c] === 'string') ids.add(r.cells[c] as string)
  const hasLive = columns.some((c) => c.type === 'LIVE')
  const [refs, live, withBody] = await Promise.all([
    getInstrumentRefs([...ids]),
    hasLive ? getLiveData(userId, [...ids]) : Promise.resolve({ live: {}, priceAsOf: null }),
    hasBodyOf(
      tx,
      rows.map((r) => r.id),
    ),
  ])
  return {
    id: database.id,
    pageId: database.pageId,
    title: database.title,
    version: database.version,
    columns: columns.map(columnDTO),
    views: views.map(viewDTO),
    rows: rows.map((r) => rowDTO(r, withBody.has(r.id))),
    instruments: refs,
    live: live.live,
    priceAsOf: live.priceAsOf,
  }
}

/** GET /api/notes/[id]/databases/[databaseId]: the database must live on that page. */
export async function getDatabase(userId: string, ids: { pageId: string; databaseId: string }): Promise<DatabaseResponse> {
  const database = await requireDatabase(db, userId, ids.databaseId)
  if (database.pageId !== ids.pageId) throw notFound(MSG.notFound)
  return loadResponse(db, userId, database)
}

/** The attached databases of a page (Markdown export, duplicate). */
export async function listPageDatabases(userId: string, pageId: string, tx: DbOrTx = db): Promise<DatabaseRow[]> {
  return tx.select().from(noteDatabases).where(and(eq(noteDatabases.userId, userId), eq(noteDatabases.pageId, pageId)))
}

// ── database ─────────────────────────────────────────────────────────────────────────────────────────────────────

function statusOptions(): { id: string; name: string; color: 'grey' | 'sky' | 'mint' }[] {
  return [
    { id: randomUUID(), name: 'ยังไม่เริ่ม', color: 'grey' },
    { id: randomUUID(), name: 'กำลังทำ', color: 'sky' },
    { id: randomUUID(), name: 'เสร็จแล้ว', color: 'mint' },
  ]
}

function defaultConfig(type: DbColumnType): Record<string, unknown> {
  if (type === 'SELECT' || type === 'MULTI_SELECT') return { options: [] }
  if (type === 'NUMBER') return { decimals: null, thousands: true }
  return {}
}

const viewName = (type: DbViewType, n: number): string => (n <= 1 ? VIEW_NAMES[type] : `${VIEW_NAMES[type]} ${n}`)

/** The host page must be the owner's live page, not a row body (no nested databases), with room for one more. */
export async function lockHostPage(tx: Tx, userId: string, pageId: string): Promise<void> {
  const [page] = isUuid(pageId)
    ? await tx
        .select({ id: notePages.id, databaseRowId: notePages.databaseRowId })
        .from(notePages)
        .where(and(eq(notePages.id, pageId), eq(notePages.userId, userId), isNull(notePages.deletedAt)))
        .for('update')
    : []
  if (!page) throw notFound('ไม่พบหน้าโน้ตนี้')
  if (page.databaseRowId !== null) throw invalid(MSG.nested)
  const [n] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(noteDatabases)
    .where(and(eq(noteDatabases.pageId, pageId), isNull(noteDatabases.detachedAt)))
  if ((n?.n ?? 0) >= L.databasesPerPage) throw invalid(MSG.databasesPerPage)
}

/** Default columns (ชื่อ · สถานะ · วันที่), the first view and three empty rows. */
export async function createDatabase(userId: string, input: CreateDatabaseInput): Promise<CreateDatabaseResult> {
  return db.transaction(async (tx) => {
    await lockHostPage(tx, userId, input.pageId)
    const [database] = await tx.insert(noteDatabases).values({ userId, pageId: input.pageId, title: '' }).returning()
    const keys = generateNKeysBetween(null, null, 3)
    const cols = await tx
      .insert(noteDbColumns)
      .values([
        { databaseId: database!.id, type: 'TITLE', name: DEFAULTS.title, position: keys[0]! },
        { databaseId: database!.id, type: 'SELECT', name: DEFAULTS.status, position: keys[1]!, config: { options: statusOptions() } },
        { databaseId: database!.id, type: 'DATE', name: DEFAULTS.date, position: keys[2]! },
      ])
      .returning()
    const status = cols.find((c) => c.type === 'SELECT')!
    const date = cols.find((c) => c.type === 'DATE')!
    const config: ViewConfig =
      input.view === 'KANBAN' ? { groupByColumnId: status.id } : input.view === 'CALENDAR' ? { dateColumnId: date.id } : {}
    await tx.insert(noteDbViews).values({
      databaseId: database!.id,
      type: input.view,
      name: viewName(input.view, 1),
      config: asJson(config),
      position: generateKeyBetween(null, null),
    })
    if (input.view !== 'CALENDAR') {
      const rowKeys = generateNKeysBetween(null, null, 3)
      await tx.insert(noteDbRows).values(rowKeys.map((position) => ({ databaseId: database!.id, title: '', position })))
    }
    return { databaseId: database!.id, database: await loadResponse(tx, userId, database!) }
  })
}

export async function renameDatabase(userId: string, input: RenameDatabaseInput): Promise<RenameDatabaseResult> {
  return db.transaction(async (tx) => {
    const database = await requireDatabase(tx, userId, input.databaseId)
    const [row] = await tx
      .update(noteDatabases)
      .set({ title: input.title, version: sql`${noteDatabases.version} + 1` })
      .where(and(eq(noteDatabases.id, database.id), eq(noteDatabases.version, input.baseVersion)))
      .returning()
    if (!row) {
      const [cur] = await tx.select().from(noteDatabases).where(eq(noteDatabases.id, database.id))
      throw conflict('database', { id: cur!.id, title: cur!.title, version: cur!.version })
    }
    return { databaseId: row.id, title: row.title, version: row.version }
  })
}

// ── cells ────────────────────────────────────────────────────────────────────────────────────────────────────────

function reasonMessage(reason: CellRejectReason): string {
  switch (reason) {
    case 'TITLE':
      return MSG.titleColumn
    case 'READONLY':
      return MSG.liveColumn
    case 'TOO_LONG':
      return DB_MSG.text
    case 'URL':
      return MSG.badUrl
    case 'DUPLICATE':
      return MSG.duplicateIds
    case 'TOO_MANY':
      return DB_MSG.multi
    default:
      return DB_MSG.badValue
  }
}

/** Validate the sent keys against the live columns (unknown / deleted → VALIDATION) and merge them into `stored`. */
function mergeCells(stored: Record<string, unknown>, patch: Record<string, unknown>, live: ReadonlyMap<string, ColumnRow>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...stored }
  for (const [key, value] of Object.entries(patch)) {
    const col = live.get(key)
    if (!col) throw invalid(MSG.unknownColumn)
    const res = normalizeCellInput(columnLike(col), value)
    if (!res.ok) throw invalid(reasonMessage(res.reason))
    if (res.value === null) delete next[key]
    else next[key] = res.value
  }
  return next
}

/** INSTRUMENT cells must name existing instruments. */
async function assertInstruments(tx: DbOrTx, cellsList: readonly Record<string, unknown>[], live: ReadonlyMap<string, ColumnRow>): Promise<void> {
  const ids = new Set<string>()
  for (const cells of cellsList)
    for (const [k, v] of Object.entries(cells)) if (live.get(k)?.type === 'INSTRUMENT' && typeof v === 'string' && v.trim() !== '') ids.add(v.trim())
  if (ids.size === 0) return
  if ([...ids].some((id) => !isUuid(id))) throw invalid(MSG.badInstrument)
  const found = await tx.select({ id: instruments.id }).from(instruments).where(inArray(instruments.id, [...ids]))
  if (found.length !== ids.size) throw invalid(MSG.badInstrument)
}

const columnMap = async (tx: DbOrTx, databaseId: string): Promise<Map<string, ColumnRow>> =>
  new Map((await listColumns(tx, databaseId)).map((c) => [c.id, c]))

// ── rows ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** ≤ 50 rows per call, ≤ 500 live rows; consecutive rows with the same anchor keep their order. */
export async function createRows(userId: string, input: CreateRowsInput): Promise<CreateRowsResult> {
  return db.transaction(async (tx) => {
    const database = await requireDatabase(tx, userId, input.databaseId, { lock: true })
    const siblings = (await listRows(tx, database.id)).map((r) => ({ id: r.id, position: r.position }))
    if (siblings.length + input.rows.length > L.rows) throw invalid(DB_MSG.rows)
    const live = await columnMap(tx, database.id)
    const prepared = input.rows.map((r) => ({ title: r.title ?? '', cells: mergeCells({}, r.cells ?? {}, live) }))
    await assertInstruments(
      tx,
      prepared.map((p) => p.cells),
      live,
    )
    const values: (typeof noteDbRows.$inferInsert)[] = []
    let prevAfter: string | null | undefined
    let prevId: string | undefined
    for (const [i, r] of prepared.entries()) {
      const want = input.rows[i]!.afterRowId
      const anchor = i > 0 && want === prevAfter && want !== undefined ? prevId : want
      const position = await rowKey(tx, siblings, anchor)
      const id = randomUUID()
      values.push({ id, databaseId: database.id, title: r.title, cells: r.cells, position })
      siblings.push({ id, position })
      siblings.sort(byKey)
      prevAfter = want
      prevId = id
    }
    const inserted = await tx.insert(noteDbRows).values(values).returning()
    const byId = new Map(inserted.map((r) => [r.id, r]))
    return { rows: values.map((v) => rowDTO(byId.get(v.id!)!, false)) }
  })
}

/** Copy of the row (title + cells, not its body) right below it. */
export async function duplicateRow(userId: string, input: { rowId: string }): Promise<CreateRowsResult> {
  return db.transaction(async (tx) => {
    const { database, row } = await requireRow(tx, userId, input.rowId, { lock: true })
    const siblings = (await listRows(tx, database.id)).map((r) => ({ id: r.id, position: r.position }))
    if (siblings.length + 1 > L.rows) throw invalid(DB_MSG.rows)
    const position = await rowKey(tx, siblings, row.id)
    const [copy] = await tx.insert(noteDbRows).values({ databaseId: database.id, title: row.title, cells: row.cells, position }).returning()
    return { rows: [rowDTO(copy!, false)] }
  })
}

/** Merge only sent cell keys (`null` clears); optional move; version check (rebased when `expect` still holds). */
export async function updateRow(userId: string, input: UpdateRowInput): Promise<UpdateRowResult> {
  return db.transaction(async (tx) => {
    const { database, row } = await requireRow(tx, userId, input.rowId, { lock: true })
    const set: Partial<typeof noteDbRows.$inferInsert> = {}
    if (input.title !== undefined) set.title = input.title
    if (input.cells !== undefined) {
      const live = await columnMap(tx, database.id)
      set.cells = mergeCells(row.cells, input.cells, live)
      await assertInstruments(tx, [input.cells], live)
    }
    if (input.move !== undefined) {
      const siblings = (await listRows(tx, database.id)).filter((r) => r.id !== row.id).map((r) => ({ id: r.id, position: r.position }))
      set.position = await rowKey(tx, siblings, input.move.afterRowId)
    }
    const baseVersion =
      row.version !== input.baseVersion && input.expect && rowExpectMatches(row, input, input.expect) ? row.version : input.baseVersion
    const [updated] = await tx
      .update(noteDbRows)
      .set({ ...set, version: sql`${noteDbRows.version} + 1` })
      .where(and(eq(noteDbRows.id, row.id), eq(noteDbRows.version, baseVersion), isNull(noteDbRows.deletedAt)))
      .returning()
    if (!updated) {
      const [cur] = await tx.select().from(noteDbRows).where(eq(noteDbRows.id, row.id))
      throw conflict('row', (await rowDTOs(tx, [cur!]))[0])
    }
    if (input.title !== undefined) {
      // the body page carries the row title (search hits, breadcrumb, the full-page view)
      await tx
        .update(notePages)
        .set({ title: updated.title.slice(0, PAGE_TITLE_MAX), updatedAt: sql`${notePages.updatedAt}` })
        .where(eq(notePages.databaseRowId, updated.id))
    }
    return { row: (await rowDTOs(tx, [updated]))[0]! }
  })
}

/** Soft delete in one batch (undo = restoreRowBatch). Body pages stay — a deleted row hides its body everywhere. */
export async function deleteRows(userId: string, input: DeleteRowsInput): Promise<DeleteBatchResult> {
  return db.transaction(async (tx) => {
    const ids = [...new Set(input.rowIds)]
    const found = await tx
      .select({ id: noteDbRows.id, databaseId: noteDbRows.databaseId })
      .from(noteDbRows)
      .where(and(inArray(noteDbRows.id, ids), isNull(noteDbRows.deletedAt)))
    const dbIds = new Set(found.map((r) => r.databaseId))
    if (found.length !== ids.length || dbIds.size !== 1) throw notFound(MSG.notFound) // all-or-nothing
    await requireDatabase(tx, userId, [...dbIds][0]!, { lock: true })
    const batch = randomUUID()
    await tx
      .update(noteDbRows)
      .set({ deletedAt: sql`now()`, deletedBatch: batch, updatedAt: sql`${noteDbRows.updatedAt}` })
      .where(and(inArray(noteDbRows.id, ids), isNull(noteDbRows.deletedAt)))
    return { batch }
  })
}

type BatchTable = typeof noteDbRows | typeof noteDbColumns | typeof noteDbViews

/** The database of a deleted batch (one database per batch), authorised and locked. */
async function requireBatch(tx: Tx, userId: string, table: BatchTable, batch: string): Promise<{ database: DatabaseRow; ids: string[] }> {
  const rows = isUuid(batch) ? await tx.select({ id: table.id, databaseId: table.databaseId }).from(table).where(eq(table.deletedBatch, batch)) : []
  const dbIds = new Set(rows.map((r) => r.databaseId))
  if (rows.length === 0 || dbIds.size !== 1) throw notFound(MSG.notFound)
  const database = await requireDatabase(tx, userId, [...dbIds][0]!, { lock: true })
  return { database, ids: rows.map((r) => r.id) }
}

export async function restoreRowBatch(userId: string, input: { batch: string }): Promise<RestoreRowBatchResult> {
  return db.transaction(async (tx) => {
    const { database, ids } = await requireBatch(tx, userId, noteDbRows, input.batch)
    if ((await listRows(tx, database.id)).length + ids.length > L.rows) throw invalid(DB_MSG.rows)
    const restored = await tx
      .update(noteDbRows)
      .set({ deletedAt: null, deletedBatch: null, updatedAt: sql`${noteDbRows.updatedAt}` })
      .where(inArray(noteDbRows.id, ids))
      .returning()
    return { rows: await rowDTOs(tx, restored.sort(byKey)) }
  })
}

// ── columns ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A column's config validated against its type; new options get server ids. LIVE needs a live INSTRUMENT source. */
function checkedConfig(type: DbColumnType, config: unknown, columns: readonly ColumnRow[]): Record<string, unknown> {
  if (type === 'SELECT' || type === 'MULTI_SELECT') {
    const p = selectConfigSchema.safeParse(config)
    if (!p.success) throw invalid(p.error.issues[0]?.message ?? DB_MSG.badValue)
    const options = p.data.options.map((o) => ({ id: o.id ?? randomUUID(), name: o.name, color: o.color }))
    if (new Set(options.map((o) => o.id)).size !== options.length) throw invalid(MSG.duplicateIds)
    return { options }
  }
  if (type === 'NUMBER') {
    const p = numberConfigSchema.safeParse(config)
    if (!p.success) throw invalid(DB_MSG.badValue)
    return p.data
  }
  if (type === 'LIVE') {
    const p = liveConfigSchema.safeParse(config)
    if (!p.success || !columns.some((c) => c.id === p.data.sourceColumnId && c.type === 'INSTRUMENT')) throw invalid(MSG.liveSource)
    return p.data
  }
  if (typeof config !== 'object' || config === null || Object.keys(config).length > 0) throw invalid(DB_MSG.badValue)
  return {}
}

async function insertColumn(
  tx: Tx,
  databaseId: string,
  v: { type: DbColumnType; name: string; config: Record<string, unknown>; afterId: string | null | undefined },
): Promise<ColumnRow> {
  const live = await listColumns(tx, databaseId)
  if (live.length >= L.columns) throw invalid(DB_MSG.columns)
  const position = await columnKey(
    tx,
    live.map((c) => ({ id: c.id, position: c.position })),
    v.afterId,
  )
  const [col] = await tx.insert(noteDbColumns).values({ databaseId, type: v.type, name: v.name.slice(0, L.name), config: v.config, position }).returning()
  return col!
}

/** Default name per type; ≤ 30 columns. LIVE columns come with `{ sourceColumnId, field }`. */
export async function createColumn(userId: string, input: CreateColumnInput): Promise<ColumnResult> {
  return db.transaction(async (tx) => {
    const database = await requireDatabase(tx, userId, input.databaseId, { lock: true })
    const columns = await listColumns(tx, database.id)
    const config = input.type === 'LIVE' ? checkedConfig('LIVE', input.config, columns) : defaultConfig(input.type)
    const base = input.type === 'LIVE' ? LIVE_NAMES[(config as { field: keyof typeof LIVE_NAMES }).field] : TYPE_NAMES[input.type]
    const col = await insertColumn(tx, database.id, {
      type: input.type,
      name: input.name ?? defaultColumnName(base, columns.map((c) => c.name)),
      config,
      afterId: input.afterColumnId,
    })
    return { column: columnDTO(col) }
  })
}

/** Rename / config (a shorter option list = delete options) / move; version check. */
export async function updateColumn(userId: string, input: UpdateColumnInput): Promise<ColumnResult> {
  return db.transaction(async (tx) => {
    const { database, column } = await requireColumn(tx, userId, input.columnId)
    const set: Partial<typeof noteDbColumns.$inferInsert> = {}
    if (input.name !== undefined) set.name = input.name
    if (input.config !== undefined) set.config = checkedConfig(column.type, input.config, await listColumns(tx, database.id))
    if (input.afterColumnId !== undefined) {
      const siblings = (await listColumns(tx, database.id)).filter((c) => c.id !== column.id).map((c) => ({ id: c.id, position: c.position }))
      set.position = await columnKey(tx, siblings, input.afterColumnId)
    }
    const [updated] = await tx
      .update(noteDbColumns)
      .set({ ...set, version: sql`${noteDbColumns.version} + 1` })
      .where(and(eq(noteDbColumns.id, column.id), eq(noteDbColumns.version, input.baseVersion)))
      .returning()
    if (!updated) {
      const [cur] = await tx.select().from(noteDbColumns).where(eq(noteDbColumns.id, column.id))
      throw conflict('column', columnDTO(cur!))
    }
    return { column: columnDTO(updated) }
  })
}

/** Copy of the column with its values, placed right after it. */
export async function duplicateColumn(userId: string, input: { columnId: string }): Promise<ColumnResult> {
  return db.transaction(async (tx) => {
    const { database, column: src } = await requireColumn(tx, userId, input.columnId)
    if (src.type === 'TITLE') throw invalid(MSG.titleColumn)
    const names = (await listColumns(tx, database.id)).map((c) => c.name)
    const col = await insertColumn(tx, database.id, {
      type: src.type,
      name: defaultColumnName(DEFAULTS.copy(src.name).slice(0, L.name), names),
      config: src.config,
      afterId: src.id,
    })
    // an additive key on every row (live and deleted): updateRow merges keys, so no version bump is needed
    await tx.execute(sql`
      update note_db_rows set cells = cells || jsonb_build_object(${col.id}::text, cells -> ${src.id}::text)
      where database_id = ${database.id} and cells ? ${src.id}::text`)
    return { column: columnDTO(col) }
  })
}

/** Write `values` (rowId → value | null = delete) of one column; bumps versions; returns the changed live rows. */
async function writeColumnValues(tx: Tx, columnId: string, values: Map<string, CellValue | null>): Promise<RowRow[]> {
  if (values.size === 0) return []
  const payload = JSON.stringify(Object.fromEntries(values))
  const changed = await tx.execute<{ id: string }>(sql`
    update note_db_rows r
    set cells = case when v.val = 'null'::jsonb then r.cells - ${columnId}::text
                     else jsonb_set(r.cells, array[${columnId}::text], v.val) end,
        version = r.version + 1, updated_at = now()
    from jsonb_each(${payload}::jsonb) v(id, val)
    where r.id = v.id::uuid
    returning r.id`)
  const ids = changed.map((r) => r.id)
  if (ids.length === 0) return []
  return (await tx.select().from(noteDbRows).where(and(inArray(noteDbRows.id, ids), isNull(noteDbRows.deletedAt)))).sort(byKey)
}

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Instruments a conversion may need: the ones referenced by an INSTRUMENT column, or matching texts by symbol. */
async function instrumentsFor(tx: DbOrTx, col: ColumnRow, toType: DbColumnType, rows: readonly RowRow[]): Promise<Map<string, InstrumentRef>> {
  const out = new Map<string, InstrumentRef>()
  if (col.type === 'INSTRUMENT') {
    const ids = rows.map((r) => r.cells[col.id]).filter((v): v is string => typeof v === 'string' && isUuid(v))
    if (ids.length > 0) {
      for (const r of await tx.select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name }).from(instruments).where(inArray(instruments.id, [...new Set(ids)])))
        out.set(r.id, { symbol: r.symbol, name: r.name })
    }
  } else if (toType === 'INSTRUMENT') {
    const texts = [...new Set(rows.map((r) => cellText(columnLike(col), r.cells[col.id]).trim().toUpperCase()).filter(Boolean))].slice(0, L.rows)
    if (texts.length > 0) {
      for (const r of await tx
        .select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name })
        .from(instruments)
        .where(inArray(sql`upper(${instruments.symbol})`, texts)))
        out.set(r.id, { symbol: r.symbol, name: r.name })
    }
  }
  return out
}

/** Convert every row (live and deleted) in one transaction; the result carries what `revertColumnType` needs. */
export async function changeColumnType(userId: string, input: ChangeColumnTypeInput): Promise<ChangeColumnTypeResult> {
  return db.transaction(async (tx) => {
    const { database, column: col } = await requireColumn(tx, userId, input.columnId)
    if (col.type === 'TITLE') throw invalid(MSG.titleColumn)
    if (col.type === 'LIVE' || input.type === 'LIVE') throw invalid(MSG.liveColumn)
    if (col.version !== input.baseVersion) throw conflict('column', columnDTO(col))
    const rows = await listAllRows(tx, database.id)
    const res = convertColumn(
      columnLike(col),
      input.type,
      rows.map((r) => ({ id: r.id, title: r.title, cells: r.cells, position: r.position })),
      { today: todayBkk(), instruments: await instrumentsFor(tx, col, input.type, rows), newId: () => randomUUID() },
    )
    const previousValues: Record<string, CellValue> = {}
    const changes = new Map<string, CellValue | null>()
    for (const r of rows) {
      const stored = r.cells[col.id]
      if (stored !== undefined && stored !== null) previousValues[r.id] = stored as CellValue
      const next = res.values.get(r.id) ?? null
      if (!sameValue(stored, next)) changes.set(r.id, next)
    }
    const [updated] = await tx
      .update(noteDbColumns)
      .set({ type: input.type, config: asJson(res.config), version: sql`${noteDbColumns.version} + 1` })
      .where(eq(noteDbColumns.id, col.id))
      .returning()
    const changed = await writeColumnValues(tx, col.id, changes)
    return {
      column: columnDTO(updated!),
      rows: await rowDTOs(tx, changed),
      previous: { type: col.type, config: col.config as ColumnConfig, columnVersion: updated!.version, values: previousValues },
    }
  })
}

/** Undo of a type change: the column must be untouched since (`previous.columnVersion`); every value re-validated. */
export async function revertColumnType(userId: string, input: RevertColumnTypeInput): Promise<RevertColumnTypeResult> {
  return db.transaction(async (tx) => {
    const { database, column: col } = await requireColumn(tx, userId, input.columnId)
    const prev = input.previous
    if (col.type === 'TITLE' || prev.type === 'TITLE') throw invalid(MSG.titleColumn)
    if (prev.type === 'LIVE') throw invalid(MSG.liveColumn)
    if (col.version !== prev.columnVersion) throw new AppError('VERSION_CONFLICT', MSG.revertBlocked, undefined, { target: 'column', current: columnDTO(col) })
    const config = checkedConfig(prev.type, prev.config, await listColumns(tx, database.id))
    const rows = await listAllRows(tx, database.id)
    const known = new Set(rows.map((r) => r.id))
    const target = { id: col.id, type: prev.type, config: config as ColumnConfig }
    const wanted = new Map<string, CellValue | null>()
    for (const [rowId, value] of Object.entries(prev.values)) {
      if (!known.has(rowId)) throw invalid(DB_MSG.badValue)
      const res = normalizeCellInput(target, value)
      if (!res.ok) throw invalid(reasonMessage(res.reason))
      wanted.set(rowId, res.value)
    }
    const changes = new Map<string, CellValue | null>()
    for (const r of rows) {
      const next = wanted.get(r.id) ?? null
      if (!sameValue(r.cells[col.id], next)) changes.set(r.id, next)
    }
    const [updated] = await tx
      .update(noteDbColumns)
      .set({ type: prev.type, config, version: sql`${noteDbColumns.version} + 1` })
      .where(eq(noteDbColumns.id, col.id))
      .returning()
    const changed = await writeColumnValues(tx, col.id, changes)
    return { column: columnDTO(updated!), rows: await rowDTOs(tx, changed) }
  })
}

/** Soft delete with a batch (undo = restoreColumnBatch); the values stay in the rows. TITLE cannot go. */
export async function deleteColumn(userId: string, input: { columnId: string }): Promise<DeleteBatchResult> {
  return db.transaction(async (tx) => {
    const { column } = await requireColumn(tx, userId, input.columnId)
    if (column.type === 'TITLE') throw invalid(MSG.titleColumn)
    const batch = randomUUID()
    await tx.update(noteDbColumns).set({ deletedAt: sql`now()`, deletedBatch: batch }).where(eq(noteDbColumns.id, column.id))
    return { batch }
  })
}

export async function restoreColumnBatch(userId: string, input: { batch: string }): Promise<RestoreColumnBatchResult> {
  return db.transaction(async (tx) => {
    const { database, ids } = await requireBatch(tx, userId, noteDbColumns, input.batch)
    if ((await listColumns(tx, database.id)).length + ids.length > L.columns) throw invalid(DB_MSG.columns)
    const restored = await tx.update(noteDbColumns).set({ deletedAt: null, deletedBatch: null }).where(inArray(noteDbColumns.id, ids)).returning()
    return { columns: restored.sort(byKey).map(columnDTO) }
  })
}

// ── views ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Every column id a view config names must be a column of this database (live or soft-deleted). */
function assertConfigColumns(config: ViewConfig, known: ReadonlySet<string>): void {
  const ids = [
    ...(config.hiddenColumnIds ?? []),
    ...Object.keys(config.columnWidths ?? {}),
    ...(config.sorts ?? []).map((s) => s.columnId),
    ...(config.filters ?? []).map((f) => f.columnId),
    ...(config.groupByColumnId ? [config.groupByColumnId] : []),
    ...(config.dateColumnId ? [config.dateColumnId] : []),
    ...(config.cardColumnIds ?? []),
  ]
  if (ids.some((id) => !known.has(id))) throw invalid(MSG.unknownColumn)
}

/** KANBAN / CALENDAR without a suitable column creates "สถานะ" / "วันที่" in the same transaction. */
export async function createView(userId: string, input: CreateViewInput): Promise<ViewResult> {
  return db.transaction(async (tx) => {
    const database = await requireDatabase(tx, userId, input.databaseId, { lock: true })
    const views = await listViews(tx, database.id)
    if (views.length >= L.views) throw invalid(DB_MSG.views)
    let config: ViewConfig = {}
    if (input.copyFromViewId !== undefined) {
      const from = views.find((v) => v.id === input.copyFromViewId)
      if (!from) throw notFound(MSG.notFound)
      config = structuredClone(from.config) as ViewConfig
    }
    const columns = await listColumns(tx, database.id)
    const names = columns.map((c) => c.name)
    let createdColumn: ColumnRow | undefined
    if (input.type === 'KANBAN' && !columns.some((c) => c.id === config.groupByColumnId && GROUPABLE_TYPES.has(c.type))) {
      const group = columns.find((c) => c.type === 'SELECT') ?? columns.find((c) => c.type === 'CHECKBOX')
      if (group) config.groupByColumnId = group.id
      else {
        createdColumn = await insertColumn(tx, database.id, {
          type: 'SELECT',
          name: defaultColumnName(DEFAULTS.status, names),
          config: { options: statusOptions() },
          afterId: undefined,
        })
        config.groupByColumnId = createdColumn.id
      }
    }
    if (input.type === 'CALENDAR' && !columns.some((c) => c.id === config.dateColumnId && c.type === 'DATE')) {
      const date = columns.find((c) => c.type === 'DATE')
      if (date) config.dateColumnId = date.id
      else {
        createdColumn = await insertColumn(tx, database.id, { type: 'DATE', name: defaultColumnName(DEFAULTS.date, names), config: {}, afterId: undefined })
        config.dateColumnId = createdColumn.id
      }
    }
    const sameType = views.filter((v) => v.type === input.type).length
    const position = await viewKey(
      tx,
      views.map((v) => ({ id: v.id, position: v.position })),
      undefined,
    )
    const [view] = await tx
      .insert(noteDbViews)
      .values({ databaseId: database.id, type: input.type, name: input.name ?? viewName(input.type, sameType + 1), config: asJson(config), position })
      .returning()
    return { view: viewDTO(view!), ...(createdColumn ? { createdColumn: columnDTO(createdColumn) } : {}) }
  })
}

export async function updateView(userId: string, input: UpdateViewInput): Promise<ViewResult> {
  return db.transaction(async (tx) => {
    const { database, view } = await requireView(tx, userId, input.viewId)
    const set: Partial<typeof noteDbViews.$inferInsert> = {}
    if (input.name !== undefined) set.name = input.name
    if (input.config !== undefined) {
      const all = await listAllColumns(tx, database.id)
      assertConfigColumns(input.config, new Set(all.map((c) => c.id)))
      set.config = input.config
    }
    if (input.afterViewId !== undefined) {
      const siblings = (await listViews(tx, database.id)).filter((v) => v.id !== view.id).map((v) => ({ id: v.id, position: v.position }))
      set.position = await viewKey(tx, siblings, input.afterViewId)
    }
    const [updated] = await tx
      .update(noteDbViews)
      .set({ ...set, version: sql`${noteDbViews.version} + 1` })
      .where(and(eq(noteDbViews.id, view.id), eq(noteDbViews.version, input.baseVersion)))
      .returning()
    if (!updated) {
      const [cur] = await tx.select().from(noteDbViews).where(eq(noteDbViews.id, view.id))
      throw conflict('view', viewDTO(cur!))
    }
    return { view: viewDTO(updated) }
  })
}

/** Soft delete with a batch; the last live view cannot go. */
export async function deleteView(userId: string, input: { viewId: string }): Promise<DeleteBatchResult> {
  return db.transaction(async (tx) => {
    const { database, view } = await requireView(tx, userId, input.viewId)
    if ((await listViews(tx, database.id)).length <= 1) throw invalid(MSG.lastView)
    const batch = randomUUID()
    await tx.update(noteDbViews).set({ deletedAt: sql`now()`, deletedBatch: batch }).where(eq(noteDbViews.id, view.id))
    return { batch }
  })
}

export async function restoreViewBatch(userId: string, input: { batch: string }): Promise<RestoreViewBatchResult> {
  return db.transaction(async (tx) => {
    const { database, ids } = await requireBatch(tx, userId, noteDbViews, input.batch)
    if ((await listViews(tx, database.id)).length + ids.length > L.views) throw invalid(DB_MSG.views)
    const restored = await tx.update(noteDbViews).set({ deletedAt: null, deletedBatch: null }).where(inArray(noteDbViews.id, ids)).returning()
    return { views: restored.sort(byKey).map(viewDTO) }
  })
}

// ── page content ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Called by every content save of a page: databases whose block is gone are marked detached, those whose block is
 * back are re-attached (editor undo). Detached data is kept.
 */
export async function reconcileDetached(tx: DbOrTx, pageId: string, content: unknown): Promise<void> {
  const ids = [...collectDatabaseIds(content)].filter(isUuid)
  await tx
    .update(noteDatabases)
    .set({ detachedAt: sql`now()`, updatedAt: sql`${noteDatabases.updatedAt}` })
    .where(and(eq(noteDatabases.pageId, pageId), isNull(noteDatabases.detachedAt), ...(ids.length > 0 ? [notInArray(noteDatabases.id, ids)] : [])))
  if (ids.length > 0) {
    await tx
      .update(noteDatabases)
      .set({ detachedAt: null, updatedAt: sql`${noteDatabases.updatedAt}` })
      .where(and(eq(noteDatabases.pageId, pageId), inArray(noteDatabases.id, ids), isNotNull(noteDatabases.detachedAt)))
  }
}
