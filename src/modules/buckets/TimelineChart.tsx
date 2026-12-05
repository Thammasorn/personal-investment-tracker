'use client'
import Box from '@mui/material/Box'
import { ChartsReferenceLine } from '@mui/x-charts/ChartsReferenceLine'
import { LineChart } from '@mui/x-charts/LineChart'
import { useLocale, useT } from '@/i18n/client'
import { formatMoney } from '@/lib/format'
import type { TimelinePoint } from '@/server/buckets/types'
import { CHART_COLORS } from '@/theme/tokens'
import { monthLabel } from './helpers'
import { bucketMessages } from './messages'

/** SINK-02: planned balance vs the real one per month, with the forecast to the due date. */
export function TimelineChart({ points, target }: { points: TimelinePoint[]; target: number }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const money = (v: number | null) => (v === null ? '' : formatMoney(v, { dp: 0 }))
  const top = Math.max(target, ...points.map((p) => Math.max(p.expected, p.actual ?? 0, p.projected ?? 0)))
  return (
    <Box data-private sx={{ width: '100%', '& .MuiLineElement-series-projected': { strokeDasharray: '6 5' }, '& .MuiLineElement-series-expected': { strokeDasharray: '2 4' } }}>
      <LineChart
        height={260}
        margin={{ left: 0, right: 16, top: 16, bottom: 0 }}
        xAxis={[{ scaleType: 'point', data: points.map((p) => p.month), valueFormatter: (m: string) => monthLabel(m, locale), tickLabelStyle: { fontSize: 11 } }]}
        yAxis={[{ min: 0, max: top * 1.08, width: 48, valueFormatter: (v: number) => formatMoney(v, { compact: true, symbol: false }), tickLabelStyle: { fontSize: 11 } }]}
        series={[
          { id: 'actual', label: t.seriesActual, data: points.map((p) => p.actual), color: CHART_COLORS[1], area: true, showMark: true, curve: 'linear', valueFormatter: money },
          { id: 'projected', label: t.seriesProjected, data: points.map((p) => p.projected), color: CHART_COLORS[1], showMark: false, curve: 'linear', valueFormatter: money },
          { id: 'expected', label: t.seriesExpected, data: points.map((p) => p.expected), color: CHART_COLORS[0], showMark: false, curve: 'stepAfter', valueFormatter: money },
        ]}
        grid={{ horizontal: true }}
        slotProps={{ legend: { direction: 'horizontal', position: { vertical: 'top', horizontal: 'start' } } }}
        sx={{ '& .MuiAreaElement-root': { fillOpacity: 0.18 } }}
      >
        <ChartsReferenceLine y={target} lineStyle={{ stroke: CHART_COLORS[2], strokeDasharray: '4 4' }} label={`${t.seriesTarget} ${formatMoney(target, { compact: true })}`} labelAlign="end" labelStyle={{ fontSize: 11, fill: CHART_COLORS[2] }} />
      </LineChart>
    </Box>
  )
}
