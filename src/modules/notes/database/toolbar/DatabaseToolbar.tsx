'use client'
/**
 * The view toolbar (NOTE-17): "เรียง n · กรอง n · คอลัมน์ · ⋯" of the open view, with the counts of live sorts /
 * filters; ⋯ holds the view type's own items (kanban group-by, calendar date column). Below 600 px the buttons become
 * icon buttons with a count badge. Read-only viewers get no controls. The filter menu also opens when a column menu's
 * "กรอง" added a filter (`filterRequest`).
 */
import Add from '@mui/icons-material/Add'
import FilterListOutlined from '@mui/icons-material/FilterListOutlined'
import MoreHoriz from '@mui/icons-material/MoreHoriz'
import SwapVertOutlined from '@mui/icons-material/SwapVertOutlined'
import ViewColumnOutlined from '@mui/icons-material/ViewColumnOutlined'
import Badge from '@mui/material/Badge'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Menu from '@mui/material/Menu'
import { type ComponentType, type JSX, type ReactNode, useEffect, useRef, useState } from 'react'
import { liveConfig } from '@/domain/note-db'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import type { DbViewDTO } from '../contract'
import { useDbApi } from '../data/api'
import { dbMessages } from '../messages'
import type { DatabaseViewMenuProps } from '../views'
import { ColumnsMenu } from './ColumnsMenu'
import { FilterMenu } from './FilterMenu'
import { SortMenu } from './SortMenu'

export { newFilter } from './FilterMenu'

export interface DatabaseToolbarProps {
  view: DbViewDTO
  narrow: boolean
  /** Bumped by the column menu's "กรอง": open the filter menu (the new filter is already in the view). */
  filterRequest: number
  /** The view type's own ⋯ menu items (kanban / calendar). */
  MenuItems?: ComponentType<DatabaseViewMenuProps>
  /** "+ แถวใหม่" for kanban / calendar on phones (the table has its own). */
  onNewRow?: () => void
}

type Open = 'sort' | 'filter' | 'columns' | 'more' | null

function ToolButton({
  narrow,
  icon,
  label,
  count = 0,
  active = false,
  onClick,
  register,
}: {
  narrow: boolean
  icon: ReactNode
  label: string
  count?: number
  active?: boolean
  onClick: (e: { currentTarget: HTMLElement }) => void
  /** Registers the button element (the filter menu's anchor for `filterRequest`). */
  register?: (el: HTMLButtonElement | null) => void
}): JSX.Element {
  if (narrow)
    return (
      <IconButton ref={register} aria-label={label} onClick={onClick} sx={{ width: 40, height: 40, color: active ? 'primary.main' : 'text.secondary' }}>
        <Badge badgeContent={count} color="primary" invisible={count === 0} sx={{ '& .MuiBadge-badge': { fontSize: '0.65rem', minWidth: 16, height: 16, px: 0.5 } }}>
          {icon}
        </Badge>
      </IconButton>
    )
  return (
    <Button
      ref={register}
      size="small"
      color="inherit"
      startIcon={icon}
      onClick={onClick}
      data-active={active || undefined}
      sx={{
        color: active ? pastel.lavender.fg : 'text.secondary',
        bgcolor: active ? pastel.lavender.bg : 'transparent',
        '&:hover': { bgcolor: active ? pastel.lavender.bg : 'action.hover' },
        px: 1.25,
      }}
    >
      {label}
    </Button>
  )
}

export function DatabaseToolbar(p: DatabaseToolbarProps): JSX.Element | null {
  const api = useDbApi()
  const t = useT(dbMessages).toolbar
  const [open, setOpen] = useState<Open>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const filterRef = useRef<HTMLButtonElement | null>(null)
  const live = liveConfig(p.view.config, api.db.columns)
  const nSorts = live.sorts?.length ?? 0
  const nFilters = live.filters?.length ?? 0
  const { MenuItems } = p

  const lastRequest = useRef(p.filterRequest)
  useEffect(() => {
    if (p.filterRequest === lastRequest.current) return
    lastRequest.current = p.filterRequest
    setAnchor(filterRef.current)
    setOpen('filter')
  }, [p.filterRequest])

  if (!api.canEdit) return null
  const show = (which: Open) => (e: { currentTarget: HTMLElement }) => {
    setAnchor(e.currentTarget)
    setOpen(which)
  }
  const close = () => {
    setOpen(null)
    setAnchor(null)
  }
  const menuAnchor = (which: Open) => (open === which ? anchor : null)

  return (
    <Box role="toolbar" aria-label={t.label} data-testid="db-toolbar" sx={{ display: 'flex', alignItems: 'center', gap: p.narrow ? 0 : 0.5, flex: 'none', ml: 'auto' }}>
      <ToolButton narrow={p.narrow} icon={<SwapVertOutlined fontSize="small" />} label={t.sort(nSorts)} count={nSorts} active={nSorts > 0} onClick={show('sort')} />
      <ToolButton
        narrow={p.narrow}
        icon={<FilterListOutlined fontSize="small" />}
        label={t.filter(nFilters)}
        count={nFilters}
        active={nFilters > 0}
        onClick={show('filter')}
        register={(el) => {
          filterRef.current = el
        }}
      />
      <ToolButton narrow={p.narrow} icon={<ViewColumnOutlined fontSize="small" />} label={t.columns} onClick={show('columns')} />
      {MenuItems ? (
        <IconButton aria-label={t.more} onClick={show('more')} sx={{ width: 40, height: 40, color: 'text.secondary' }}>
          <MoreHoriz fontSize="small" />
        </IconButton>
      ) : null}
      {p.onNewRow ? (
        <IconButton aria-label={t.newRow} onClick={p.onNewRow} sx={{ width: 40, height: 40, color: 'primary.main' }}>
          <Add fontSize="small" />
        </IconButton>
      ) : null}
      {MenuItems ? (
        <Menu anchorEl={menuAnchor('more')} open={open === 'more'} onClose={close}>
          <MenuItems view={p.view} close={close} />
        </Menu>
      ) : null}
      <SortMenu anchorEl={menuAnchor('sort')} view={p.view} onClose={close} />
      <FilterMenu anchorEl={menuAnchor('filter')} view={p.view} onClose={close} />
      <ColumnsMenu anchorEl={menuAnchor('columns')} view={p.view} onClose={close} />
    </Box>
  )
}
