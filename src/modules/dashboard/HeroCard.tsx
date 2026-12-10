'use client'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { LineChart } from '@mui/x-charts/LineChart'
import { useMemo, useState } from 'react'
import { addDays, addMonths, startOfYear, toDate, type ISODate } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney } from '@/lib/format'
import type { ChartPoint, DashboardData, MoveView } from '@/server/dashboard'
import { CHART_COLORS, SOLID } from '@/theme/tokens'
import { Money, Pct } from '@/ui/Money'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { dashboardMessages } from './messages'

const RANGES = ['1M', '3M', '6M', 'YTD', '1Y', 'ALL'] as const
type Range = (typeof RANGES)[number]

function rangeStart(range: Range, today: ISODate): ISODate | null {
  switch (range) {
    case '1M':
      return addMonths(today, -1)
    case '3M':
      return addMonths(today, -3)
    case '6M':
      return addMonths(today, -6)
    case 'YTD':
      return addDays(startOfYear(today), -1)
    case '1Y':
      return addMonths(today, -12)
    default:
      return null
  }
}

/**
 * One of the three period tiles under the headline number. Phones (xs): one slim row per period — label left,
 * amount + % right — so a seven-digit amount never squeezes into a third of 390 px. From `sm`: three tiles side by side.
 */
function PeriodTile({ label, pnlThb, pct, flatLabel }: { label: string; pnlThb: number; pct: number; flatLabel?: string }) {
  const flat = Math.abs(pnlThb) < 0.005
  return (
    <Box
      sx={{
        minWidth: 0,
        flex: 1,
        px: { xs: 1.75, sm: 1.75 },
        py: { xs: 1, sm: 1.25 },
        borderRadius: '18px',
        bgcolor: 'var(--pt-surface-2)',
        display: { xs: 'flex', sm: 'block' },
        alignItems: 'baseline',
        gap: 1,
      }}
    >
      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', flex: { xs: 1, sm: 'none' }, minWidth: 0 }}>
        {label}
      </Typography>
      {flat && flatLabel ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: { sm: 0.25 } }}>
          {flatLabel}
        </Typography>
      ) : (
        <>
          <Money value={pnlThb} sign colored dp={0} component="div" sx={{ fontWeight: 700, fontSize: { xs: '1rem', sm: '0.95rem', lg: '1.05rem' }, lineHeight: 1.35, whiteSpace: 'nowrap' }} />
          <Pct value={pct} sx={{ fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', display: { xs: 'inline-block', sm: 'inline' }, minWidth: { xs: '4.25em', sm: 0 }, textAlign: { xs: 'right', sm: 'left' } }} />
        </>
      )}
    </Box>
  )
}

