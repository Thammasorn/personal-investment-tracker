'use client'
/**
 * "+" column (NOTE-17): pick a type — the column is created at once with a default name ("ข้อความ", "ตัวเลข 2") and
 * `onCreated` gets its (temp) id so the caller can open its menu with the name focused. "เพิ่มคอลัมน์ข้อมูลสด" opens a
 * small second step: the source "หุ้น/กองทุน" column (pre-picked when there is one) and the value to show (price,
 * today's change, units, value, P&L). Without an INSTRUMENT column the item is disabled and says why.
 */
import ArrowBack from '@mui/icons-material/ArrowBack'
import Box from '@mui/material/Box'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import MenuItem from '@mui/material/MenuItem'
import MenuList from '@mui/material/MenuList'
import Popover from '@mui/material/Popover'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { type JSX, useState } from 'react'
import { DB_LIMITS } from '@/domain/note-db/limits'
import { type DbColumnType, LIVE_FIELDS, type LiveField } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { TypeIcon, USER_COLUMN_TYPES } from '../cells'
import { useDbApi } from '../data/api'
import { findById } from '../data/optimistic'
import { dbMessages } from '../messages'
import { stopUndoKeys } from './keys'

export interface AddColumnMenuProps {
  anchorEl: HTMLElement | null
  onClose: () => void
  /** Called with the new column's id (a temp id until the server answers). */
  onCreated?: (columnId: string) => void
  /** `null` = first; omitted = last. */
  afterColumnId?: string | null
}

export function AddColumnMenu(p: AddColumnMenuProps): JSX.Element {
  const t = useT(dbMessages)
  return (
    <Popover
      open={p.anchorEl !== null}
      anchorEl={p.anchorEl}
      onClose={p.onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': t.table.addColumn, onKeyDown: stopUndoKeys, sx: { width: 320, maxWidth: 'calc(100vw - 32px)' } } }}
    >
      {p.anchorEl !== null ? <AddColumnBody {...p} /> : null}
    </Popover>
  )
}

function AddColumnBody(p: AddColumnMenuProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const [step, setStep] = useState<'types' | 'live'>('types')
  const instrumentCols = api.db.columns.filter((c) => c.type === 'INSTRUMENT')
  const [sourceId, setSourceId] = useState<string>(instrumentCols[0]?.id ?? '')
  const full = api.db.columns.length >= DB_LIMITS.columns
  const after = p.afterColumnId !== undefined ? { afterColumnId: p.afterColumnId } : {}

  const create = (type: DbColumnType, live?: { sourceColumnId: string; field: LiveField }) => {
    p.onClose()
    void api.createColumn(type, { ...after, ...(live ? { live } : {}) }).then((id) => {
      if (id !== '') p.onCreated?.(id)
    })
  }

  if (step === 'live') {
    const source = findById(instrumentCols, sourceId) ?? instrumentCols[0]
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pt: 1 }} data-testid="db-add-live">
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1 }}>
          <IconButton aria-label={t.live.back} onClick={() => setStep('types')}>
            <ArrowBack fontSize="small" />
          </IconButton>
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            {t.live.add}
          </Typography>
        </Box>
        {instrumentCols.length > 1 ? (
          <Box sx={{ px: 2 }}>
            <TextField select size="small" fullWidth label={t.live.pickSource} value={source?.id ?? ''} onChange={(e) => setSourceId(e.target.value)}>
              {instrumentCols.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.name}
                </MenuItem>
              ))}
            </TextField>
          </Box>
        ) : (
          <Typography variant="caption" sx={{ px: 2, color: 'text.secondary' }}>
            {t.live.pickSource}: {source?.name ?? ''}
          </Typography>
        )}
        <Typography variant="overline" component="div" sx={{ px: 2, color: 'text.secondary', lineHeight: 2 }}>
          {t.live.pickField}
        </Typography>
        <MenuList dense autoFocusItem sx={{ pt: 0 }}>
          {LIVE_FIELDS.map((field) => (
            <MenuItem key={field} disabled={!source} sx={{ minHeight: 40 }} onClick={() => source && create('LIVE', { sourceColumnId: source.id, field })}>
              <ListItemText>{t.live.fields[field]}</ListItemText>
            </MenuItem>
          ))}
        </MenuList>
      </Box>
    )
  }

  const noInstrument = instrumentCols.length === 0
  return (
    <MenuList dense autoFocusItem aria-label={t.table.addColumn}>
      {USER_COLUMN_TYPES.map((type) => (
        <MenuItem key={type} disabled={full} onClick={() => create(type)} sx={{ minHeight: 40 }}>
          <ListItemIcon sx={{ fontSize: '1.2rem' }}>
            <TypeIcon type={type} />
          </ListItemIcon>
          <ListItemText
            primary={t.types[type]}
            secondary={type === 'INSTRUMENT' ? t.typeHints.INSTRUMENT : undefined}
            slotProps={{ secondary: { sx: { whiteSpace: 'normal' } } }}
          />
        </MenuItem>
      ))}
      <Divider />
      <MenuItem disabled={full || noInstrument} onClick={() => setStep('live')} sx={{ minHeight: 40 }} data-testid="db-add-live-item">
        <ListItemIcon sx={{ fontSize: '1.2rem' }}>
          <TypeIcon type="LIVE" />
        </ListItemIcon>
        <ListItemText
          primary={t.live.add}
          secondary={noInstrument ? t.live.needInstrument : t.typeHints.LIVE}
          slotProps={{ secondary: { sx: { whiteSpace: 'normal' } } }}
        />
      </MenuItem>
    </MenuList>
  )
}
