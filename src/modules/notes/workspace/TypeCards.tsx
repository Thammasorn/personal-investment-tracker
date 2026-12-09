'use client'
/** NOTE-04: the note types as pastel cards — used by the "new page" dialog, the blank-page template chooser and
 *  the notebook home. */
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Typography from '@mui/material/Typography'
import type { NoteType } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { NOTE_TYPE_META } from '../lib/templates'
import { notesMessages } from '../messages'
import { Glyph } from '@/ui/Glyph'

export function TypeCards({ types, onPick, busy, compact }: { types: readonly NoteType[]; onPick: (type: NoteType) => void; busy?: boolean; compact?: boolean }) {
  const t = useT(notesMessages)
  return (
    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: compact ? { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)', lg: `repeat(${Math.min(types.length, 6)}, 1fr)` } : { xs: '1fr', sm: 'repeat(2, 1fr)' } }}>
      {types.map((type) => {
        const meta = NOTE_TYPE_META[type]
        return (
          <ButtonBase
            key={type}
            disabled={busy}
            onClick={() => onPick(type)}
            data-testid={`note-type-${type}`}
            sx={{
              display: 'flex',
              flexDirection: compact ? 'column' : 'row',
              alignItems: compact ? 'flex-start' : 'center',
              justifyContent: 'flex-start',
              gap: compact ? 0.5 : 1.5,
              p: compact ? 1.25 : 1.5,
              textAlign: 'left',
              borderRadius: '14px',
              border: '1px solid var(--pt-border)',
              bgcolor: 'background.paper',
              transition: 'background .15s, border-color .15s',
              '&:hover': { bgcolor: pastel[meta.tone].bg, borderColor: 'transparent' },
            }}
          >
            <Box aria-hidden sx={{ width: compact ? 32 : 40, height: compact ? 32 : 40, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: '12px', bgcolor: pastel[meta.tone].bg, color: pastel[meta.tone].fg, fontSize: compact ? 17 : 20 }}>
              <Glyph icon={meta.icon} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600, fontSize: '0.88rem', lineHeight: 1.35 }}>{compact ? t.typesShort[type] : t.types[type]}</Typography>
              {!compact && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4 }}>
                  {t.typeHints[type]}
                </Typography>
              )}
            </Box>
          </ButtonBase>
        )
      })}
    </Box>
  )
}
