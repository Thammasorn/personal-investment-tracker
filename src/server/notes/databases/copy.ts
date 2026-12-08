/**
 * NOTE-17 deep copies of databases: new ids for the database, its live columns, views and rows; cell keys, view
 * configs and LIVE sources remapped. Used by page duplicate (bodies are copied with the page subtree) and by
 * pasting a database block onto another page (bodies copied here).
 */
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { noteDatabases, noteDbColumns, noteDbRows, noteDbViews, notePages } from '@/db/schema'
import type { ViewConfig } from '@/domain/note-db/types'
import type { CopyDatabaseInput, PasteDatabaseInput } from '@/modules/notes/database/schemas'
import type { CopyDatabaseResult } from '@/modules/notes/database/contract'
import { stripBlockIds } from '@/modules/notes/lib/content-text'
import { lockHostPage, requireDatabase, type Tx } from './service'

type DatabaseRow = typeof noteDatabases.$inferSelect

function remapConfig(config: ViewConfig, col: (id: string) => string | undefined): ViewConfig {
  const ids = (xs: string[] | undefined): string[] | undefined => xs?.map(col).filter((x): x is string => x !== undefined)
  const out: ViewConfig = { ...config }
  if (config.hiddenColumnIds) out.hiddenColumnIds = ids(config.hiddenColumnIds)
  if (config.cardColumnIds) out.cardColumnIds = ids(config.cardColumnIds)
  if (config.columnWidths) {
    out.columnWidths = Object.fromEntries(
      Object.entries(config.columnWidths).flatMap(([k, w]) => (col(k) ? [[col(k)!, w] as const] : [])),
    )
  }
  if (config.sorts) out.sorts = config.sorts.flatMap((s) => (col(s.columnId) ? [{ ...s, columnId: col(s.columnId)! }] : []))
  if (config.filters) out.filters = config.filters.flatMap((f) => (col(f.columnId) ? [{ ...f, columnId: col(f.columnId)! }] : []))
  if (config.groupByColumnId) out.groupByColumnId = col(config.groupByColumnId)
  if (config.dateColumnId) out.dateColumnId = col(config.dateColumnId)
  for (const k of ['groupByColumnId', 'dateColumnId'] as const) if (out[k] === undefined) delete out[k]
  return out
}

/**
 * Copies `source` onto `targetPageId` with the id `newId`. Returns the old → new row ids (live rows only) so the
 * caller can copy row bodies.
 */
export async function copyDatabaseRows(tx: Tx, userId: string, source: DatabaseRow, targetPageId: string, newId: string): Promise<Map<string, string>> {
  const [cols, views, rows] = await Promise.all([
    tx.select().from(noteDbColumns).where(and(eq(noteDbColumns.databaseId, source.id), isNull(noteDbColumns.deletedAt))),
    tx.select().from(noteDbViews).where(and(eq(noteDbViews.databaseId, source.id), isNull(noteDbViews.deletedAt))),
    tx.select().from(noteDbRows).where(and(eq(noteDbRows.databaseId, source.id), isNull(noteDbRows.deletedAt))),
  ])
  const colMap = new Map(cols.map((c) => [c.id, randomUUID()]))
  const rowMap = new Map(rows.map((r) => [r.id, randomUUID()]))
  const col = (id: string): string | undefined => colMap.get(id)
  await tx.insert(noteDatabases).values({ id: newId, userId, pageId: targetPageId, title: source.title })
  if (cols.length > 0) {
    await tx.insert(noteDbColumns).values(
      cols.map((c) => {
        const cfg = c.config as { sourceColumnId?: string }
        const config = c.type === 'LIVE' && cfg.sourceColumnId ? { ...c.config, sourceColumnId: col(cfg.sourceColumnId) ?? '' } : c.config
        return { id: col(c.id)!, databaseId: newId, type: c.type, name: c.name, config, position: c.position }
      }),
    )
  }
  if (views.length > 0) {
    await tx.insert(noteDbViews).values(
      views.map((v) => ({
        databaseId: newId,
        type: v.type,
        name: v.name,
        config: remapConfig(v.config as ViewConfig, col) as Record<string, unknown>,
        position: v.position,
      })),
    )
  }
  if (rows.length > 0) {
    await tx.insert(noteDbRows).values(
      rows.map((r) => ({
        id: rowMap.get(r.id)!,
        databaseId: newId,
        title: r.title,
        cells: Object.fromEntries(Object.entries(r.cells).flatMap(([k, v]) => (col(k) ? [[col(k)!, v]] : []))),
        position: r.position,
      })),
    )
  }
  return rowMap
}

/** Paste of a database block on another page (or a second copy on the same page): a deep copy, bodies included. */
export async function copyDatabase(userId: string, input: CopyDatabaseInput): Promise<CopyDatabaseResult> {
  return db.transaction(async (tx) => {
    const source = await requireDatabase(tx, userId, input.sourceDatabaseId)
    await lockHostPage(tx, userId, input.targetPageId)
    const newId = randomUUID()
    const rowMap = await copyDatabaseRows(tx, userId, source, input.targetPageId, newId)
    if (rowMap.size > 0) {
      const [host] = await tx.select({ depth: notePages.depth }).from(notePages).where(eq(notePages.id, input.targetPageId))
      const bodies = await tx.select().from(notePages).where(and(inArray(notePages.databaseRowId, [...rowMap.keys()]), isNull(notePages.deletedAt)))
      if (bodies.length > 0) {
        await tx.insert(notePages).values(
          bodies.map((b) => ({
            userId,
            parentId: input.targetPageId,
            depth: host!.depth,
            type: b.type,
            title: b.title,
            icon: b.icon,
            content: stripBlockIds(b.content),
            contentText: b.contentText,
            fullWidth: b.fullWidth,
            databaseRowId: rowMap.get(b.databaseRowId!)!,
          })),
        )
      }
    }
    return { databaseId: newId }
  })
}

/**
 * A `database` block that appeared in a page's content (paste, drop, editor undo): the same database when it already
 * lives on this page and the block is its only copy (cut + paste, undo of a delete) — otherwise a deep copy for this
 * page (copy from another page, or a second block of the same database).
 */
export async function pasteDatabase(userId: string, input: PasteDatabaseInput): Promise<CopyDatabaseResult> {
  const source = await db.transaction((tx) => requireDatabase(tx, userId, input.sourceDatabaseId))
  if (source.pageId === input.targetPageId && !input.duplicate) return { databaseId: source.id }
  return copyDatabase(userId, { sourceDatabaseId: source.id, targetPageId: input.targetPageId })
}
