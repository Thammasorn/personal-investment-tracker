'use client'
/**
 * "กำลังบันทึก… / บันทึกแล้ว / บันทึกไม่สำเร็จ" (NOTE-03). `data-save-state` + `data-dirty` give e2e a deterministic
 * wait: "saved" with `data-dirty="false"` means the latest edit is on the server.
 */
import CloudDoneOutlinedIcon from '@mui/icons-material/CloudDoneOutlined'
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined'
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
import Box from '@mui/material/Box'
import type { JSX } from 'react'
import { useT } from '@/i18n/client'
import { notesMessages } from '../messages'
import type { SaveState } from './useAutosave'

export function SaveStatus({ state, pending = false }: { state: SaveState; pending?: boolean }): JSX.Element {
  const t = useT(notesMessages).editor.saveStatus
  const shown: SaveState = state === 'saved' && pending ? 'saving' : state
  const text = shown === 'saving' ? t.saving : shown === 'saved' ? t.saved : shown === 'error' ? t.error : pending ? t.saving : ''
  return (
    <Box
      role="status"
      aria-live="polite"
      data-save-state={state}
      data-dirty={pending ? 'true' : 'false'}
      data-testid="save-status"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        minHeight: 24,
        fontSize: '0.78rem',
        whiteSpace: 'nowrap',
        color: shown === 'error' ? 'error.main' : 'text.secondary',
        '& svg': { fontSize: 16 },
        '@keyframes pt-spin': { to: { transform: 'rotate(-360deg)' } },
      }}
    >
      {text !== '' && (shown === 'error' ? <CloudOffOutlinedIcon /> : shown === 'saved' ? <CloudDoneOutlinedIcon /> : <SyncOutlinedIcon sx={{ animation: 'pt-spin 1.2s linear infinite' }} />)}
      {text}
    </Box>
  )
}
