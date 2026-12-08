'use client'
/**
 * View tabs: click / arrow keys switch (the selected tab is local UI state), "+" adds a view of a type, the selected
 * tab's ⋯ renames / moves / duplicates / deletes (never the last view; undo toast from the data layer), tabs reorder
 * by pointer drag. Read-only only switches.
 */
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core'
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import Add from '@mui/icons-material/Add'
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined'
import MoreHoriz from '@mui/icons-material/MoreHoriz'
import TableChartOutlined from '@mui/icons-material/TableChartOutlined'
import ViewKanbanOutlined from '@mui/icons-material/ViewKanbanOutlined'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import IconButton from '@mui/material/IconButton'
import InputBase from '@mui/material/InputBase'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import { type JSX, type KeyboardEvent, type PointerEventHandler, useRef, useState } from 'react'
import { DB_LIMITS } from '@/domain/note-db/limits'
import type { DbViewType } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import type { DbViewDTO } from './contract'
import { useDbApi } from './data/api'
import { previousId, sameDbId } from './data/optimistic'
import { dndAccessibility, horizontalOnly, usePointerSensors } from './dnd'
import { dbMessages } from './messages'

const VIEW_TYPES: readonly DbViewType[] = ['TABLE', 'KANBAN', 'CALENDAR']

export function ViewIcon({ type }: { type: DbViewType }): JSX.Element {
  const Icon = type === 'TABLE' ? TableChartOutlined : type === 'KANBAN' ? ViewKanbanOutlined : CalendarMonthOutlined
  return <Icon aria-hidden="true" fontSize="inherit" />
}

/** DOM id of a view's tab, so the tabpanel can be labelled by the selected tab. */
export function viewTabId(panelId: string, viewId: string): string {
  return `${panelId}-tab-${viewId}`
}

export interface ViewTabsProps {
  selectedId: string
  onSelect: (viewId: string) => void
  /** id of the element showing the selected view (aria-controls). */
  panelId: string
}

export function ViewTabs(p: ViewTabsProps): JSX.Element {
  const api = useDbApi()
  const all = useT(dbMessages)
  const t = all.views
  const views = api.db.views
  const sensors = usePointerSensors()
  const listRef = useRef<HTMLDivElement>(null)
  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null)
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)

  const focusTab = (id: string) =>
    [...(listRef.current?.querySelectorAll<HTMLElement>('[data-view-id]') ?? [])].find((el) => el.dataset.viewId === id)?.focus()
  const onKeyDown = (e: KeyboardEvent) => {
    const i = views.findIndex((v) => sameDbId(v.id, p.selectedId))
    let j = -1
    if (e.key === 'ArrowRight') j = (i + 1) % views.length
    else if (e.key === 'ArrowLeft') j = (i - 1 + views.length) % views.length
    else if (e.key === 'Home') j = 0
    else if (e.key === 'End') j = views.length - 1
    if (j < 0 || renaming !== null) return
    e.preventDefault()
    const v = views[j]!
    p.onSelect(v.id)
    focusTab(v.id)
  }
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const from = views.findIndex((v) => v.id === active.id)
    const to = views.findIndex((v) => v.id === over.id)
    if (from < 0 || to < 0) return
    const after = to < from ? previousId(views, views[to]!.id) : views[to]!.id
    api.updateView(String(active.id), { afterViewId: after }, all.undo.viewConfig)
  }
  const add = (type: DbViewType) => {
    setAddAnchor(null)
    void api.createView(type).then((id) => {
      if (id !== '') p.onSelect(id)
    })
  }
  const menuView = menu ? views.find((v) => sameDbId(v.id, menu.id)) : undefined

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, borderBottom: 1, borderColor: 'divider' }}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[horizontalOnly]}
        onDragEnd={onDragEnd}
        accessibility={dndAccessibility(all.dnd, (id) => views.find((v) => v.id === id)?.name ?? '')}
      >
        <SortableContext items={views.map((v) => v.id)} strategy={horizontalListSortingStrategy}>
          <Box
            ref={listRef}
            role="tablist"
            aria-label={t.tabsLabel}
            onKeyDown={onKeyDown}
            sx={{ display: 'flex', alignItems: 'center', gap: 0.25, minWidth: 0, overflowX: 'auto', scrollbarWidth: 'thin' }}
          >
            {views.map((v) => (
              <ViewTab
                key={v.id}
                view={v}
                selected={sameDbId(v.id, p.selectedId)}
                panelId={p.panelId}
                canEdit={api.canEdit}
                renaming={renaming === v.id}
                moreLabel={`${all.toolbar.more} ${v.name}`}
                renameLabel={t.rename}
                onSelect={() => p.onSelect(v.id)}
                onMenu={(anchor) => setMenu({ id: v.id, anchor })}
                onRename={(name) => {
                  setRenaming(null)
                  const n = name.trim()
                  if (n !== '' && n !== v.name) api.updateView(v.id, { name: n }, all.undo.viewConfig)
                  focusTab(v.id)
                }}
              />
            ))}
          </Box>
        </SortableContext>
      </DndContext>
      {api.canEdit ? (
        <IconButton size="small" aria-label={t.add} disabled={views.length >= DB_LIMITS.views} onClick={(e) => setAddAnchor(e.currentTarget)} data-testid="db-add-view">
          <Add fontSize="small" />
        </IconButton>
      ) : null}
      <Menu anchorEl={addAnchor} open={addAnchor !== null} onClose={() => setAddAnchor(null)}>
        {VIEW_TYPES.map((type) => (
          <MenuItem key={type} onClick={() => add(type)}>
            <ListItemIcon>
              <ViewIcon type={type} />
            </ListItemIcon>
            <ListItemText>{t[type]}</ListItemText>
          </MenuItem>
        ))}
      </Menu>
      <Menu
        anchorEl={
          menu
            ? () =>
                menu.anchor.isConnected
                  ? menu.anchor
                  : ([...(listRef.current?.querySelectorAll<HTMLElement>('[data-view-id]') ?? [])].find((el) => sameDbId(el.dataset.viewId ?? '', menu.id)) ?? menu.anchor)
            : null
        }
        open={menu !== null && menuView !== undefined}
        onClose={() => setMenu(null)}
      >
        <MenuItem
          onClick={() => {
            setMenu(null)
            if (menuView) setRenaming(menuView.id)
          }}
        >
          {t.rename}
        </MenuItem>
        <MenuItem
          disabled={!menuView || views[0]?.id === menuView.id}
          onClick={() => {
            setMenu(null)
            if (!menuView) return
            const i = views.findIndex((v) => v.id === menuView.id)
            api.updateView(menuView.id, { afterViewId: i >= 2 ? views[i - 2]!.id : null }, all.undo.viewConfig)
          }}
        >
          {t.moveLeft}
        </MenuItem>
        <MenuItem
          disabled={!menuView || views[views.length - 1]?.id === menuView.id}
          onClick={() => {
            setMenu(null)
            if (!menuView) return
            const i = views.findIndex((v) => v.id === menuView.id)
            api.updateView(menuView.id, { afterViewId: views[i + 1]!.id }, all.undo.viewConfig)
          }}
        >
          {t.moveRight}
        </MenuItem>
        <MenuItem
          disabled={views.length >= DB_LIMITS.views}
          onClick={() => {
            setMenu(null)
            if (!menuView) return
            void api.createView(menuView.type, { copyFromViewId: menuView.id }).then((id) => {
              if (id !== '') p.onSelect(id)
            })
          }}
        >
          {t.duplicate}
        </MenuItem>
        <MenuItem
          disabled={views.length <= 1}
          onClick={() => {
            setMenu(null)
            if (!menuView) return
            if (sameDbId(menuView.id, p.selectedId)) {
              const other = views.find((v) => !sameDbId(v.id, menuView.id))
              if (other) p.onSelect(other.id)
            }
            api.deleteView(menuView.id)
          }}
        >
          <ListItemText primary={t.delete} secondary={views.length <= 1 ? all.toasts.lastView : undefined} />
        </MenuItem>
      </Menu>
    </Box>
  )
}