export function HeroCard({ total, chart, today }: { total: DashboardData['total']; chart: ChartPoint[]; today: ISODate }) {
  const t = useT(dashboardMessages)
  const locale = useLocale()
  const { hidden } = usePrivacy()
  const [range, setRange] = useState<Range>('3M')

  const points = useMemo(() => {
    const from = rangeStart(range, today)
    const list = from ? chart.filter((p) => p.d >= from) : chart
    return list.length >= 2 ? list : chart.slice(-2)
  }, [chart, range, today])

  const yDomain = useMemo(() => {
    if (points.length === 0) return { min: 0, max: 1 }
    let lo = Infinity
    let hi = -Infinity
    for (const p of points) {
      lo = Math.min(lo, p.v, p.c)
      hi = Math.max(hi, p.v, p.c)
    }
    const pad = Math.max((hi - lo) * 0.12, hi * 0.005, 1)
    return { min: Math.max(0, lo - pad), max: hi + pad }
  }, [points])

  const move: MoveView = total.move
  const moveLabel = move.isToday || !move.date ? t.hero.today : t.hero.lastMove(formatDate(move.date, locale, 'dayMonth'))
  const mask = (v: number | null, compact = false) => (hidden ? '••••' : formatMoney(v, { compact, dp: compact ? 1 : 0 }))

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 3.5 }, height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }} data-testid="hero-card">
      <Typography variant="body2" color="text.secondary">
        {t.hero.title}
      </Typography>
      <Money
        value={total.valueThb}
        component="div"
        sx={{ fontSize: { xs: '2.25rem', sm: '3rem' }, fontWeight: 600, lineHeight: 1.2, letterSpacing: '-0.015em', mt: 0.5 }}
      />

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 0.75, sm: 1.5 }} sx={{ mt: 2 }} data-testid="hero-periods">
        <PeriodTile label={moveLabel} pnlThb={move.pnlThb} pct={move.pct} flatLabel={t.hero.flat} />
        <PeriodTile label={t.hero.mtd} pnlThb={total.mtd.pnlThb} pct={total.mtd.pct} />
        <PeriodTile label={t.hero.ytd} pnlThb={total.ytd.pnlThb} pct={total.ytd.pct} />
      </Stack>

      <Stack direction="row" sx={{ mt: 2.5, mb: 0.5, alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <LegendItem color={CHART_COLORS[0]!} label={t.hero.value} />
          <LegendItem color="var(--pt-grey)" label={t.hero.cost} dashed />
        </Stack>
        <Stack direction="row" spacing={0.25} role="group" aria-label={t.hero.chartTitle}>
          {RANGES.map((r) => (
            <ButtonBase
              key={r}
              onClick={() => setRange(r)}
              aria-pressed={range === r}
              sx={{
                px: 1.25,
                py: 0.5,
                minWidth: 38,
                borderRadius: 999,
                fontSize: '0.75rem',
                fontWeight: 600,
                color: range === r ? SOLID.fg : 'text.secondary',
                bgcolor: range === r ? SOLID.bg : 'transparent',
              }}
            >
              {t.hero.ranges[r]}
            </ButtonBase>
          ))}
        </Stack>
      </Stack>

      {points.length < 2 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 5, textAlign: 'center' }}>
          {t.hero.noHistory}
        </Typography>
      ) : (
        <Box data-private sx={{ mx: -1, flex: { md: '1 1 auto' }, height: { xs: 170, md: 'auto' }, minHeight: { md: 270 } }}>
          <LineChart
            skipAnimation
            hideLegend
            margin={{ top: 10, right: 12, bottom: 0, left: 0 }}
            grid={{ horizontal: true }}
            xAxis={[
              {
                data: points.map((p) => toDate(p.d)),
                scaleType: 'time',
                tickNumber: 4,
                disableLine: true,
                disableTicks: true,
                height: 26,
                valueFormatter: (v: Date, ctx) =>
                  formatDate(v.toISOString().slice(0, 10), locale, ctx.location === 'tick' ? (range === 'ALL' || range === '1Y' ? 'monthYear' : 'dayMonth') : 'medium'),
                tickLabelStyle: { fontSize: 11 },
              },
            ]}
            yAxis={[
              {
                min: yDomain.min,
                max: yDomain.max,
                tickNumber: 3,
                disableLine: true,
                disableTicks: true,
                width: 52,
                valueFormatter: (v: number) => mask(v, true),
                tickLabelStyle: { fontSize: 11 },
              },
            ]}
            series={[
              {
                id: 'value',
                label: t.hero.value,
                data: points.map((p) => p.v),
                color: CHART_COLORS[0],
                area: true,
                baseline: 'min',
                showMark: false,
                curve: 'monotoneX',
                valueFormatter: (v) => mask(v),
              },
              {
                id: 'cost',
                label: t.hero.cost,
                data: points.map((p) => p.c),
                color: 'var(--pt-grey)',
                showMark: false,
                curve: 'stepAfter',
                valueFormatter: (v) => mask(v),
              },
            ]}
            sx={{
              '& .MuiLineChart-area[data-series="value"]': { fill: 'url(#pt-hero-gradient)' },
              '& .MuiLineChart-line[data-series="cost"]': { strokeDasharray: '4 4', strokeWidth: 1.5 },
              '& .MuiLineChart-line[data-series="value"]': { strokeWidth: 2.5 },
              '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' },
              '& .MuiChartsAxis-tickLabel': { fill: 'var(--pt-text-2) !important' },
            }}
          >
            <defs>
              <linearGradient id="pt-hero-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART_COLORS[0]} stopOpacity={0.32} />
                <stop offset="100%" stopColor={CHART_COLORS[0]} stopOpacity={0.02} />
              </linearGradient>
            </defs>
          </LineChart>
        </Box>
      )}
    </Paper>
  )
}

function LegendItem({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      <Box sx={{ width: 16, height: 0, borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }} />
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
    </Stack>
  )
}
