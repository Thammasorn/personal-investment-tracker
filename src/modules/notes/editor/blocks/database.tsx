'use client'
/**
 * The `database` block (NOTE-17): a non-text island holding only `databaseId`; the data is read from the database
 * tables at render time. `meta.selectable = false` → BlockNote's node view stops every event from inside (keys,
 * paste, mouse, drag), so a Backspace in a cell edits the cell; the side menu still drags / deletes the whole block.
 * `databaseId === ''` → "กำลังสร้างฐานข้อมูล…" while this tab's slash item creates it.
 */
import { createReactBlockSpec } from '@blocknote/react'
import Box from '@mui/material/Box'
import Skeleton from '@mui/material/Skeleton'
import type { JSX } from 'react'
import { useT } from '@/i18n/client'
import { databaseTitleOf, useDatabaseBlockPhase } from '../../database/block-state'
import { DatabaseBlockView, DatabaseNotFound } from '../../database/DatabaseBlockView'
import { dbMessages } from '../../database/messages'
import { databaseConfig, islandMeta } from '../block-configs'
import { usePageEditor } from '../PageEditorContext'
import { sideMenuAnchor } from '../side-menu-offset'

function DatabaseBlock({ blockId, databaseId, editorEditable }: { blockId: string; databaseId: string; editorEditable: boolean }): JSX.Element {
  const ctx = usePageEditor()
  const phase = useDatabaseBlockPhase(blockId)
  const t = useT(dbMessages)
  const island = (child: JSX.Element) => (
    <Box className="app-db-island" data-db-island="" contentEditable={false} suppressContentEditableWarning sx={{ width: '100%', minWidth: 0 }}>
      {child}
    </Box>
  )
  if (databaseId === '' || phase === 'copying' || !ctx) {
    const busy = phase !== null
    const text = phase === 'copying' ? t.copying : phase === 'creating' ? t.creating : t.notFound
    if (!busy && databaseId === '') return island(<DatabaseNotFound databaseId="" />)
    return island(
      <Box data-testid="db-block" data-state={phase ?? 'missing'} role="region" aria-label={text} aria-busy={busy} sx={{ py: 1 }}>
        <span role="status" {...sideMenuAnchor}>
          {text}
        </span>
        <Skeleton variant="rounded" height={136} sx={{ mt: 1 }} />
      </Box>,
    )
  }
  return island(<DatabaseBlockView pageId={ctx.pageId} databaseId={databaseId} blockId={blockId} editable={ctx.canEdit && editorEditable} />)
}

export const createDatabaseBlock = createReactBlockSpec(databaseConfig, {
  meta: islandMeta,
  render: ({ block, editor }) => <DatabaseBlock blockId={block.id} databaseId={block.props.databaseId} editorEditable={editor.isEditable} />,
  // copy to other apps: the database title only, never the data
  toExternalHTML: ({ block }) => <p>{databaseTitleOf(block.props.databaseId) || 'ฐานข้อมูล'}</p>,
})
