'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { PieChart } from '@mui/x-charts/PieChart'
import type { Currency } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { formatMoney, formatPct } from '@/lib/format'
import { CHART_COLORS } from '@/theme/tokens'
import { SectionCard, useHydrated, usePrivacy } from '@/ui'
import { portfolioMessages } from './messages'

/** `valueThb` is in the donut's `currency` (THB unless given). */
export type AllocationSlice = { id: string; label: string; valueThb: number }

const MAX_SLICES = 7

/** Donut of what the portfolio is made of (largest holdings + cash; the tail is grouped as "other"). */
export function AllocationDonut({ slices, currency = 'THB' }: { slices: AllocationSlice[]; currency?: Currency }) {
  const t = useT(portfolioMessages)
  const { hidden } = usePrivacy()
  // the arcs are drawn in the browser only: their geometry does not hydrate bit-for-bit
  const hydrated = useHydrated()
  const sorted = [...slices].filter((s) => s.valueThb > 0).sort((a, b) => b.valueThb - a.valueThb)
  const head = sorted.slice(0, MAX_SLICES)
  const tail = sorted.slice(MAX_SLICES)
  const data = tail.length
    ? [...head, { id: 'other', label: `${t.other} (${tail.length})`, valueThb: tail.reduce((a, s) => a + s.valueThb, 0) }]
    : head
  const total = data.reduce((a, s) => a + s.valueThb, 0)

  return (
    <SectionCard title={t.allocation} sx={{ height: '100%' }}>
      {data.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
          {t.noHoldingsYet}
        </Typography>
      ) : (
        <Stack direction={{ xs: 'row', md: 'column', lg: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 150, height: 150, flexShrink: 0 }}>
            {hydrated && (
              <PieChart
                width={150}
                height={150}
                margin={{ left: 0, right: 0, top: 0, bottom: 0 }}
                hideLegend
                series={[
                  {
                    data: data.map((s, i) => ({ id: s.id, value: s.valueThb, label: s.label, color: CHART_COLORS[i % CHART_COLORS.length] })),
                    innerRadius: 46,
                    outerRadius: 72,
                    paddingAngle: 1.5,
                    cornerRadius: 4,
                    valueFormatter: (v) => (hidden ? formatPct((v.value / total) * 100, { dp: 1 }) : formatMoney(v.value, { currency, dp: 0 })),
                  },
                ]}
              />
            )}
          </Box>
          <Stack spacing={0.6} sx={{ minWidth: 0, flex: 1, width: '100%' }}>
            {data.map((s, i) => (
              <Stack key={s.id} direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: CHART_COLORS[i % CHART_COLORS.length], flexShrink: 0 }} />
                <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
                  {s.label}
                </Typography>
                <Typography variant="body2" className="tnum" color="text.secondary">
                  {formatPct((s.valueThb / total) * 100, { dp: 1 })}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Stack>
      )}
    </SectionCard>
  )
}
