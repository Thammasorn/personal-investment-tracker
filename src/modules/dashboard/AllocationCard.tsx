'use client'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { PieChart } from '@mui/x-charts/PieChart'
import { useState } from 'react'
import { useT } from '@/i18n/client'
import { formatMoney, formatPct } from '@/lib/format'
import type { AllocationMode, AllocationSlice } from '@/server/dashboard/allocation'
import { CHART_COLORS, pastel } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { Money } from '@/ui/Money'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { dashboardMessages, type DashboardMessages } from './messages'

const MODES: AllocationMode[] = ['assetClass', 'market', 'currency']

/**
 * Colour follows the category, not its rank, so switching the toggle or a change in the
 * numbers never repaints a slice (fixed slot per key; "other" is always grey).
 */
const COLOR_SLOT: Record<AllocationMode, Record<string, number>> = {
  assetClass: { EQUITY: 0, ETF: 5, FUND_EQUITY: 1, FUND_MIXED: 6, FUND_FIXED_INCOME: 2, FUND_SHORT_BOND: 3, MONEY_MARKET: 7, DEPOSIT: 4, CASH: 8, OTHER: 9 },
  market: { US: 0, TH: 1, TH_FUND: 2, CASH: 3, OTHER: 9 },
  currency: { THB: 1, USD: 0, OTHER: 9 },
}

function labelOf(t: DashboardMessages, mode: AllocationMode, key: string): string {
  const dict = (mode === 'assetClass' ? t.allocation.assetClass : mode === 'market' ? t.allocation.country : t.allocation.currency) as Record<string, string>
  return dict[key] ?? key
}

/** DASH-06: where all the money is — by asset type, country (listing market) or currency. */
export function AllocationCard({ allocation, totalThb }: { allocation: Record<AllocationMode, AllocationSlice[]>; totalThb: number }) {
  const t = useT(dashboardMessages)
  const { hidden } = usePrivacy()
  const [mode, setMode] = useState<AllocationMode>('assetClass')
  const slices = allocation[mode]
  const colorOf = (key: string) => CHART_COLORS[COLOR_SLOT[mode][key] ?? 9]!

  return (
    <SectionCard
      title={t.allocation.title}
      sx={{ height: '100%' }}
      action={
        <Stack direction="row" spacing={0.25} role="group" aria-label={t.allocation.title} sx={{ p: 0.25, borderRadius: 999, bgcolor: 'var(--pt-grey-bg)' }}>
          {MODES.map((m) => (
            <ButtonBase
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              data-testid={`allocation-${m}`}
              sx={{
                px: 1.25,
                py: 0.4,
                borderRadius: 999,
                fontSize: '0.75rem',
                fontWeight: 600,
                color: mode === m ? pastel.lavender.fg : 'text.secondary',
                bgcolor: mode === m ? 'background.paper' : 'transparent',
                boxShadow: mode === m ? 'var(--pt-shadow)' : 'none',
              }}
            >
              {t.allocation.mode[m]}
            </ButtonBase>
          ))}
        </Stack>
      }
    >
      {slices.length === 0 ? (
        <EmptyState compact icon="🍩" title={t.allocation.empty} />
      ) : (
        <Stack direction={{ xs: 'column', md: 'row', lg: 'column' }} spacing={2} sx={{ alignItems: 'center' }}>
          <Box sx={{ position: 'relative', width: 148, height: 148, flexShrink: 0 }}>
            <PieChart
              width={148}
              height={148}
              hideLegend
              skipAnimation
              margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
              series={[
                {
                  data: slices.map((s) => ({ id: s.key, value: s.pct, label: labelOf(t, mode, s.key), color: colorOf(s.key) })),
                  innerRadius: 48,
                  outerRadius: 72,
                  paddingAngle: 2,
                  cornerRadius: 4,
                  valueFormatter: (item) => formatPct(item.value, { dp: 1 }),
                  highlightScope: { fade: 'global', highlight: 'item' },
                },
              ]}
              sx={{ '& .MuiPieArc-root': { stroke: 'var(--pt-surface)', strokeWidth: 2 } }}
            />
            <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }}>
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2 }}>
                  {t.allocation.total}
                </Typography>
                <Typography className="tnum" sx={{ fontWeight: 700, fontSize: '0.95rem' }}>
                  {hidden ? '••••' : formatMoney(totalThb, { compact: true })}
                </Typography>
              </Box>
            </Box>
          </Box>
          <Stack spacing={0.75} sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            {slices.map((s) => (
              <Stack key={s.key} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: colorOf(s.key), flexShrink: 0 }} />
                <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
                  {labelOf(t, mode, s.key)}
                </Typography>
                <Money value={s.valueThb} compact sx={{ fontSize: '0.75rem', color: 'text.secondary' }} />
                <Typography variant="body2" className="tnum" sx={{ fontWeight: 600, width: 46, textAlign: 'right' }}>
                  {formatPct(s.pct, { dp: 1 })}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Stack>
      )}
    </SectionCard>
  )
}
