'use client'
/**
 * Small read-only marks of the database cells (NOTE-17): option chips (the name on its pastel colour — never colour
 * alone), the checkbox mark with a text name, 📄 for a row with a body, and the instrument chip that links to the
 * instrument page.
 */
import CheckBoxOutlineBlankOutlined from '@mui/icons-material/CheckBoxOutlineBlankOutlined'
import CheckBoxOutlined from '@mui/icons-material/CheckBoxOutlined'
import Box from '@mui/material/Box'
import Link from 'next/link'
import type { JSX } from 'react'
import { OPTION_COLORS, type SelectOption } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { pastel } from '@/theme/tokens'
import { dbMessages } from '../messages'
import { Glyph } from '@/ui/Glyph'

const chipSx = {
  display: 'inline-flex',
  flex: 'none',
  alignItems: 'center',
  maxWidth: '100%',
  px: 1,
  borderRadius: 999,
  fontSize: '0.8rem',
  fontWeight: 500,
  lineHeight: 1.6,
  whiteSpace: 'nowrap',
} as const

const toneOf = (color: string) => pastel[(OPTION_COLORS as readonly string[]).includes(color) ? (color as SelectOption['color']) : 'grey']

export function OptionChip({ option }: { option: Pick<SelectOption, 'name'> & { color: string } }): JSX.Element {
  const tone = toneOf(option.color)
  return (
    <Box component="span" data-testid="db-option-chip" sx={{ ...chipSx, bgcolor: tone.bg, color: tone.fg }}>
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {option.name}
      </Box>
    </Box>
  )
}

export function CheckMark({ checked }: { checked: boolean }): JSX.Element {
  const t = useT(dbMessages).cells
  const label = checked ? t.checked : t.unchecked
  return (
    <Box
      component="span"
      role="img"
      aria-label={label}
      title={label}
      data-checked={checked}
      sx={{ display: 'inline-flex', alignItems: 'center', fontSize: '1.15rem', color: checked ? 'primary.main' : 'text.secondary' }}
    >
      {checked ? <CheckBoxOutlined fontSize="inherit" /> : <CheckBoxOutlineBlankOutlined fontSize="inherit" />}
    </Box>
  )
}

/** 📄 — the row has a body. */
export function BodyMark(): JSX.Element {
  const label = useT(dbMessages).rows.hasBody
  return (
    <Box component="span" role="img" aria-label={label} title={label} sx={{ flex: 'none', fontSize: '0.8rem', opacity: 0.75 }}>
      <Glyph icon="📄" />
    </Box>
  )
}

/** An INSTRUMENT value: its symbol (the id while unknown) linking to the instrument page; the row does not open. */
export function InstrumentChip({ id, symbol, name }: { id: string; symbol: string; name?: string }): JSX.Element {
  const t = useT(dbMessages).cells
  return (
    <Box
      component={Link}
      href={routes.instrument(id)}
      prefetch={false}
      title={name ? `${symbol} — ${name}` : t.openInstrument(symbol)}
      aria-label={t.openInstrument(symbol)}
      data-testid="db-instrument-chip"
      onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}
      onPointerDown={(e: { stopPropagation: () => void }) => e.stopPropagation()}
      sx={{
        ...chipSx,
        fontWeight: 600,
        bgcolor: pastel.sky.bg,
        color: pastel.sky.fg,
        textDecoration: 'none',
        '&:hover': { textDecoration: 'underline' },
        '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: 1 },
      }}
    >
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {symbol}
      </Box>
    </Box>
  )
}
