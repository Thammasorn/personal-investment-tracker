'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useT } from '@/i18n/client'
import { formatMoney } from '@/lib/format'
import type { PeriodResult } from '@/server/review/data'
import { DeltaChip, Money, SectionCard } from '@/ui'
import { reviewMessages } from './messages'

/** Period result (P&L net of flows + TWR %), total and per portfolio. */
export function ResultCard({ title, result }: { title: string; result: PeriodResult | null }) {
  const t = useT(reviewMessages)
  if (!result || !result.to) {
    return (
      <SectionCard title={title}>
        <Typography color="text.secondary">{t.noResult}</Typography>
      </SectionCard>
    )
  }
  const rows = result.portfolios.filter((p) => p.valueThb > 0 || p.pnlThb !== 0)
  return (
    <SectionCard title={title} subtitle={t.weekResultHelp}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'baseline', flexWrap: 'wrap', mb: 0.5 }}>
        <Money value={result.pnlThb} sign colored sx={{ fontSize: 30, fontWeight: 700 }} />
        <DeltaChip value={result.pct} />
      </Stack>
      <Typography variant="body2" color="text.secondary" data-private sx={{ mb: 2 }}>
        {t.totalValue} {formatMoney(result.valueThb, { dp: 0 })}
      </Typography>
      <Stack spacing={0.5}>
        {rows.map((p) => (
          <Stack key={p.id} direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', py: 0.75, borderTop: '1px solid', borderColor: 'divider', gap: 1 }}>
            <Typography variant="body2" noWrap sx={{ minWidth: 0 }}>
              {p.name}
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexShrink: 0 }}>
              <Money value={p.pnlThb} sign colored dp={0} />
              <DeltaChip value={p.pct} />
            </Box>
          </Stack>
        ))}
      </Stack>
    </SectionCard>
  )
}
