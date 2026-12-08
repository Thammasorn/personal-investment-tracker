'use client'
/**
 * Every live column of a row as a light property list (NOTE-17): hidden columns included, the value is the
 * CellDisplay and opens the CellEditor in place (click / Enter), checkboxes toggle, LIVE values are read-only,
 * "+ เพิ่มคอลัมน์" then the new column's menu with its name focused. Shared by the side panel and the row page.
 */
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Tooltip from '@mui/material/Tooltip'
import { type JSX, useMemo, useState } from 'react'
import { rowValue, withLive } from '@/domain/note-db'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { CellDisplay, CellEditor, CheckMark, TypeIcon } from '../cells'
import type { CellValue, DbColumnDTO, DbRowDTO } from '../contract'
import { useDbApi } from '../data/api'
import { dbMessages } from '../messages'
import { AddColumnMenu } from '../menus/AddColumnMenu'
import { ColumnMenu } from '../menus/ColumnMenu'

export interface RowPropertiesProps {
  row: DbRowDTO
  /** The view whose settings the column menu edits; the first view when absent. */
  viewId?: string
}

export function RowProperties(p: RowPropertiesProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const cols = api.db.columns.filter((c) => c.type !== 'TITLE')
  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null)
  const view = api.db.views.find((v) => v.id === p.viewId) ?? api.db.views[0]
  // LIVE cells are derived: materialise them for this row like the views do
  const [row] = useMemo(() => withLive([p.row], api.db.columns, api.live), [p.row, api.db.columns, api.live])
  return (
    <Box component="section" aria-label={t.rowPage.propertiesLabel}>
      <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(96px, 38%) 1fr', sm: '168px 1fr' }, columnGap: 1.5, rowGap: 0.25 }}>
        {cols.map((col) => (
          <Box key={col.id} sx={{ display: 'contents' }}>
            <Box component="dt" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 36, color: 'text.secondary', fontSize: '0.875rem', minWidth: 0 }}>
              <Box component="span" sx={{ display: 'inline-flex', fontSize: '1rem', flex: 'none' }}>
                <TypeIcon type={col.type} />
              </Box>
              <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {col.name}
              </Box>
            </Box>
            <Box component="dd" sx={{ m: 0, minWidth: 0, display: 'flex', alignItems: 'center' }}>
              <PropertyValue column={col} row={row!} />
            </Box>
          </Box>
        ))}
      </Box>
      {api.canEdit ? (
        <Button
          size="small"
          color="inherit"
          sx={{ mt: 0.5, color: 'text.secondary' }}
          onClick={(e) => {
            setAddAnchor(e.currentTarget)
            setMenuAnchor(e.currentTarget)
          }}
        >
          {t.panel.addColumn}
        </Button>
      ) : null}
      <AddColumnMenu anchorEl={addAnchor} onClose={() => setAddAnchor(null)} onCreated={(id) => setMenu(id)} />
      {menu && view ? <ColumnMenu anchorEl={menuAnchor} columnId={menu} view={view} focusName onClose={() => setMenu(null)} onInserted={(id) => setMenu(id)} /> : null}
    </Box>
  )
}

const valueSx = {
  width: '100%',
  minHeight: 36,
  display: 'flex',
  alignItems: 'center',
  px: 1,
  mx: -1,
  borderRadius: 1,
  cursor: 'pointer',
  '&:hover': { bgcolor: pastel.grey.bg },
  '&:focus-visible': { outline: 2, outlineColor: 'primary.main' },
} as const

function PropertyValue({ column, row }: { column: DbColumnDTO; row: DbRowDTO }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const [editing, setEditing] = useState(false)
  const write = (v: CellValue | null) => api.updateRow(row.id, { cells: { [column.id]: v } })
  const empty = rowValue(row, column) === null
  const live = column.type === 'LIVE'
  const display = <CellDisplay column={column} row={row} layout="block" />
  if (live)
    return (
      <Tooltip title={t.live.readOnly}>
        <Box sx={{ minHeight: 36, display: 'flex', alignItems: 'center' }}>
          {empty ? <Box component="span" sx={{ color: 'text.disabled' }}>—</Box> : display}
        </Box>
      </Tooltip>
    )
  if (column.type === 'CHECKBOX') {
    const checked = rowValue(row, column) === true
    return api.canEdit ? (
      <Box component="button" type="button" role="checkbox" aria-checked={checked} aria-label={column.name} onClick={() => write(checked ? null : true)} sx={{ ...valueSx, border: 0, bgcolor: 'transparent', font: 'inherit', color: 'inherit' }}>
        <CheckMark checked={checked} />
      </Box>
    ) : (
      <CheckMark checked={checked} />
    )
  }
  if (editing)
    return (
      <Box sx={{ width: '100%' }}>
        <CellEditor
          column={column}
          row={row}
          label={column.name}
          today={api.today}
          onCommit={write}
          onDone={() => setEditing(false)}
          {...(column.type === 'SELECT' || column.type === 'MULTI_SELECT' ? { createOption: (name: string) => api.addOption(column.id, name) } : {})}
        />
      </Box>
    )
  if (!api.canEdit) return empty ? <Box component="span" sx={{ color: 'text.disabled' }}>—</Box> : display
  return (
    <Box
      role="button"
      tabIndex={0}
      sx={valueSx}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a')) setEditing(true)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          setEditing(true)
        }
      }}
    >
      {empty ? (
        <Box component="span" sx={{ color: 'text.disabled', fontSize: '0.875rem' }}>
          {t.panel.emptyValue}
        </Box>
      ) : (
        display
      )}
    </Box>
  )
}
