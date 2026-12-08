/**
 * Isomorphic DTOs of databases inside note pages (NOTE-17). Reads: GET /api/notes/[id]/databases/[databaseId] →
 * DatabaseResponse. Writes: server actions in `@/server/notes/databases/actions` (inputs in ./schemas).
 */
import type {
  CellValue,
  ColumnConfig,
  DbColumnType,
  DbViewType,
  LiveValues,
  ViewConfig,
} from '@/domain/note-db/types'

export type { CellValue, ColumnConfig, DbColumnType, DbViewType, LiveValues, ViewConfig } from '@/domain/note-db/types'

export interface DbColumnDTO {
  id: string
  type: DbColumnType
  name: string
  config: ColumnConfig
  position: string
  version: number
}

export interface DbViewDTO {
  id: string
  type: DbViewType
  name: string
  config: ViewConfig
  position: string
  version: number
}

export interface DbRowDTO {
  id: string
  title: string
  cells: Record<string, CellValue>
  position: string
  version: number
  /** The row has a body page with something written in it (📄). */
  hasBody: boolean
  /** ISO timestamps. */
  createdAt: string
  updatedAt: string
}

/** An instrument referenced by an INSTRUMENT cell. */
export interface DbInstrumentRef {
  symbol: string
  name: string
  currency: string
}

/** Live columns are columns sorted by position; rows sorted (position, id). */
export interface DatabaseResponse {
  id: string
  pageId: string
  title: string
  version: number
  columns: DbColumnDTO[]
  views: DbViewDTO[]
  rows: DbRowDTO[]
  /** Instruments referenced by INSTRUMENT cells. */
  instruments: Record<string, DbInstrumentRef>
  /** Live values per referenced instrument (canonical decimal strings). */
  live: Record<string, LiveValues>
  /** Date of the newest price behind `live` (null when no live column / no price). */
  priceAsOf: string | null
}

// ── action results ──

export interface CreateDatabaseResult {
  databaseId: string
  database: DatabaseResponse
}
export interface CopyDatabaseResult {
  databaseId: string
}
export interface RenameDatabaseResult {
  databaseId: string
  title: string
  version: number
}
export interface CreateRowsResult {
  rows: DbRowDTO[]
}
export interface UpdateRowResult {
  row: DbRowDTO
}
/** Deletes of rows / columns / views. */
export interface DeleteBatchResult {
  batch: string
}
export interface RestoreRowBatchResult {
  rows: DbRowDTO[]
}
export interface ColumnResult {
  column: DbColumnDTO
}
export interface RestoreColumnBatchResult {
  columns: DbColumnDTO[]
}
/** `previous.values` only for rows that had a value; `rows` = rows whose value changed. */
export interface ChangeColumnTypeResult {
  column: DbColumnDTO
  rows: DbRowDTO[]
  previous: {
    type: DbColumnType
    config: ColumnConfig
    columnVersion: number
    values: Record<string, CellValue>
  }
}
export interface RevertColumnTypeResult {
  column: DbColumnDTO
  rows: DbRowDTO[]
}
/** KANBAN / CALENDAR in a database without a suitable column also creates it (`createdColumn`). */
export interface ViewResult {
  view: DbViewDTO
  createdColumn?: DbColumnDTO
}
export interface RestoreViewBatchResult {
  views: DbViewDTO[]
}
export interface RowBodyResult {
  pageId: string
}

/** `details` of a VERSION_CONFLICT for database objects: the current server copy of that object. */
export type DbConflictCurrent =
  | { target: 'database'; current: Pick<DatabaseResponse, 'id' | 'title' | 'version'> }
  | { target: 'row'; current: DbRowDTO }
  | { target: 'column'; current: DbColumnDTO }
  | { target: 'view'; current: DbViewDTO }

/** Deep equality of two cell values; absent ≡ null (an empty cell). */
export function sameCellValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null))
}

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical)
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(v).sort()) out[k] = canonical((v as Record<string, unknown>)[k])
    return out
  }
  return v
}

export interface RowExpect {
  title?: string
  cells?: Record<string, unknown>
}

/**
 * When a row's version moved on (another tab), an edit is rebased as long as every field it sends (title, each sent
 * cell) still holds the value the sender saw before the edit — edits of different cells never conflict.
 */
export function rowExpectMatches(
  current: { title: string; cells: Record<string, unknown> },
  patch: { title?: string; cells?: Record<string, unknown> },
  expect: RowExpect,
): boolean {
  if (patch.title !== undefined && (expect.title === undefined || expect.title !== current.title)) return false
  for (const k of Object.keys(patch.cells ?? {})) {
    const cells = expect.cells
    if (!cells || !(k in cells)) return false
    if (!sameCellValue(current.cells[k], cells[k])) return false
  }
  return true
}
