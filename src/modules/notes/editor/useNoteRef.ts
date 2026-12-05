'use client'
/**
 * Live title / icon of a page (sub-page card, page mention) or symbol of an instrument (mention) referenced from
 * content. Nothing but ids is stored in the document, so renames show everywhere. Lookups made in the same tick
 * are batched into one request.
 */
import { useQuery } from '@tanstack/react-query'
import type { RefsResponse } from '../lib/types'

type Kind = 'page' | 'instrument'
type Waiter = { kind: Kind; id: string; resolve: (r: RefsResponse) => void; reject: (e: unknown) => void }

let queue: Waiter[] = []
let timer: ReturnType<typeof setTimeout> | null = null

function flush(): void {
  const batch = queue
  queue = []
  timer = null
  const ids = (kind: Kind): string => [...new Set(batch.filter((w) => w.kind === kind).map((w) => w.id))].join(',')
  fetch(`/api/notes/refs?pages=${ids('page')}&instruments=${ids('instrument')}`)
    .then((res) => (res.ok ? (res.json() as Promise<RefsResponse>) : Promise.reject(new Error(String(res.status)))))
    .then(
      (data) => batch.forEach((w) => w.resolve(data)),
      (err) => batch.forEach((w) => w.reject(err)),
    )
}

function load(kind: Kind, id: string): Promise<RefsResponse> {
  return new Promise((resolve, reject) => {
    queue.push({ kind, id, resolve, reject })
    timer ??= setTimeout(flush, 10)
  })
}

export type PageRef = { status: 'creating' | 'loading' | 'deleted' | 'missing' } | { status: 'ok'; title: string; icon: string | null }
export type InstrumentRef = { status: 'loading' | 'missing' } | { status: 'ok'; symbol: string; name: string }

export function usePageRef(pageId: string): PageRef {
  const q = useQuery({ queryKey: ['note-ref', 'page', pageId], queryFn: () => load('page', pageId), enabled: pageId !== '', staleTime: 30_000 })
  if (pageId === '') return { status: 'creating' }
  if (q.isError) return { status: 'missing' }
  if (!q.data) return { status: 'loading' }
  const item = q.data.pages[pageId]
  if (!item) return { status: 'missing' }
  if (item.deleted) return { status: 'deleted' }
  return { status: 'ok', title: item.title, icon: item.icon }
}

export function useInstrumentRef(id: string): InstrumentRef {
  const q = useQuery({ queryKey: ['note-ref', 'instrument', id], queryFn: () => load('instrument', id), enabled: id !== '', staleTime: 5 * 60_000 })
  if (q.isError || id === '') return { status: 'missing' }
  if (!q.data) return { status: 'loading' }
  const item = q.data.instruments[id]
  return item ? { status: 'ok', symbol: item.symbol, name: item.name } : { status: 'missing' }
}
