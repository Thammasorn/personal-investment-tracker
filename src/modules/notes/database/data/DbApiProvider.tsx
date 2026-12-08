'use client'
/**
 * The real DbApi of one database: the shared query (useDatabase) + the write queue (useDbMutations) + undo scoped to
 * this provider. Used by the block and the row page. Renders `loading` until the first answer and `notFound` when
 * the load fails.
 */
import { type ReactNode, useMemo } from 'react'
import { todayBkk } from '@/domain/dates'
import type { InstrumentRef, LiveValues } from '@/domain/note-db/types'
import { type DbApi, DbApiContext } from './api'
import { DbUndoProvider } from './undo'
import { useDatabase } from './useDatabase'
import { useDbMutations } from './useDbMutations'

export interface DbApiProviderProps {
  pageId: string
  databaseId: string
  /** The page's editable flag; false forces read-only. */
  editable: boolean
  /** Opens a row (side panel); the block owns the panel. */
  onOpenRow: (rowId: string) => void
  loading: ReactNode
  notFound: (retry: () => void) => ReactNode
  children: ReactNode
}

function Inner(p: DbApiProviderProps): ReactNode {
  const q = useDatabase(p.pageId, p.databaseId)
  const m = useDbMutations({ pageId: p.pageId, databaseId: p.databaseId })
  const db = q.data
  const { editable, onOpenRow, pageId } = p
  const instruments = useMemo(() => new Map<string, InstrumentRef>(Object.entries(db?.instruments ?? {})), [db?.instruments])
  const live = useMemo(() => new Map<string, LiveValues>(Object.entries(db?.live ?? {})), [db?.live])
  const api = useMemo<DbApi | null>(
    () => (db ? { ...m, db, pageId, canEdit: editable, today: todayBkk(), instruments, live, openRow: onOpenRow } : null),
    [m, db, pageId, editable, instruments, live, onOpenRow],
  )
  if (!api) return q.isError ? p.notFound(() => void q.refetch()) : p.loading
  return <DbApiContext.Provider value={api}>{p.children}</DbApiContext.Provider>
}

export function DbApiProvider(p: DbApiProviderProps): ReactNode {
  return (
    <DbUndoProvider>
      <Inner {...p} />
    </DbUndoProvider>
  )
}
