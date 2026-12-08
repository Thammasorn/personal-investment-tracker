/**
 * Notes (Notion-like) schema — NOTE-01…16. Single-user port of planner-system's `pages`:
 * BlockNote JSON is the source of truth (BR-N1), `contentText` is derived for search.
 */
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import type { IdeaStatus, NoteLinkEntity, NoteType } from '@/domain/enums'
import type { DbColumnType, DbViewType } from '@/domain/note-db/types'
import { createdAt, pk, updatedAt, userRef } from './core'

export type NoteProps = {
  /** IDEA pipeline (NOTE-06) */
  status?: IdeaStatus
  conviction?: number // 1–5
  symbols?: string[]
  /** free tags */
  tags?: string[]
  /** system folders, e.g. 'AI_ROOT' | 'AI_MONTH:2026-12' | 'JOURNAL_ROOT' | 'REVIEW_ROOT' */
  systemKey?: string
  /** NOTE-18: a folder the user made — a container in the tree with no content of its own */
  folder?: boolean
}

export const notePages = pgTable(
  'note_pages',
  {
    id: pk(),
    userId: userRef(),
    parentId: uuid('parent_id').references((): AnyPgColumn => notePages.id, { onDelete: 'cascade' }),
    depth: smallint('depth').notNull().default(0), // 0..9
    type: text('type').$type<NoteType>().notNull().default('GENERAL'),
    title: text('title').notNull().default(''),
    icon: text('icon'), // emoji
    /** BlockNote Block[] */
    content: jsonb('content').$type<unknown[]>().notNull().default([]),
    contentText: text('content_text').notNull().default(''),
    props: jsonb('props').$type<NoteProps>().notNull().default({}),
    /** fractional-indexing key among siblings */
    position: text('position').notNull().default('a0'),
    /** optimistic concurrency (NOTE-03) */
    version: integer('version').notNull().default(1),
    isFavorite: boolean('is_favorite').notNull().default(false),
    fullWidth: boolean('full_width').notNull().default(false),
    aiReportId: uuid('ai_report_id'),
    /** who wrote it last: the user in the editor, or Claude through the Notes API */
    lastEditedBy: text('last_edited_by').$type<'USER' | 'AI' | 'SYSTEM'>().notNull().default('USER'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    /** all pages removed by one delete share a batch id → restore together (NOTE-12) */
    deletedBatch: uuid('deleted_batch'),
    /** NOTE-17: set when this page is the body of a database row (hidden from the tree; parent = the host page) */
    databaseRowId: uuid('database_row_id').references((): AnyPgColumn => noteDbRows.id, { onDelete: 'cascade' }),
  },
  (t) => [
    index('note_pages_tree_idx').on(t.userId, t.parentId, t.position),
    index('note_pages_type_idx').on(t.userId, t.type),
    index('note_pages_updated_idx').on(t.userId, t.updatedAt),
    uniqueIndex('note_pages_db_row_uq').on(t.databaseRowId),
  ],
)

/** NOTE-05 */
export const noteLinks = pgTable(
  'note_links',
  {
    id: pk(),
    pageId: uuid('page_id')
      .notNull()
      .references(() => notePages.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').$type<NoteLinkEntity>().notNull(),
    entityId: uuid('entity_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('note_links_uq').on(t.pageId, t.entityType, t.entityId),
    index('note_links_entity_idx').on(t.entityType, t.entityId),
  ],
)

/** Uploaded images / attachments (BR-N2). Bytes live under UPLOAD_DIR/<storageKey>. */
export const files = pgTable('files', {
  id: pk(),
  userId: userRef(),
  pageId: uuid('page_id').references(() => notePages.id, { onDelete: 'set null' }),
  storageKey: text('storage_key').notNull().unique(),
  originalName: text('original_name').notNull(),
  mime: text('mime').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  kind: text('kind').$type<'IMAGE' | 'ATTACHMENT'>().notNull(),
  createdAt: createdAt(),
})

/* ───────────────────────────── NOTE-17 database in page ───────────────────────────── */
// A `database` block in a page's BlockNote content holds only `databaseId`; the data lives here. `position` is a
// fractional-indexing key compared in JS (code-unit order). Rows / columns are soft-deleted in batches (undo).

export const noteDatabases = pgTable(
  'note_databases',
  {
    id: pk(),
    userId: userRef(),
    /** the page whose content holds the block */
    pageId: uuid('page_id')
      .notNull()
      .references((): AnyPgColumn => notePages.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    version: integer('version').notNull().default(1),
    /** set when the block disappears from the page content (undo in the editor re-attaches it) */
    detachedAt: timestamp('detached_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('note_databases_page_idx').on(t.pageId), index('note_databases_user_idx').on(t.userId)],
)

/** config: SELECT / MULTI_SELECT `{ options }`, NUMBER `{ decimals, thousands }`, LIVE `{ sourceColumnId, field }`. */
export const noteDbColumns = pgTable(
  'note_db_columns',
  {
    id: pk(),
    databaseId: uuid('database_id')
      .notNull()
      .references(() => noteDatabases.id, { onDelete: 'cascade' }),
    type: text('type').$type<DbColumnType>().notNull(),
    name: text('name').notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    position: text('position').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBatch: uuid('deleted_batch'),
  },
  (t) => [index('note_db_columns_db_idx').on(t.databaseId)],
)

/** config = ViewConfig (`@/domain/note-db`). */
export const noteDbViews = pgTable(
  'note_db_views',
  {
    id: pk(),
    databaseId: uuid('database_id')
      .notNull()
      .references(() => noteDatabases.id, { onDelete: 'cascade' }),
    type: text('type').$type<DbViewType>().notNull(),
    name: text('name').notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    position: text('position').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBatch: uuid('deleted_batch'),
  },
  (t) => [index('note_db_views_db_idx').on(t.databaseId)],
)

/** `cells` = { [columnId]: CellValue } — numbers and dates are strings; LIVE cells are never stored. */
export const noteDbRows = pgTable(
  'note_db_rows',
  {
    id: pk(),
    databaseId: uuid('database_id')
      .notNull()
      .references((): AnyPgColumn => noteDatabases.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    cells: jsonb('cells').$type<Record<string, unknown>>().notNull().default({}),
    position: text('position').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBatch: uuid('deleted_batch'),
  },
  (t) => [index('note_db_rows_db_idx').on(t.databaseId)],
)
