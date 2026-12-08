/**
 * NOTE-17 row bodies: a row's body is an ordinary note page (`database_row_id` = the row, parent = the host page,
 * hidden from the tree) created lazily the first time the row is opened — so the editor, autosave, uploads,
 * mentions, search and the trash all work on it unchanged.
 */
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { noteDatabases, noteDbRows, notePages } from '@/db/schema'
import type { RowBodyResult } from '@/modules/notes/database/contract'
import { PAGE_TITLE_MAX, isUuid } from '@/modules/notes/lib/page-content'
import type { DbRowRef } from '@/modules/notes/lib/types'
import { notFound } from '../../errors'
import { MSG, requireDatabase } from './service'

/** The body page of the row (created on first use). */
export async function ensureRowBody(userId: string, rowId: string): Promise<RowBodyResult> {
  return db.transaction(async (tx) => {
    const [row] = isUuid(rowId) ? await tx.select().from(noteDbRows).where(and(eq(noteDbRows.id, rowId), isNull(noteDbRows.deletedAt))) : []
    if (!row) throw notFound(MSG.notFound)
    const database = await requireDatabase(tx, userId, row.databaseId)
    const [existing] = await tx.select({ id: notePages.id }).from(notePages).where(eq(notePages.databaseRowId, row.id))
    if (existing) return { pageId: existing.id }
    const [host] = await tx.select({ depth: notePages.depth }).from(notePages).where(eq(notePages.id, database.pageId))
    const [created] = await tx
      .insert(notePages)
      .values({
        userId,
        parentId: database.pageId,
        depth: host!.depth, // a body sits beside its host: the tree's depth limit never counts it
        type: 'GENERAL',
        title: row.title.slice(0, PAGE_TITLE_MAX),
        databaseRowId: row.id,
      })
      .onConflictDoNothing()
      .returning({ id: notePages.id })
    if (created) return { pageId: created.id }
    const [raced] = await tx.select({ id: notePages.id }).from(notePages).where(eq(notePages.databaseRowId, row.id))
    return { pageId: raced!.id }
  })
}

/** For a body page: its row, database and host page (null when the row or database is gone / detached). */
export async function rowRefOfPage(userId: string, rowId: string): Promise<DbRowRef | null> {
  const [r] = await db
    .select({
      rowId: noteDbRows.id,
      rowDeleted: noteDbRows.deletedAt,
      databaseId: noteDatabases.id,
      databaseTitle: noteDatabases.title,
      detachedAt: noteDatabases.detachedAt,
      hostPageId: notePages.id,
      hostTitle: notePages.title,
      hostIcon: notePages.icon,
    })
    .from(noteDbRows)
    .innerJoin(noteDatabases, eq(noteDatabases.id, noteDbRows.databaseId))
    .innerJoin(notePages, eq(notePages.id, noteDatabases.pageId))
    .where(and(eq(noteDbRows.id, rowId), eq(noteDatabases.userId, userId)))
  if (!r) return null
  return {
    rowId: r.rowId,
    databaseId: r.databaseId,
    databaseTitle: r.databaseTitle,
    hostPageId: r.hostPageId,
    hostTitle: r.hostTitle,
    hostIcon: r.hostIcon,
    gone: r.rowDeleted !== null || r.detachedAt !== null,
  }
}
