'use client'
/**
 * NOTE-17: what happens when a `database` block with an id appears in a page (paste, drop, editor undo of a
 * delete): the server keeps the database when it already lives on this page and the block is its only copy, else it
 * makes a deep copy for this page — the block then points at the copy. A failure removes the block (toast).
 */
import { pasteDatabaseAction } from '@/server/notes/databases/actions'
import type { AppEditor } from '../editor/schema'
import { setDatabaseBlockPhase } from './block-state'

type Changes = ReturnType<Parameters<NonNullable<Parameters<AppEditor['onChange']>[0]>>[1]['getChanges']>

/** Ids of the database blocks in the document → how many blocks show each. */
function databaseCounts(editor: AppEditor): Map<string, number> {
  const out = new Map<string, number>()
  editor.forEachBlock((b) => {
    if (b.type === 'database' && b.props.databaseId !== '') out.set(b.props.databaseId, (out.get(b.props.databaseId) ?? 0) + 1)
    return true
  })
  return out
}

export function adoptInsertedDatabases(editor: AppEditor, pageId: string, changes: Changes, notify: (message: string) => void): void {
  const inserted = changes.filter((c) => c.type === 'insert' && c.block.type === 'database' && (c.block.props as { databaseId?: string }).databaseId)
  if (inserted.length === 0) return
  const counts = databaseCounts(editor)
  const seen = new Set<string>()
  for (const c of inserted) {
    const blockId = c.block.id
    const sourceId = (c.block.props as { databaseId: string }).databaseId
    // the first block of an id keeps it when it lives here; every further block of the same id is a copy
    const duplicate = seen.has(sourceId) || (counts.get(sourceId) ?? 0) > 1
    seen.add(sourceId)
    setDatabaseBlockPhase(blockId, 'copying')
    void pasteDatabaseAction({ sourceDatabaseId: sourceId, targetPageId: pageId, duplicate })
      .then((res) => {
        setDatabaseBlockPhase(blockId, null)
        if (!editor.getBlock(blockId)) return
        if (!res.ok) {
          notify(res.error)
          editor.removeBlocks([blockId])
        } else if (res.data.databaseId !== sourceId) editor.updateBlock(blockId, { props: { databaseId: res.data.databaseId } })
      })
      .catch(() => setDatabaseBlockPhase(blockId, null))
  }
}
