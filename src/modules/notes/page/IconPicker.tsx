'use client'
/** Curated emoji grid for the page icon (NOTE-01). */
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Popover from '@mui/material/Popover'
import Typography from '@mui/material/Typography'
import { useId, useState } from 'react'
import { useT } from '@/i18n/client'
import { PAGE_ICONS } from '../lib/icons'
import { notesMessages } from '../messages'
import { Glyph } from '@/ui/Glyph'

export function IconPicker({ icon, fallback, canEdit, onPick }: { icon: string | null; fallback: string; canEdit: boolean; onPick: (icon: string | null) => void }) {
  const t = useT(notesMessages).icon
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const titleId = useId()
  const shown = icon ?? fallback
  if (!canEdit) {
    return (
      <Box component="span" aria-hidden sx={{ fontSize: 40, lineHeight: 1 }}>
        <Glyph icon={shown} />
      </Box>
    )
  }
  const pick = (next: string | null) => {
    setAnchor(null)
    if (next !== icon) onPick(next)
  }
  return (
    <>
      <IconButton aria-label={t.button} aria-haspopup="dialog" onClick={(e) => setAnchor(e.currentTarget)} sx={{ fontSize: 40, lineHeight: 1, width: 60, height: 60, borderRadius: '16px', ml: -1.25 }}>
        <Glyph icon={shown} />
      </IconButton>
      <Popover open={anchor !== null} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} slotProps={{ paper: { role: 'dialog', 'aria-labelledby': titleId, sx: { p: 1.5, maxWidth: 'calc(100vw - 32px)' } } }}>
        <Typography id={titleId} variant="subtitle2" component="h2" sx={{ mb: 1 }}>
          {t.dialogTitle}
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(8, 36px)', sm: 'repeat(12, 36px)' }, gap: 0.25 }}>
          {PAGE_ICONS.map((e) => (
            <IconButton key={e} aria-label={e} aria-pressed={e === icon} onClick={() => pick(e)} sx={{ fontSize: 20, width: 36, height: 36, borderRadius: '10px', ...(e === icon ? { bgcolor: 'var(--pt-accent-bg)' } : {}) }}>
              <Glyph icon={e} />
            </IconButton>
          ))}
        </Box>
        {icon !== null && (
          <Button size="small" onClick={() => pick(null)} sx={{ mt: 1 }}>
            {t.remove}
          </Button>
        )}
      </Popover>
    </>
  )
}
