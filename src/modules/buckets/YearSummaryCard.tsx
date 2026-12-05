'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useT } from '@/i18n/client'
import { formatPct } from '@/lib/format'
import type { YearSummaryView } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { EmptyState, KeyValue, Money, PastelChip, SectionCard } from '@/ui'
import { bucketMessages } from './messages'

/** SINK-07: what the bucket really earned vs leaving the same cash flows in savings. */
export function YearSummaryCard({ years }: { years: YearSummaryView[] }) {
  const t = useT(bucketMessages)
  const [current, ...older] = years
  return (
    <SectionCard title={t.yearTitle} subtitle={t.yearSub} sx={{ height: '100%' }}>
      {!current ? (
        <EmptyState compact icon="🌱" title={t.yearEmpty} />
      ) : (
        <Stack spacing={1.5}>
          <Box sx={{ p: 2, borderRadius: 3, bgcolor: current.extra >= 0 ? pastel.mint.bg : pastel.butter.bg }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography variant="caption" sx={{ color: current.extra >= 0 ? pastel.mint.fg : pastel.butter.fg, fontWeight: 600 }}>
                {current.year} {current.partial ? `· ${t.yearToDate}` : ''} — {current.extra >= 0 ? t.yearExtra : t.yearLess}
              </Typography>
              <PastelChip tone="grey">{t.yearYield(formatPct(current.yieldPct))}</PastelChip>
            </Stack>
            <Money value={current.extra} dp={0} sign component="div" sx={{ fontSize: '1.6rem', fontWeight: 700, color: current.extra >= 0 ? pastel.mint.fg : pastel.butter.fg }} />
          </Box>
          <Box>
            <KeyValue label={t.yearEarned} value={<Money value={current.earned} dp={0} sign colored />} />
            <KeyValue label={t.yearBaseline(current.baselineRatePct)} value={<Money value={current.baselineEarned} dp={0} />} />
          </Box>
          {older.length > 0 && (
            <Box sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 1 }}>
              {older.map((y) => (
                <KeyValue
                  key={y.year}
                  label={`${y.year} · ${t.yearEarned}`}
                  value={
                    <>
                      <Money value={y.earned} dp={0} sign /> <Typography component="span" variant="caption" color="text.secondary">({y.extra >= 0 ? t.yearExtra : t.yearLess} <Money value={Math.abs(y.extra)} dp={0} />)</Typography>
                    </>
                  }
                />
              ))}
            </Box>
          )}
        </Stack>
      )}
    </SectionCard>
  )
}
