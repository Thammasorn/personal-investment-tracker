'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { Money } from '@/ui'
import { bucketMessages } from './messages'

export const SPLIT_TONE = { cash: pastel.grey, safe: pastel.mint, volatile: pastel.coral } as const

/** Stacked bar: idle cash · safe · volatile (SINK-03). Percentages only — not private. */
export function SplitBar({ cash, safe, volatile, height = 10 }: { cash: number; safe: number; volatile: number; height?: number }) {
  const total = cash + safe + volatile
  const parts = [
    { key: 'safe', value: safe, color: SPLIT_TONE.safe.main },
    { key: 'volatile', value: volatile, color: SPLIT_TONE.volatile.main },
    { key: 'cash', value: cash, color: SPLIT_TONE.cash.main },
  ].filter((p) => p.value > 0)
  return (
    <Box sx={{ display: 'flex', height, borderRadius: 999, overflow: 'hidden', bgcolor: pastel.grey.bg, gap: '2px' }} role="img">
      {total > 0 && parts.map((p) => <Box key={p.key} sx={{ width: `${(p.value / total) * 100}%`, minWidth: 4, bgcolor: p.color }} />)}
    </Box>
  )
}

export function SplitLegend({ cash, safe, volatile, dense }: { cash: number; safe: number; volatile: number; dense?: boolean }) {
  const t = useT(bucketMessages)
  const rows = [
    { key: 'safe', label: t.groupSafe, value: safe, color: SPLIT_TONE.safe.main },
    { key: 'volatile', label: t.groupVolatile, value: volatile, color: SPLIT_TONE.volatile.main },
    { key: 'cash', label: t.groupCash, value: cash, color: SPLIT_TONE.cash.main },
  ]
  return (
    <Stack direction={dense ? 'row' : 'column'} spacing={dense ? 2 : 0.75} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
      {rows
        .filter((r) => !dense || r.value > 0)
        .map((r) => (
          <Stack key={r.key} direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: r.color, flexShrink: 0 }} />
              <Typography variant={dense ? 'caption' : 'body2'} color="text.secondary">
                {r.label}
              </Typography>
            </Stack>
            <Typography variant={dense ? 'caption' : 'body2'} component="span" sx={{ fontWeight: 600 }}>
              <Money value={r.value} dp={0} />
            </Typography>
          </Stack>
        ))}
    </Stack>
  )
}
