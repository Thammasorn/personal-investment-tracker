/** NOTE-17: databases as plain text tables — Markdown export and Claude's read path (the block stores only an id). */
import { db } from '@/db'
import type { DatabaseTable } from '@/domain/markdown'
import {
  applyView,
  cellText,
  formatNumberCell,
  numberConfigOf,
  rowValue,
  visibleColumns,
  withLive,
  type DbCtx,
  type LiveValues,
} from '@/domain/note-db'
import { todayBkk } from '@/domain/dates'
import type { DatabaseResponse } from '@/modules/notes/database/contract'
import { collectDatabaseIds } from '@/modules/notes/lib/content-text'
import { isUuid } from '@/modules/notes/lib/page-content'
import { listPageDatabases, loadResponse } from './service'

/** The rows of the first view (its filters, sorts and visible columns), every cell as display text. */
export function toTable(d: DatabaseResponse, today = todayBkk()): DatabaseTable {
  const view = d.views[0]
  const cols = view ? visibleColumns(d.columns, view) : d.columns
  const ctx: DbCtx = { today, instruments: new Map(Object.entries(d.instruments)) }
  const rows = withLive(d.rows, d.columns, new Map<string, LiveValues>(Object.entries(d.live)))
  const shown = view ? applyView(rows, view, d.columns, ctx) : rows
  return {
    title: d.title,
    header: cols.map((c) => c.name),
    rows: shown.map((r) =>
      cols.map((c) => {
        const v = rowValue(r, c)
        if (v === null) return ''
        if (c.type === 'NUMBER') return formatNumberCell(v as string, numberConfigOf(c))
        return c.type === 'TITLE' ? (v as string) : cellText(c, r.cells[c.id], ctx)
      }),
    ),
  }
}

/** Text tables of the attached databases a page's content references. */
export async function databaseTablesOf(userId: string, pageId: string, content: unknown): Promise<Map<string, DatabaseTable>> {
  const ids = new Set([...collectDatabaseIds(content)].filter(isUuid))
  const out = new Map<string, DatabaseTable>()
  if (ids.size === 0) return out
  for (const d of await listPageDatabases(userId, pageId)) {
    if (!ids.has(d.id)) continue
    out.set(d.id, toTable(await loadResponse(db, userId, d)))
  }
  return out
}
