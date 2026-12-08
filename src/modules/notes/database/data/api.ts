'use client'
/**
 * The client database API every view, menu and panel talks to (NOTE-17). The data layer (useDbMutations) implements
 * it over the shared query + the server actions (optimistic, undo, conflicts, temp ids). Writes are fire-and-forget
 * for the caller (errors surface as toasts); creators resolve to the (temp, then server) id.
 */
import { createContext, useContext } from 'react'
import type { ISODate } from '@/domain/dates'
import type { InstrumentRef, LiveField, LiveValues } from '@/domain/note-db/types'
import type { CellValue, ColumnConfig, DatabaseResponse, DbColumnType, DbInstrumentRef, DbViewType, ViewConfig } from '../contract'

export interface DbApi {
  /** The current (optimistic) database. */
  db: DatabaseResponse
  /** The page whose content holds the block. */
  pageId: string
  canEdit: boolean
  today: ISODate
  /** INSTRUMENT ids → symbol / name (display, sort). */
  instruments: ReadonlyMap<string, InstrumentRef>
  /** Live values per instrument (LIVE columns). */
  live: ReadonlyMap<string, LiveValues>
  renameDatabase(title: string): void
  createRows(rows: { title?: string; cells?: Record<string, CellValue>; afterRowId?: string | null }[]): Promise<string[]>
  updateRow(
    rowId: string,
    patch: { title?: string; cells?: Record<string, CellValue | null>; move?: { afterRowId: string | null } },
    label?: string,
    /** Drags show the 8 s undo toast (`toast` = its text). */
    opts?: { toast?: string },
  ): void
  /** Remembers how an instrument picked in a cell reads (before the server answers with its refs). */
  rememberInstrument(id: string, ref: DbInstrumentRef): void
  deleteRows(rowIds: string[]): void
  duplicateRow(rowId: string): void
  createColumn(type: DbColumnType, opts?: { name?: string; afterColumnId?: string | null; live?: { sourceColumnId: string; field: LiveField } }): Promise<string>
  updateColumn(columnId: string, patch: { name?: string; config?: ColumnConfig; afterColumnId?: string | null }): void
  duplicateColumn(columnId: string): void
  changeColumnType(columnId: string, type: DbColumnType): void
  deleteColumn(columnId: string): void
  /** Creates a SELECT / MULTI_SELECT option; resolves to its id (a temp id until the server answers). */
  addOption(columnId: string, name: string): Promise<string>
  createView(type: DbViewType, opts?: { copyFromViewId?: string }): Promise<string>
  updateView(viewId: string, patch: { name?: string; config?: ViewConfig; afterViewId?: string | null }, label?: string): void
  deleteView(viewId: string): void
  /** Opens a row in the side panel (the block owns the panel). */
  openRow(rowId: string): void
}

export const DbApiContext = createContext<DbApi | null>(null)

/** The database API of the surrounding block / row page. Throws outside a provider (programming error). */
export function useDbApi(): DbApi {
  const api = useContext(DbApiContext)
  if (!api) throw new Error('useDbApi() outside <DbApiContext.Provider>')
  return api
}
