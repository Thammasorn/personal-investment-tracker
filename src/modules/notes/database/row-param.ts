/**
 * The row panel deep link `?db=<databaseId>&row=<rowId>` (NOTE-17): written with history.pushState / replaceState
 * so opening the panel never costs a server round trip. The store reads `location` directly, so every reader updates
 * on our own writes and on back / forward.
 */
import { useSyncExternalStore } from 'react'

export interface RowParam {
  db: string | null
  row: string | null
}

const EVENT = 'note-db:row-param'
const NONE: RowParam = { db: null, row: null }

/** `?db=&row=` of a search string (`row` without `db` is ignored). */
export function parseRowParam(search: string): RowParam {
  const p = new URLSearchParams(search)
  const db = p.get('db')
  if (!db) return NONE
  return { db, row: p.get('row') || null }
}

let cache: { search: string; value: RowParam } = { search: '', value: NONE }
/** The query this tab wrote last — not a deep link that arrived. */
let ownSearch: string | null = null

function read(): RowParam {
  const search = window.location.search
  if (search !== cache.search) cache = { search, value: parseRowParam(search) }
  return cache.value
}

function subscribe(cb: () => void): () => void {
  window.addEventListener('popstate', cb)
  window.addEventListener(EVENT, cb)
  return () => {
    window.removeEventListener('popstate', cb)
    window.removeEventListener(EVENT, cb)
  }
}

/** `{ db, row }` of the current URL ({ null, null } on the server: the panel appears right after hydration). */
export function useRowParam(): RowParam {
  return useSyncExternalStore(subscribe, read, () => NONE)
}

function write(db: string | null, row: string | null, mode: 'push' | 'replace'): void {
  const url = new URL(window.location.href)
  if (db === null) {
    url.searchParams.delete('db')
    url.searchParams.delete('row')
  } else {
    url.searchParams.set('db', db)
    if (row === null) url.searchParams.delete('row')
    else url.searchParams.set('row', row)
  }
  ownSearch = url.search
  const next = `${url.pathname}${url.search}${url.hash}`
  if (mode === 'push') window.history.pushState(window.history.state, '', next)
  else window.history.replaceState(window.history.state, '', next)
  window.dispatchEvent(new Event(EVENT))
}

/** True when the current `?db=&row=` is the one this tab just wrote: only an arriving deep link scrolls the block. */
export function isOwnRowParam(): boolean {
  return ownSearch !== null && window.location.search === ownSearch
}

/** Opens the row panel of `rowId` in the block of `databaseId` (another row of the same panel → replace). */
export function openRowPanel(databaseId: string, rowId: string): void {
  const cur = read()
  if (cur.db === databaseId && cur.row === rowId) return
  write(databaseId, rowId, cur.db === databaseId && cur.row !== null ? 'replace' : 'push')
}

export function closeRowPanel(): void {
  if (read().db === null) return
  write(null, null, 'replace')
}
