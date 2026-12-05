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
  },
  (t) => [
    index('note_pages_tree_idx').on(t.userId, t.parentId, t.position),
    index('note_pages_type_idx').on(t.userId, t.type),
    index('note_pages_updated_idx').on(t.userId, t.updatedAt),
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
