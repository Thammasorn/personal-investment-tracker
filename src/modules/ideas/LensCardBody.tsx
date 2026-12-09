'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useT } from '@/i18n/client'
import type { LensRow } from '@/server/ideas/lenses'
import { PastelChip } from '@/ui/Chips'
import { LensResultBlock } from './LensBoard'
import { LENS_TONE } from './LensChecklist'
import { ideasMessages } from './messages'

/** Client half of the instrument-page slot: one block per lens, checklist on demand. */
export function LensCardBody({ row }: { row: LensRow }) {
  const t = useT(ideasMessages)
  return (
    <Stack spacing={1.75} data-testid="lens-card">
      {row.lenses.map((result) => (
        <Box key={result.lens} data-testid={`lens-card-${result.lens}`}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', mb: 0.5, flexWrap: 'wrap' }}>
            <PastelChip tone={LENS_TONE[result.lens]}>{t.lens.name[result.lens]}</PastelChip>
            <Typography variant="caption" color="text.secondary">
              {t.lens.tagline[result.lens]}
            </Typography>
          </Stack>
          <LensResultBlock row={row} result={result} t={t} />
        </Box>
      ))}
    </Stack>
  )
}
