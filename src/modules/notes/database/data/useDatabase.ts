'use client'
/**
 * The one query of a database (NOTE-17): every view, the row panel and the row page share
 * `['note-db', pageId, databaseId]`, so an edit in one shows in all. Fresh on mount and on focus; a 404 is final.
 */
import { useQuery } from '@tanstack/react-query'
import type { DatabaseResponse } from '../contract'

export const dbQueryKey = (pageId: string, databaseId: string) => ['note-db', pageId, databaseId] as const

export const databaseUrl = (pageId: string, databaseId: string): string =>
  `/api/notes/${encodeURIComponent(pageId)}/databases/${encodeURIComponent(databaseId)}`

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

export function useDatabase(pageId: string | null, databaseId: string) {
  return useQuery({
    queryKey: dbQueryKey(pageId ?? '', databaseId),
    queryFn: async (): Promise<DatabaseResponse> => {
      const res = await fetch(databaseUrl(pageId ?? '', databaseId), { cache: 'no-store' })
      if (!res.ok) throw new HttpError(res.status)
      return (await res.json()) as DatabaseResponse
    },
    enabled: pageId !== null && databaseId !== '',
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
    retry: (count, err) => !(err instanceof HttpError && err.status === 404) && count < 1,
  })
}
