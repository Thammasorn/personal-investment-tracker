'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { LineChart } from '@mui/x-charts/LineChart'
import { useMemo, useState } from 'react'
import type { ISODate } from '@/domain/dates'
import type { Currency } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney } from '@/lib/format'
import { CHART_COLORS } from '@/theme/tokens'
import { DeltaChip, Money, SectionCard } from '@/ui'
import { portfolioMessages } from './messages'
import { rangeStart, thin, type RangeKey } from './meta'
import { RangeToggle } from './RangeToggle'

export type ValueChartPoint = { date: ISODate; value: number; cost: number }

/** What the value is made of: `values[part][point]`, one column per point of the series. */
export type ValueChartBreakdown = { parts: { id: string; name: string }[]; values: number[][] }

type View = 'total' | 'split'

/**
 * Value vs. money invested over time (from the daily snapshots), with a range toggle. With a
 * `breakdown` (the overview of all portfolios) the same history can be seen stacked by part.
 */
export function ValueChart({
  series,
  today,
  currency = 'THB',
  title,
  breakdown,
}: {
  series: ValueChartPoint[]
  today: ISODate
  currency?: Currency
  title?: string
  breakdown?: ValueChartBreakdown
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const [range, setRange] = useState<RangeKey>('1Y')
  const [view, setView] = useState<View>('total')
  // a single part is the total — nothing to split
  const canSplit = !!breakdown && breakdown.parts.length > 1
  const split = canSplit && view === 'split'

  // positions in `series` that are drawn, so the breakdown stays aligned with the points
  const shown = useMemo(() => {
    const from = rangeStart(range, today)
    return thin(series.map((_p, i) => i).filter((i) => !from || series[i]!.date >= from))
  }, [series, range, today])
  const points = shown.map((i) => series[i]!)

  const first = points[0]
  const last = points[points.length - 1]
  // change of the gain (value − invested) over the window, so deposits do not look like profit
  const gain = first && last ? last.value - last.cost - (first.value - first.cost) : 0
  const base = first ? Math.max(first.value, 1) : 1

  return (
    <SectionCard title={title ?? t.valueOverTime} sx={{ height: '100%' }}>
      {points.length < 2 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
          {t.noHistory}
          {(series).length >= 2 && (
            <Box component="span" sx={{ display: 'flex', justifyContent: 'center', mt: 1.5 }}>
              <RangeToggle value={range} onChange={setRange} />
            </Box>
          )}
        </Typography>
      ) : (
        <>
          <Stack direction="row" sx={{ alignItems: 'center', mb: 0.5, flexWrap: 'wrap', gap: 1 }}>
            <Money value={gain} currency={currency} sign colored sx={{ fontWeight: 600 }} />
            <DeltaChip value={(gain / base) * 100} />
            <Typography variant="caption" color="text.secondary">
              {formatDate(first!.date, locale, 'short')} – {formatDate(last!.date, locale, 'short')}
            </Typography>
            <Stack direction="row" sx={{ ml: 'auto', flexWrap: 'wrap', gap: 1, justifyContent: 'flex-end' }}>
              {canSplit && (
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={view}
                  onChange={(_e, v: View | null) => v && setView(v)}
                  sx={{ '& .MuiToggleButton-root': { px: 1.1, py: 0.25, fontSize: '0.75rem', lineHeight: 1.6 } }}
                >
                  <ToggleButton value="total" data-testid="trend-total">
                    {t.trendTotal}
                  </ToggleButton>
                  <ToggleButton value="split" data-testid="trend-split">
                    {t.trendSplit}
                  </ToggleButton>
                </ToggleButtonGroup>
              )}
              <RangeToggle value={range} onChange={setRange} />
            </Stack>
          </Stack>
          <Box data-private sx={{ mx: -1 }}>
            <LineChart
              height={260}
              margin={{ left: 0, right: 12, top: 12, bottom: 0 }}
              xAxis={[
                {
                  scaleType: 'point',
                  data: points.map((p) => p.date),
                  valueFormatter: (d: string) => formatDate(d, locale, 'short'),
                  tickInterval: (_v: unknown, i: number) => i % Math.max(1, Math.ceil(points.length / 5)) === 0,
                  disableLine: true,
                  disableTicks: true,
                },
              ]}
              yAxis={[
                {
                  valueFormatter: (v: number) => formatMoney(v, { compact: true, symbol: false }),
                  disableLine: true,
                  disableTicks: true,
                  width: 48,
                },
              ]}
              series={
                split
                  ? breakdown.parts.map((part, i) => ({
                      id: part.id,
                      label: part.name,
                      data: shown.map((at) => breakdown.values[i]?.[at] ?? 0),
                      color: CHART_COLORS[i % CHART_COLORS.length],
                      stack: 'total',
                      area: true,
                      showMark: false,
                      curve: 'linear' as const,
                      valueFormatter: (v: number | null) => formatMoney(v, { currency }),
                    }))
                  : [
                      {
                        id: 'value',
                        label: t.valueLine,
                        data: points.map((p) => p.value),
                        color: CHART_COLORS[0],
                        area: true,
                        showMark: false,
                        curve: 'linear' as const,
                        valueFormatter: (v: number | null) => formatMoney(v, { currency }),
                      },
                      {
                        id: 'cost',
                        label: t.costLine,
                        data: points.map((p) => p.cost),
                        color: CHART_COLORS[9],
                        showMark: false,
                        curve: 'stepAfter' as const,
                        valueFormatter: (v: number | null) => formatMoney(v, { currency }),
                      },
                    ]
              }
              grid={{ horizontal: true }}
              slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
              sx={{
                // stacked parts need a stronger fill to be told apart than the single value area
                '& .MuiLineChart-area': { fillOpacity: split ? 0.3 : 0.14 },
                '& .MuiLineChart-line[data-series="cost"]': { strokeDasharray: '4 4' },
                '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' },
              }}
            />
          </Box>
        </>
      )}
    </SectionCard>
  )
}
