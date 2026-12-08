'use client'
/** "คอลัมน์" (NOTE-17): show / hide each column in this view (TITLE always shown), show all / hide all. */
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import type { JSX } from 'react'
import { useT } from '@/i18n/client'
import { TypeIcon } from '../cells'
import { useDbApi } from '../data/api'
import { dbMessages } from '../messages'
import { panelSx, rowSx, ToolbarPopover, type ToolbarMenuProps } from './SortMenu'

export function ColumnsMenu(p: ToolbarMenuProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).toolbar
  const hidden = new Set(p.view.config.hiddenColumnIds ?? [])
  const cols = api.db.columns
  const save = (ids: string[]) => api.updateView(p.view.id, { config: { ...p.view.config, hiddenColumnIds: ids } })
  return (
    <ToolbarPopover {...p} label={t.columns}>
      <Box sx={{ ...panelSx, width: 300, gap: 0 }} data-testid="db-columns-menu">
        {cols.map((c) => {
          const isTitle = c.type === 'TITLE'
          return (
            <Box key={c.id} sx={{ ...rowSx, minHeight: 40 }}>
              <Box component="span" sx={{ display: 'inline-flex', fontSize: '1.1rem', color: 'text.secondary' }}>
                <TypeIcon type={c.type} />
              </Box>
              <FormControlLabel
                sx={{ flex: 1, minWidth: 0, mr: 0, justifyContent: 'space-between', '& .MuiFormControlLabel-label': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }}
                labelPlacement="start"
                label={c.name}
                control={
                  <Checkbox
                    size="small"
                    checked={isTitle || !hidden.has(c.id)}
                    disabled={isTitle}
                    onChange={(e) => save(e.target.checked ? [...hidden].filter((id) => id !== c.id) : [...hidden, c.id])}
                  />
                }
                slotProps={{ typography: { variant: 'body2' } }}
              />
            </Box>
          )
        })}
        <Box sx={{ ...rowSx, pt: 1 }}>
          <Button size="small" onClick={() => save([])}>
            {t.showAll}
          </Button>
          <Button size="small" color="inherit" onClick={() => save(cols.filter((c) => c.type !== 'TITLE').map((c) => c.id))}>
            {t.hideAll}
          </Button>
        </Box>
      </Box>
    </ToolbarPopover>
  )
}
