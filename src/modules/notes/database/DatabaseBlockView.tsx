'use client'
/**
 * The database island rendered by the editor's `database` block (NOTE-17). Loads the database through the shared
 * query (DbApiProvider): a skeleton while loading, a "ไม่พบฐานข้อมูล" box when it fails, otherwise header (title +
 * toolbar), view tabs and the selected view. LIVE cells are materialised once here (domain withLive), then the open
 * view's filters and sorts apply. Rows open in the side panel (`?db=&row=`). The selected tab is per-viewer state
 * (remembered in localStorage).
 */
import SearchOff from '@mui/icons-material/SearchOff'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import useMediaQuery from '@mui/material/useMediaQuery'
import { type JSX, memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { applyView, makeCollator, withLive } from '@/domain/note-db'
import type { DbCtx } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { DataAsOf } from '@/ui'
import { sideMenuAnchor } from '../editor/side-menu-offset'
import { rememberDatabaseTitle } from './block-state'
import { CalendarMenuItems, CalendarView } from './calendar/CalendarView'
import { useDbApi } from './data/api'
import { DbApiProvider } from './data/DbApiProvider'
import { findById } from './data/optimistic'
import { undoKeyOf, useUndo } from './data/undo'
import { DatabaseHeader } from './DatabaseHeader'
import { KanbanMenuItems, KanbanView } from './kanban/KanbanView'
import { dbMessages } from './messages'
import { RowPanel } from './panel/RowPanel'
import { closeRowPanel, isOwnRowParam, openRowPanel, useRowParam } from './row-param'
import { TableView } from './table/TableView'
import { DatabaseToolbar, newFilter } from './toolbar/DatabaseToolbar'
import { ViewTabs, viewTabId } from './ViewTabs'

export interface DatabaseBlockViewProps {
  /** The page whose content holds the block. */
  pageId: string
  databaseId: string
  /** The BlockNote block id. */
  blockId: string
  editable: boolean
}

export function DatabaseSkeleton({ label }: { label?: string }): JSX.Element {
  const t = useT(dbMessages)
  return (
    <Box data-testid="db-block" role="region" aria-label={label ?? t.loading} aria-busy="true" sx={{ py: 1 }}>
      <div {...sideMenuAnchor}>
        <Skeleton variant="text" width="40%" height={36} />
      </div>
      <Skeleton variant="text" width="30%" />
      <Skeleton variant="rounded" height={136} />
    </Box>
  )
}

export function DatabaseNotFound({ databaseId, onRetry }: { databaseId: string; onRetry?: () => void }): JSX.Element {
  const t = useT(dbMessages)
  return (
    <Stack
      direction="row"
      spacing={1.5}
      data-testid="db-block"
      data-database-id={databaseId}
      data-state="not-found"
      role="note"
      sx={{ alignItems: 'center', p: 2, my: 1, borderRadius: 2, bgcolor: 'action.hover', color: 'text.secondary' }}
    >
      <SearchOff aria-hidden />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          <span {...sideMenuAnchor}>{t.notFound}</span>
        </Typography>
        <Typography variant="caption">{t.notFoundBody}</Typography>
      </Box>
      {onRetry ? (
        <Button size="small" onClick={onRetry}>
          {t.retry}
        </Button>
      ) : null}
    </Stack>
  )
}

/** Memoised (primitive props): the editor around it re-renders on every keystroke. */
export const DatabaseBlockView = memo(function DatabaseBlockView(p: DatabaseBlockViewProps): JSX.Element {
  const onOpenRow = useCallback((rowId: string) => openRowPanel(p.databaseId, rowId), [p.databaseId])
  if (p.databaseId === '') return <DatabaseSkeleton />
  return (
    <DbApiProvider
      pageId={p.pageId}
      databaseId={p.databaseId}
      editable={p.editable}
      onOpenRow={onOpenRow}
      loading={<DatabaseSkeleton />}
      notFound={(retry) => <DatabaseNotFound databaseId={p.databaseId} onRetry={retry} />}
    >
      <DatabaseBlockContent blockId={p.blockId} />
    </DbApiProvider>
  )
})

const tabKey = (databaseId: string): string => `note-db:view:${databaseId}`

function readTab(databaseId: string): string | null {
  try {
    return window.localStorage.getItem(tabKey(databaseId))
  } catch {
    return null
  }
}

/** The loaded block inside a DbApi provider. */
export function DatabaseBlockContent({ blockId }: { blockId: string }): JSX.Element {
  const api = useDbApi()
  const undo = useUndo()
  const t = useT(dbMessages)
  const db = api.db
  const narrow = useMediaQuery('(max-width:599.95px)')
  const uid = useId()
  const titleId = `${uid}-title`
  const panelId = `${uid}-view`
  const [selected, setSelectedState] = useState<string>(() => (typeof window === 'undefined' ? null : readTab(db.id)) ?? db.views[0]?.id ?? '')
  const setSelected = (id: string) => {
    setSelectedState(id)
    try {
      window.localStorage.setItem(tabKey(db.id), id)
    } catch {
      // private mode: the tab is just not remembered
    }
  }
  const view = findById(db.views, selected) ?? db.views[0]
  const [filterRequest, setFilterRequest] = useState(0)

  useEffect(() => rememberDatabaseTitle(db.id, db.title), [db.id, db.title])

  const ctx = useMemo<DbCtx>(() => ({ today: api.today, instruments: api.instruments, collator: makeCollator() }), [api.today, api.instruments])
  const allRows = useMemo(() => withLive(db.rows, db.columns, api.live), [db.rows, db.columns, api.live])
  const rows = useMemo(() => (view ? applyView(allRows, view, db.columns, ctx) : allRows), [allRows, view, db.columns, ctx])
  const hasLive = db.columns.some((c) => c.type === 'LIVE')

  const filterColumn = (columnId: string) => {
    const col = db.columns.find((c) => c.id === columnId)
    if (!view || !col) return
    api.updateView(view.id, { config: { ...view.config, filters: [...(view.config.filters ?? []), newFilter(col)] } })
    setFilterRequest((n) => n + 1)
  }

  // deep link: ?db=<id>&row=<id> that ARRIVED (page load, back / forward) scrolls the block into view
  const param = useRowParam()
  const mine = param.db === db.id
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!mine || isOwnRowParam()) return
    rootRef.current?.scrollIntoView({ block: 'start' })
  }, [mine])

  const props = view ? { view, rows, allRows, openRow: api.openRow, narrow } : null
  return (
    <Box
      ref={rootRef}
      data-testid="db-block"
      data-database-id={db.id}
      data-readonly={!api.canEdit || undefined}
      role="region"
      aria-label={t.regionLabel(db.title)}
      // Mod+Z outside a field inside the block → this database's undo stack
      onKeyDown={(e) => {
        if (e.defaultPrevented) return
        // any focused field keeps its own text undo — also fields in portals (menus, cell editor, row panel body);
        // the page editor around the block is contenteditable too, so an ancestor of the block does not count
        const field = (e.target as Element).closest('input,textarea,select,[contenteditable="true"],[contenteditable=""]')
        if (field !== null && !field.contains(e.currentTarget)) return
        const k = undoKeyOf(e.nativeEvent)
        if (!k) return
        e.preventDefault()
        void (k === 'redo' ? undo.redo() : undo.undo())
      }}
      sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, width: '100%', minWidth: 0, my: 1 }}
    >
      <DatabaseHeader blockId={blockId} titleId={titleId}>
        {view ? (
          <DatabaseToolbar
            view={view}
            narrow={narrow}
            filterRequest={filterRequest}
            {...(view.type === 'KANBAN' ? { MenuItems: KanbanMenuItems } : view.type === 'CALENDAR' ? { MenuItems: CalendarMenuItems } : {})}
          />
        ) : null}
      </DatabaseHeader>
      {view ? <ViewTabs selectedId={view.id} onSelect={setSelected} panelId={panelId} /> : null}
      <Box id={panelId} role="tabpanel" aria-labelledby={view ? viewTabId(panelId, view.id) : titleId} sx={{ minWidth: 0 }}>
        {!props ? null : props.view.type === 'TABLE' ? (
          <TableView {...props} onFilterColumn={filterColumn} />
        ) : props.view.type === 'KANBAN' ? (
          <KanbanView {...props} />
        ) : (
          <CalendarView {...props} />
        )}
      </Box>
      {hasLive && db.priceAsOf ? (
        <Box sx={{ alignSelf: 'flex-end' }}>
          <DataAsOf date={db.priceAsOf} />
        </Box>
      ) : null}
      {mine && param.row !== null ? (
        <RowPanel rowId={param.row} order={rows.map((r) => r.id)} onNavigate={(id) => openRowPanel(db.id, id)} onClose={closeRowPanel} />
      ) : null}
    </Box>
  )
}
