'use client'
import Box from '@mui/material/Box'
import type { SxProps, Theme } from '@mui/material/styles'
import type { Currency } from '@/domain/enums'
import { formatMoney, formatPct, signOf } from '@/lib/format'
import { GAIN, LOSS } from '@/theme/tokens'
import { usePrivacy } from './PrivacyProvider'

const toneColor = (n: number | null | undefined) => {
  const s = signOf(n)
  return s === 'gain' ? GAIN : s === 'loss' ? LOSS : 'text.secondary'
}

export type MoneyProps = {
  value: number | string | null | undefined
  currency?: Currency
  dp?: number
  compact?: boolean
  /** show + on positive values */
  sign?: boolean
  /** colour by sign (green gain / red loss) */
  colored?: boolean
  /** set false for numbers that are not sensitive (prices, rates) */
  private?: boolean
  symbol?: boolean
  sx?: SxProps<Theme>
  component?: 'span' | 'div'
}

/** Formatted amount with tabular digits; masked as •••• in privacy mode (DASH-08). */
export function Money({
  value,
  currency = 'THB',
  dp,
  compact,
  sign,
  colored,
  private: isPrivate = true,
  symbol,
  sx,
  component = 'span',
}: MoneyProps) {
  const { hidden } = usePrivacy()
  const n = value === null || value === undefined || value === '' ? null : Number(value)
  const text = hidden && isPrivate ? '••••' : formatMoney(n, { currency, dp, compact, sign, symbol })
  return (
    <Box
      component={component}
      className="tnum"
      sx={{ color: colored ? toneColor(n) : undefined, whiteSpace: 'nowrap', ...sx }}
    >
      {text}
    </Box>
  )
}

/** Percentage coloured by sign. Not masked in privacy mode (ratios are not sensitive). */
export function Pct({
  value,
  dp = 2,
  sign = true,
  colored = true,
  sx,
}: {
  value: number | null | undefined
  dp?: number
  sign?: boolean
  colored?: boolean
  sx?: SxProps<Theme>
}) {
  return (
    <Box component="span" className="tnum" sx={{ color: colored ? toneColor(value) : undefined, whiteSpace: 'nowrap', ...sx }}>
      {formatPct(value, { dp, sign })}
    </Box>
  )
}

/** Pill showing a % change with a soft tinted background. */
export function DeltaChip({ value, dp = 2 }: { value: number | null | undefined; dp?: number }) {
  const s = signOf(value)
  const tone = s === 'gain' ? 'mint' : s === 'loss' ? 'coral' : 'grey'
  return (
    <Box
      component="span"
      className="tnum"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        px: 1,
        py: 0.25,
        borderRadius: 999,
        fontSize: '0.78rem',
        fontWeight: 600,
        bgcolor: `var(--pt-${tone}-bg)`,
        color: `var(--pt-${tone}-fg)`,
        whiteSpace: 'nowrap',
      }}
    >
      {s === 'gain' ? '▲ ' : s === 'loss' ? '▼ ' : ''}
      {formatPct(value === null || value === undefined ? null : Math.abs(value), { dp })}
    </Box>
  )
}
