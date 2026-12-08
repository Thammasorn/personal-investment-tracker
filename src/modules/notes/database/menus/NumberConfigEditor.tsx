'use client'
/** NUMBER display settings (NOTE-17): decimals shown ("ตามค่าจริง" or 0–6) and the thousands separator. Display only. */
import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import MenuItem from '@mui/material/MenuItem'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import type { JSX } from 'react'
import { DB_LIMITS, numberConfigOf } from '@/domain/note-db'
import { useT } from '@/i18n/client'
import type { DbColumnDTO } from '../contract'
import { useDbApi } from '../data/api'
import { dbMessages } from '../messages'

const AUTO = 'auto'

export function NumberConfigEditor({ column }: { column: DbColumnDTO }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).columnMenu
  const cfg = numberConfigOf(column)
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 2, py: 1 }}>
      <TextField
        select
        size="small"
        label={t.decimals}
        value={cfg.decimals === null ? AUTO : String(cfg.decimals)}
        onChange={(e) => api.updateColumn(column.id, { config: { ...cfg, decimals: e.target.value === AUTO ? null : Number(e.target.value) } })}
      >
        <MenuItem value={AUTO}>{t.decimalsAuto}</MenuItem>
        {Array.from({ length: DB_LIMITS.decimalsMax + 1 }, (_, i) => (
          <MenuItem key={i} value={String(i)}>
            {i}
          </MenuItem>
        ))}
      </TextField>
      <FormControlLabel
        sx={{ ml: 0, gap: 1 }}
        control={<Switch size="small" checked={cfg.thousands} onChange={(e) => api.updateColumn(column.id, { config: { ...cfg, thousands: e.target.checked } })} />}
        label={t.thousands}
      />
    </Box>
  )
}
