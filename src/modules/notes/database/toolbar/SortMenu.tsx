'use client'
/**
 * The view's sorts (NOTE-17): up to 3 keys (column + น้อย→มาก / มาก→น้อย), applied in order. Shared view settings:
 * every change is one updateView. Sorts on deleted columns stay stored (they return with the column) but are not shown.
 */
import Close from '@mui/icons-material/Close'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import Popover from '@mui/material/Popover'
import TextField from '@mui/material/TextField'
import type { JSX } from 'react'
import { DB_LIMITS, liveConfig } from '@/domain/note-db'
import type { ViewSort } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import type { DbViewDTO } from '../contract'
import { useDbApi } from '../data/api'
import { stopUndoKeys } from '../menus/keys'
import { dbMessages } from '../messages'

export interface ToolbarMenuProps {
  anchorEl: HTMLElement | null
  view: DbViewDTO
  onClose: () => void
}

export const panelSx = { display: 'flex', flexDirection: 'column', gap: 1.25, p: 2, width: 420, maxWidth: 'calc(100vw - 32px)' } as const
export const rowSx = { display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 } as const

export function ToolbarPopover(p: ToolbarMenuProps & { label: string; children: JSX.Element }): JSX.Element {
  return (
    <Popover
      open={p.anchorEl !== null}
      anchorEl={p.anchorEl}
      onClose={p.onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': p.label, onKeyDown: stopUndoKeys } }}
    >
      {p.children}
    </Popover>
  )
}

export function SortMenu(p: ToolbarMenuProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).toolbar
  const cols = api.db.columns
  const sorts = liveConfig(p.view.config, cols).sorts ?? []
  const save = (next: ViewSort[]) => api.updateView(p.view.id, { config: { ...p.view.config, sorts: next } })
  const used = new Set(sorts.map((x) => x.columnId))
  const free = cols.filter((c) => !used.has(c.id))
  return (
    <ToolbarPopover {...p} label={t.sort(sorts.length)}>
      <Box sx={panelSx} data-testid="db-sort-menu">
        {sorts.map((x, i) => (
          <Box key={x.columnId} sx={rowSx}>
            <TextField
              select
              size="small"
              sx={{ flex: 1, minWidth: 0 }}
              value={x.columnId}
              slotProps={{ htmlInput: { 'aria-label': t.sortColumn } }}
              onChange={(e) => save(sorts.map((y, j) => (j === i ? { ...y, columnId: e.target.value } : y)))}
            >
              {cols
                .filter((c) => c.id === x.columnId || !used.has(c.id))
                .map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.name}
                  </MenuItem>
                ))}
            </TextField>
            <TextField
              select
              size="small"
              value={x.dir}
              sx={{ width: 140, flex: 'none' }}
              slotProps={{ htmlInput: { 'aria-label': t.sortDir } }}
              onChange={(e) => save(sorts.map((y, j) => (j === i ? { ...y, dir: e.target.value as ViewSort['dir'] } : y)))}
            >
              <MenuItem value="ASC">{t.asc}</MenuItem>
              <MenuItem value="DESC">{t.desc}</MenuItem>
            </TextField>
            <IconButton aria-label={t.removeSort} onClick={() => save(sorts.filter((_, j) => j !== i))}>
              <Close fontSize="small" />
            </IconButton>
          </Box>
        ))}
        <Button
          size="small"
          disabled={sorts.length >= DB_LIMITS.sorts || free.length === 0}
          onClick={() => save([...sorts, { columnId: free[0]!.id, dir: 'ASC' }])}
          sx={{ alignSelf: 'flex-start' }}
        >
          {t.addSort}
        </Button>
      </Box>
    </ToolbarPopover>
  )
}
