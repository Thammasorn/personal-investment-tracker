'use client'
/**
 * The column header menu (NOTE-17): name · เปลี่ยนชนิด (not TITLE / LIVE) · type settings (options / number display;
 * LIVE shows where its value comes from) · sort ↑/↓ (= the view's only sort) · กรอง (opens the filter menu with a new
 * filter) · ซ่อนในมุมมองนี้ · move left / right (keyboard alternative to dragging the header) · insert left / right ·
 * duplicate (not LIVE) · delete (not TITLE). A Popover (not a Menu) so typing in the name / option fields never
 * triggers menu typeahead. No confirm dialog: destructive items toast "เลิกทำ" from the data layer.
 */
import ArrowDownward from '@mui/icons-material/ArrowDownward'
import ArrowUpward from '@mui/icons-material/ArrowUpward'
import ChevronLeft from '@mui/icons-material/ChevronLeft'
import ChevronRight from '@mui/icons-material/ChevronRight'
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined'
import DeleteOutlined from '@mui/icons-material/DeleteOutlined'
import EastOutlined from '@mui/icons-material/EastOutlined'
import FilterListOutlined from '@mui/icons-material/FilterListOutlined'
import KeyboardArrowDown from '@mui/icons-material/KeyboardArrowDown'
import KeyboardArrowUp from '@mui/icons-material/KeyboardArrowUp'
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined'
import WestOutlined from '@mui/icons-material/WestOutlined'
import Box from '@mui/material/Box'
import Divider from '@mui/material/Divider'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import MenuItem from '@mui/material/MenuItem'
import MenuList from '@mui/material/MenuList'
import Popover, { type PopoverProps } from '@mui/material/Popover'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { type JSX, type ReactNode, useState } from 'react'
import { DB_LIMITS, liveConfigOf, visibleColumns } from '@/domain/note-db'
import { useT } from '@/i18n/client'
import { TypeIcon, USER_COLUMN_TYPES } from '../cells'
import type { DbColumnDTO, DbViewDTO } from '../contract'
import { useDbApi } from '../data/api'
import { findById, previousId, sameDbId } from '../data/optimistic'
import { dbMessages } from '../messages'
import { stopUndoKeys } from './keys'
import { NumberConfigEditor } from './NumberConfigEditor'
import { OptionsEditor, SectionTitle } from './OptionsEditor'

export interface ColumnMenuProps {
  /** An element, or a function MUI calls at every positioning (TableView: the column's live header). */
  anchorEl: PopoverProps['anchorEl'] | null
  columnId: string
  view: DbViewDTO
  onClose: () => void
  /** A just-created column opens with its name field focused and selected. */
  focusName?: boolean
  /** "กรอง" → the toolbar's filter menu with a new filter on this column. */
  onFilter?: (columnId: string) => void
  /** A column inserted left / right (its temp id): the caller opens its menu with the name focused. */
  onInserted?: (columnId: string) => void
}

export function ColumnMenu(p: ColumnMenuProps): JSX.Element | null {
  const api = useDbApi()
  const t = useT(dbMessages).columnMenu
  const column = findById(api.db.columns, p.columnId)
  if (!column) return null
  return (
    <Popover
      open={p.anchorEl != null}
      anchorEl={p.anchorEl}
      onClose={p.onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { 'aria-label': t.label(column.name), role: 'dialog', onKeyDown: stopUndoKeys, sx: { width: 300, maxWidth: 'calc(100vw - 32px)' } } }}
    >
      <ColumnMenuBody {...p} column={column} />
    </Popover>
  )
}

function Item(p: { icon: ReactNode; label: string; secondary?: string; onClick: () => void; disabled?: boolean; danger?: boolean }): JSX.Element {
  return (
    <MenuItem disabled={p.disabled ?? false} onClick={p.onClick} sx={{ minHeight: 40, ...(p.danger ? { color: 'error.main' } : {}) }}>
      <ListItemIcon sx={p.danger ? { color: 'inherit' } : undefined}>{p.icon}</ListItemIcon>
      <ListItemText primary={p.label} secondary={p.secondary} />
    </MenuItem>
  )
}