function ViewTab(p: {
  view: DbViewDTO
  selected: boolean
  panelId: string
  canEdit: boolean
  renaming: boolean
  moreLabel: string
  renameLabel: string
  onSelect: () => void
  onMenu: (anchor: HTMLElement) => void
  onRename: (name: string) => void
}): JSX.Element {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: p.view.id, disabled: !p.canEdit || p.renaming })
  const [draft, setDraft] = useState(p.view.name)
  const done = useRef(false)
  return (
    <Box
      ref={setNodeRef}
      sx={{
        display: 'flex',
        alignItems: 'center',
        flex: 'none',
        borderBottom: 2,
        borderColor: p.selected ? 'primary.main' : 'transparent',
        opacity: isDragging ? 0.6 : 1,
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {p.renaming ? (
        <InputBase
          autoFocus
          value={draft}
          sx={{ fontSize: '0.875rem', px: 1, width: 140 }}
          slotProps={{ input: { 'aria-label': p.renameLabel, maxLength: DB_LIMITS.name } }}
          onFocus={(e) => (e.target as HTMLInputElement).select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              done.current = true
              p.onRename(draft)
            } else if (e.key === 'Escape') {
              done.current = true
              p.onRename(p.view.name)
            }
          }}
          onBlur={() => {
            if (!done.current) p.onRename(draft)
            done.current = false
          }}
        />
      ) : (
        <ButtonBase
          role="tab"
          id={viewTabId(p.panelId, p.view.id)}
          data-view-id={p.view.id}
          aria-selected={p.selected}
          aria-controls={p.panelId}
          tabIndex={p.selected ? 0 : -1}
          onClick={p.onSelect}
          // pointer drag only: Enter / Space / arrows stay the tablist's (keyboard reorder = ⋯ ย้ายซ้าย / ขวา)
          onPointerDown={p.canEdit ? (listeners?.onPointerDown as PointerEventHandler<HTMLButtonElement> | undefined) : undefined}
          sx={{
            gap: 0.75,
            px: 1,
            py: 0.75,
            borderRadius: 1,
            fontSize: '0.875rem',
            fontWeight: p.selected ? 600 : 400,
            color: p.selected ? 'text.primary' : 'text.secondary',
            whiteSpace: 'nowrap',
            '&:hover': { bgcolor: pastel.grey.bg },
            '&.Mui-focusVisible': { outline: 2, outlineColor: 'primary.main' },
          }}
        >
          <Box component="span" sx={{ display: 'inline-flex', fontSize: '1rem' }}>
            <ViewIcon type={p.view.type} />
          </Box>
          {p.view.name}
        </ButtonBase>
      )}
      {p.canEdit && p.selected && !p.renaming ? (
        <IconButton size="small" aria-label={p.moreLabel} onClick={(e) => p.onMenu(e.currentTarget)} sx={{ ml: -0.5 }}>
          <MoreHoriz fontSize="inherit" />
        </IconButton>
      ) : null}
    </Box>
  )
}
