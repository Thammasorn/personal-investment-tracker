/** DTOs shared by the notes services (server) and the notes UI (client). No server imports. */
import type { NoteProps } from '@/db/schema'
import type { IdeaStatus, NoteLinkEntity, NoteType } from '@/domain/enums'

export type TreeNode = {
  id: string
  parentId: string | null
  depth: number
  position: string
  title: string
  icon: string | null
  type: NoteType
  isFavorite: boolean
  /** ISO timestamp */
  updatedAt: string
  /** a system folder (AI research, journal…) — shown with a small badge */
  system: boolean
  /** NOTE-18: a folder the user made — holds pages, has no content of its own */
  folder: boolean
}

export type PageCrumb = { id: string; title: string; icon: string | null }

export type LinkChip = {
  entityType: NoteLinkEntity
  entityId: string
  /** e.g. "NVDA", portfolio / goal / bucket name; '' when the entity no longer exists */
  label: string
  sublabel?: string
  href: string | null
}

export type PageMeta = {
  id: string
  parentId: string | null
  depth: number
  type: NoteType
  title: string
  icon: string | null
  props: NoteProps
  version: number
  isFavorite: boolean
  fullWidth: boolean
  aiReportId: string | null
  lastEditedBy: 'USER' | 'AI' | 'SYSTEM'
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  /** set while trashed: restore goes by batch (NOTE-12) */
  deletedBatch: string | null
  /** NOTE-17: the database row whose body this page is */
  databaseRowId: string | null
}

/** NOTE-17: what a database-row body page belongs to. `gone` = the row was deleted or the block removed. */
export type DbRowRef = {
  rowId: string
  databaseId: string
  databaseTitle: string
  hostPageId: string
  hostTitle: string
  hostIcon: string | null
  gone: boolean
}

export type PageView = {
  page: PageMeta & { content: unknown[] }
  breadcrumb: PageCrumb[]
  links: LinkChip[]
  children: PageCrumb[]
  /** NOTE-17: set when the page is the body of a database row */
  dbRow: DbRowRef | null
}

export type IdeaCard = {
  id: string
  title: string
  icon: string | null
  status: IdeaStatus
  conviction: number | null
  symbols: string[]
  excerpt: string
  updatedAt: string
  links: LinkChip[]
}

export type SearchHit = {
  id: string
  title: string
  icon: string | null
  type: NoteType
  /** titles of the ancestors, root first */
  trail: string[]
  snippet: string
  matchedInTitle: boolean
  updatedAt: string
}

export type TrashItem = {
  id: string
  title: string
  icon: string | null
  type: NoteType
  deletedAt: string
  batch: string
  /** how many descendants were removed together with it */
  children: number
}

export type LookupItem =
  | { kind: 'page'; id: string; title: string; icon: string | null; type: NoteType; sublabel?: string }
  | { kind: 'instrument'; id: string; title: string; sublabel: string }
  | { kind: 'portfolio' | 'goal' | 'bucket'; id: string; title: string; icon?: string | null; sublabel?: string }

/** Titles the editor resolves live for sub-page cards and mention chips (ids only are stored in content). */
export type RefsResponse = {
  pages: Record<string, { title: string; icon: string | null; deleted: boolean }>
  instruments: Record<string, { symbol: string; name: string }>
}

export type UploadedFile = { id: string; url: string; name: string; size: number; kind: 'IMAGE' | 'ATTACHMENT'; mime: string }

export const MOVE_ERROR = { cycle: 'cycle', maxDepth: 'maxDepth', stale: 'stale' } as const
