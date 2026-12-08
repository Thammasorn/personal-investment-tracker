'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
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

/** Portfolio value vs. money invested over time (from the daily snapshots), with a range toggle. */
export function ValueChart({ series, today, currency = 'THB' }: { series: ValueChartPoint[]; today: ISODate; currency?: Currency }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const [range, setRange] = useState<RangeKey>('1Y')

  const points = useMemo(() => {
    const from = rangeStart(range, today)
    return thin(from ? series.filter((p) => p.date >= from) : series)
  }, [series, range, today])

  const first = points[0]
  const last = points[points.length - 1]
  // change of the gain (value − invested) over the window, so deposits do not look like profit
  const gain = first && last ? last.value - last.cost - (first.value - first.cost) : 0
  const base = first ? Math.max(first.value, 1) : 1

  return (
    <SectionCard title={t.valueOverTime} sx={{ height: '100%' }}>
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
            <Box sx={{ ml: 'auto' }}>
              <RangeToggle value={range} onChange={setRange} />
            </Box>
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
              series={[
                {
                  id: 'value',
                  label: t.valueLine,
                  data: points.map((p) => p.value),
                  color: CHART_COLORS[0],
                  area: true,
                  showMark: false,
                  curve: 'linear',
                  valueFormatter: (v) => formatMoney(v, { currency }),
                },
                {
                  id: 'cost',
                  label: t.costLine,
                  data: points.map((p) => p.cost),
                  color: CHART_COLORS[9],
                  showMark: false,
                  curve: 'stepAfter',
                  valueFormatter: (v) => formatMoney(v, { currency }),
                },
              ]}
              grid={{ horizontal: true }}
              slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
              sx={{
                '& .MuiLineChart-area': { fillOpacity: 0.14 },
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
