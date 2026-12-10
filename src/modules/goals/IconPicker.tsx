'use client'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { SOLID } from '@/theme/tokens'
import { Glyph } from '@/ui/Glyph'

/**
 * One icon picker for goals and savings buckets: round tiles with outlined glyphs (emoji keys are
 * data only — `<Glyph>` draws them). The selected tile uses the action colour.
 */
export function IconPicker({ label, icons, value, onChange }: { label: string; icons: readonly string[]; value: string; onChange: (icon: string) => void }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Stack useFlexGap direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75, mt: 0.5 }}>
        {icons.map((i) => {
          const active = value === i
          return (
            <ButtonBase
              key={i}
              onClick={() => onChange(i)}
              aria-pressed={active}
              aria-label={i}
              sx={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                fontSize: 20,
                bgcolor: active ? SOLID.bg : 'var(--pt-grey-bg)',
                color: active ? SOLID.fg : 'text.primary',
                transition: 'background-color .15s',
              }}
            >
              <Glyph icon={i} />
            </ButtonBase>
          )
        })}
      </Stack>
    </Box>
  )
}
