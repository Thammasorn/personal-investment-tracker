'use client'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { SparkLineChart } from '@mui/x-charts/SparkLineChart'
import type { MacroIndicator } from '@/domain/macro'
import { useLocale, useT } from '@/i18n/client'
import { formatNumber } from '@/lib/format'
import { CHART_COLORS } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { DataAsOf } from '@/ui/Notices'
import { ideasMessages } from './messages'

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${formatNumber(Math.abs(v), 2)}`

/** MKT-08 (proposed): the US economic backdrop from FRED — facts next to the market regime, never a signal. */
export function MacroCard({ indicators, asOf }: { indicators: MacroIndicator[]; asOf: string | null }) {
  const t = useT(ideasMessages)
  const locale = useLocale()
  const known = indicators.filter((i) => i.value !== null)
  return (
    <SectionCard title={t.macro.title} subtitle={t.macro.subtitle}>
      {known.length === 0 ? (
        <EmptyState compact icon="📊" title={t.macro.title} description={t.macro.empty} />
      ) : (
        <Grid container spacing={1.5} data-testid="macro-card">
          {known.map((i) => (
            <Grid key={i.key} size={{ xs: 12, sm: 6, lg: 4 }}>
              <Box sx={{ p: 2, height: '100%', borderRadius: 4, bgcolor: 'action.hover' }} data-testid={`macro-${i.key}`}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {t.macro.name[i.key]}
                    </Typography>
                    <Typography sx={{ fontWeight: 700, fontSize: '1.5rem', lineHeight: 1.2, mt: 0.5 }} className="tnum">
                      {formatNumber(i.value, 2)}
                      <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 0.5 }}>
                        %
                      </Typography>
                    </Typography>
                  </Box>
                  {i.recent.length > 2 && (
                    <Box sx={{ width: 96, height: 40, flexShrink: 0 }} role="img" aria-label={t.macro.name[i.key]}>
                      <SparkLineChart
                        data={i.recent.map((p) => p.value)}
                        height={40}
                        color={CHART_COLORS[0]}
                        area
                        baseline="min"
                        curve="linear"
                        sx={{ '& [class*="MuiAreaPlot"] path': { fillOpacity: 0.15 } }}
                      />
                    </Box>
                  )}
                </Stack>
                <Typography variant="caption" color="text.secondary" component="div" className="tnum" sx={{ mt: 0.5 }}>
                  {[
                    i.change1y !== null ? t.macro.change1y(signed(i.change1y)) : null,
                    i.change1m !== null ? t.macro.change1m(signed(i.change1m)) : null,
                    i.freq === 'M' ? t.macro.monthly : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Typography>
                {(i.inverted !== undefined || i.sahm) && (
                  <Stack direction="row" spacing={0.75} sx={{ mt: 1, flexWrap: 'wrap', rowGap: 0.5 }}>
                    {i.inverted !== undefined && (
                      <PastelChip tone={i.inverted ? 'coral' : 'grey'}>{i.inverted ? t.macro.inverted : t.macro.notInverted}</PastelChip>
                    )}
                    {i.sahm && (
                      <Box component="span" title={t.macro.sahmHelp}>
                        <PastelChip tone={i.sahm.triggered ? 'coral' : 'grey'}>{t.macro.sahm(signed(i.sahm.value))}</PastelChip>
                      </Box>
                    )}
                  </Stack>
                )}
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1, mb: 0, lineHeight: 1.5 }}>
                  {t.macro.meaning[i.key]}
                </Typography>
              </Box>
            </Grid>
          ))}
        </Grid>
      )}
      {known.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <DataAsOf date={asOf} locale={locale} />
        </Box>
      )}
    </SectionCard>
  )
}