function ColumnMenuBody(p: ColumnMenuProps & { column: DbColumnDTO }): JSX.Element {
  const api = useDbApi()
  const all = useT(dbMessages)
  const t = all.columnMenu
  const { column, view } = p
  const isTitle = column.type === 'TITLE'
  const isLive = column.type === 'LIVE'
  const [name, setName] = useState(column.name)
  const [typesOpen, setTypesOpen] = useState(false)
  const full = api.db.columns.length >= DB_LIMITS.columns
  const live = liveConfigOf(column)
  const source = live ? findById(api.db.columns, live.sourceColumnId) : undefined

  // the view's movable columns (TITLE is pinned first in a table)
  const movable = visibleColumns(api.db.columns, view).filter((c) => c.type !== 'TITLE')
  const at = movable.findIndex((c) => sameDbId(c.id, column.id))

  const commitName = () => {
    const n = name.trim()
    if (n === '' || n === column.name) setName(column.name)
    else api.updateColumn(column.id, { name: n })
  }
  const run = (fn: () => void) => () => {
    commitName()
    p.onClose()
    fn()
  }
  const sortBy = (dir: 'ASC' | 'DESC') => api.updateView(view.id, { config: { ...view.config, sorts: [{ columnId: column.id, dir }] } })
  const hide = () => api.updateView(view.id, { config: { ...view.config, hiddenColumnIds: [...(view.config.hiddenColumnIds ?? []), column.id] } })
  const insert = (left: boolean) => {
    const after = left ? previousId(api.db.columns, column.id) : column.id
    void api.createColumn('TEXT', { afterColumnId: after }).then((id) => {
      if (id !== '') p.onInserted?.(id)
    })
  }
  const move = (delta: -1 | 1) => {
    const target = movable[at + delta]
    if (!target) return
    api.updateColumn(column.id, { afterColumnId: delta < 0 ? previousId(api.db.columns, target.id) : target.id })
  }

  return (
    <Box data-testid="db-column-menu" sx={{ display: 'flex', flexDirection: 'column', pt: 2 }}>
      <Box sx={{ px: 2 }}>
        <TextField
          size="small"
          fullWidth
          label={t.rename}
          value={name}
          autoFocus={p.focusName ?? false}
          onFocus={(e) => {
            if (p.focusName) e.target.select()
          }}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') e.stopPropagation()
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              commitName()
              p.onClose()
            }
          }}
          slotProps={{ htmlInput: { maxLength: DB_LIMITS.name } }}
        />
      </Box>
      {isTitle ? null : isLive ? (
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', px: 2, py: 1.5 }}>
          <Box component="span" sx={{ display: 'inline-flex', fontSize: '1.2rem', color: 'text.secondary', pt: 0.25 }}>
            <TypeIcon type="LIVE" />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {all.types.LIVE}
              {live ? ` · ${all.live.fields[live.field]}` : ''}
            </Typography>
            <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
              {source ? `${all.live.pickSource}: ${source.name}` : all.typeHints.LIVE}
            </Typography>
          </Box>
        </Box>
      ) : (
        <MenuList dense autoFocusItem={!(p.focusName ?? false)} sx={{ pb: 0 }}>
          <MenuItem onClick={() => setTypesOpen((x) => !x)} aria-expanded={typesOpen} sx={{ minHeight: 40 }}>
            <ListItemIcon sx={{ fontSize: '1.2rem' }}>
              <TypeIcon type={column.type} />
            </ListItemIcon>
            <ListItemText primary={t.changeType} secondary={all.types[column.type]} />
            {typesOpen ? <KeyboardArrowUp fontSize="small" /> : <KeyboardArrowDown fontSize="small" />}
          </MenuItem>
          {typesOpen
            ? USER_COLUMN_TYPES.map((type) => (
                <MenuItem key={type} selected={type === column.type} sx={{ pl: 4, minHeight: 40 }} onClick={run(() => api.changeColumnType(column.id, type))}>
                  <ListItemIcon sx={{ fontSize: '1.2rem' }}>
                    <TypeIcon type={type} />
                  </ListItemIcon>
                  <ListItemText>{all.types[type]}</ListItemText>
                </MenuItem>
              ))
            : null}
        </MenuList>
      )}
      {column.type === 'SELECT' || column.type === 'MULTI_SELECT' ? <OptionsEditor column={column} /> : null}
      {column.type === 'NUMBER' ? (
        <>
          <SectionTitle>{t.config}</SectionTitle>
          <NumberConfigEditor column={column} />
        </>
      ) : null}
      <Divider />
      <MenuList dense autoFocusItem={isTitle && !(p.focusName ?? false)}>
        <Item icon={<ArrowUpward fontSize="small" />} label={t.sortAsc} onClick={run(() => sortBy('ASC'))} />
        <Item icon={<ArrowDownward fontSize="small" />} label={t.sortDesc} onClick={run(() => sortBy('DESC'))} />
        <Item icon={<FilterListOutlined fontSize="small" />} label={t.filter} onClick={run(() => p.onFilter?.(column.id))} />
        {isTitle ? null : <Item icon={<VisibilityOffOutlined fontSize="small" />} label={t.hide} onClick={run(hide)} />}
        {isTitle ? null : <Item icon={<ChevronLeft fontSize="small" />} label={t.moveLeft} disabled={at <= 0} onClick={run(() => move(-1))} />}
        {isTitle ? null : <Item icon={<ChevronRight fontSize="small" />} label={t.moveRight} disabled={at < 0 || at >= movable.length - 1} onClick={run(() => move(1))} />}
        <Divider />
        {isTitle ? null : <Item icon={<WestOutlined fontSize="small" />} label={t.insertLeft} disabled={full} onClick={run(() => insert(true))} />}
        <Item icon={<EastOutlined fontSize="small" />} label={t.insertRight} disabled={full} onClick={run(() => insert(false))} />
        {isTitle || isLive ? null : <Item icon={<ContentCopyOutlined fontSize="small" />} label={t.duplicate} disabled={full} onClick={run(() => api.duplicateColumn(column.id))} />}
        {isTitle ? null : <Item icon={<DeleteOutlined fontSize="small" />} label={t.delete} danger onClick={run(() => api.deleteColumn(column.id))} />}
      </MenuList>
    </Box>
  )
}
