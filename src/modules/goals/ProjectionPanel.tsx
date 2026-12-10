'use client'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import Slider from '@mui/material/Slider'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Typography from '@mui/material/Typography'
import { ChartsReferenceLine } from '@mui/x-charts/ChartsReferenceLine'
import { LineChart } from '@mui/x-charts/LineChart'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { planSeries, type PlanMonth, type PlanProgress } from '@/domain/goal-plan'
import { toNum, type Decimal } from '@/domain/money'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import { updateGoalAssumptionsAction } from '@/server/goals/actions'
import { CHART_COLORS, pastel } from '@/theme/tokens'
import { SectionCard } from '@/ui/Cards'
import { Money } from '@/ui/Money'
import { NumberField } from '@/ui/NumberField'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { VERDICT_TONE, VerdictChip, verdictLine } from './GoalBits'
import type { PlanGoal, WhatIf } from './GoalPlanBoard'
import { goalsMessages } from './messages'

/** a tick every 3 / 6 / 12 / 24… months so the axis shows about five dates */
function ticksFor(months: number): number[] {
  const step = months <= 15 ? 3 : months <= 30 ? 6 : 12 * Math.ceil(months / 60)
  const out: number[] = []
  for (let m = 0; m <= months; m += step) out.push(m)
  return out
}

/**
 * GOAL-02/07: projection chart (current plan vs the path that gets there on time, with the
 * planned events marked) and the adjustable assumptions.
 */
export function ProjectionPanel({ goal, progress, whatIf: w }: { goal: PlanGoal; progress: PlanProgress; whatIf: WhatIf }) {
  const t = useT(goalsMessages)
  const locale = useLocale()
  const router = useRouter()
  const { hidden } = usePrivacy()
  const [busy, setBusy] = useState(false)
  const [showAssumptions, setShowAssumptions] = useState(false)
  const assumptionsOpen = showAssumptions || w.dirty

  const points = planSeries(progress, 180)
  const n = progress.monthsLeft
  const shown = (v: Decimal, row: PlanMonth) => toNum(w.real ? v.div(row.deflator) : v, 0)
  const dateOf = (m: number) => progress.months[Math.round(m)]?.date ?? goal.targetDate
  const eventMonths = [...new Set(progress.marks.map((m) => m.month))]

  const view = {
    verdict: progress.verdict,
    reachDate: progress.reachDate,
    extraMonthlyNeeded: toNum(progress.extraMonthlyNeeded, 0),
    remainingThb: toNum(progress.remaining, 0),
  }
  const tone = VERDICT_TONE[progress.verdict]
  const required = toNum(progress.requiredMonthly, 0)
  const money = (v: number | null) => (v === null ? '' : formatMoney(v, { dp: 0 }))

  const save = async () => {
    setBusy(true)
    const res = await updateGoalAssumptionsAction({
      id: goal.id,
      expectedReturnPct: w.ret,
      monthlyContribution: w.monthlyNum,
      contributionGrowthPct: w.growthNum,
      inflationPct: w.inflationNum,
    })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.saved)
    router.refresh()
  }

  return (
    <SectionCard title={t.projection.title} subtitle={t.projection.subtitle} action={<VerdictChip verdict={progress.verdict} t={t} />}>
      <Typography variant="body2" sx={{ color: pastel[tone].fg, bgcolor: pastel[tone].bg, borderRadius: 2, px: 1.5, py: 1, mb: 1.5 }} data-testid="goal-verdict-line">
        {verdictLine(t, view, locale, hidden)}
      </Typography>
      {progress.shortfallDate && (
        <Typography variant="body2" sx={{ color: pastel.coral.fg, bgcolor: pastel.coral.bg, borderRadius: 2, px: 1.5, py: 1, mb: 1.5 }} data-testid="goal-shortfall">
          {t.projection.shortfall(formatDate(progress.shortfallDate, locale, 'monthYear'), hidden ? '••••' : formatMoney(toNum(progress.maxDeficit, 0), { dp: 0 }))}
        </Typography>
      )}

      {points.length < 2 ? null : (
        <Box data-private sx={{ mx: -1 }} data-testid="goal-projection-chart">
          <LineChart
            height={280}
            margin={{ left: 0, right: 16, top: 12, bottom: 0 }}
            xAxis={[
              {
                scaleType: 'linear',
                data: points.map((p) => p.month),
                min: 0,
                max: n,
                tickInterval: ticksFor(n),
                valueFormatter: (m: number) => formatDate(dateOf(m), locale, 'monthYear'),
                // the default axis height is too low for Thai glyphs — the labels would be dropped
                height: 28,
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
                // a plan that runs out of money has to show below zero
                min: progress.shortfallDate ? undefined : 0,
              },
            ]}
            series={[
              { id: 'planned', label: t.projection.planned, data: points.map((p) => shown(p.balance, p)), color: CHART_COLORS[0], area: true, showMark: false, curve: 'linear', valueFormatter: money },
              { id: 'required', label: t.projection.required, data: points.map((p) => shown(p.required, p)), color: CHART_COLORS[1], showMark: false, curve: 'linear', valueFormatter: money },
              { id: 'target', label: t.projection.targetLine, data: points.map((p) => (w.real ? goal.targetAmount / p.deflator.toNumber() : goal.targetAmount)), color: CHART_COLORS[9], showMark: false, curve: 'linear', valueFormatter: money },
            ]}
            grid={{ horizontal: true }}
            slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
            sx={{
              '& .MuiLineChart-area': { fillOpacity: 0.16 },
              '& .MuiLineChart-line[data-series="required"]': { strokeDasharray: '6 4' },
              '& .MuiLineChart-line[data-series="target"]': { strokeDasharray: '2 4' },
              '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' },
            }}
          >
            {eventMonths.map((m) => (
              <ChartsReferenceLine key={m} x={m} lineStyle={{ stroke: 'var(--pt-text-2)', strokeOpacity: 0.55, strokeDasharray: '3 4' }} />
            ))}
          </LineChart>
          {eventMonths.length > 0 && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center' }}>
              {t.projection.eventsLegend}
            </Typography>
          )}
        </Box>
      )}

      <Grid container spacing={2} sx={{ mt: 1 }}>
        <Grid size={{ xs: 6, sm: 4 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.projected}
          </Typography>
          <Money value={toNum(w.real ? progress.projectedReal : progress.projectedValue, 0)} dp={0} component="div" sx={{ fontWeight: 700, fontSize: '1.1rem' }} />
          <Typography variant="caption" color="text.secondary">
            {w.real ? t.projection.realTag : t.projectedHelp(formatPct(toNum(progress.projectedPct, 0), { dp: 0 }))}
          </Typography>
        </Grid>
        <Grid size={{ xs: 6, sm: 4 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.requiredMonthly}
          </Typography>
          <Money value={required} dp={0} component="div" sx={{ fontWeight: 700, fontSize: '1.1rem' }} />
          <Typography variant="caption" color="text.secondary">
            {w.growthNum > 0 ? t.projection.requiredGrowHelp(formatPct(w.growthNum, { dp: 1 })) : t.requiredMonthlyHelp}
          </Typography>
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.reachDate}
          </Typography>
          <Typography component="div" sx={{ fontWeight: 700, fontSize: '1.1rem' }}>
            {progress.verdict === 'ACHIEVED' ? t.verdict.ACHIEVED : progress.reachDate ? formatDate(progress.reachDate, locale, 'monthYear') : t.never}
          </Typography>
        </Grid>
      </Grid>

      {/* phones: the assumptions open on demand (they stay open while being changed) */}
      <Button
        size="small"
        color="inherit"
        onClick={() => setShowAssumptions((v) => !v)}
        endIcon={<ExpandMoreOutlinedIcon sx={{ transform: assumptionsOpen ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} />}
        sx={{ display: { xs: 'inline-flex', md: 'none' }, mt: 2 }}
      >
        {t.projection.assumptions}
      </Button>
      <Box sx={{ display: { xs: assumptionsOpen ? 'block' : 'none', md: 'block' }, mt: { xs: 1, md: 2.5 }, p: 2, borderRadius: 3, bgcolor: 'var(--pt-surface-2)' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          {t.projection.assumptions}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {t.projection.assumptionsHelp}
        </Typography>
        <Grid container spacing={2.5} sx={{ mt: 0.5, alignItems: 'flex-start' }}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Typography variant="body2">{t.projection.expectedReturn}</Typography>
              <Typography className="tnum" sx={{ fontWeight: 700 }} data-testid="assumption-return">
                {formatPct(w.ret, { dp: 1 })} {t.projection.perYear}
              </Typography>
            </Stack>
            <Slider
              value={w.ret}
              onChange={(_e, v) => w.setRet(v as number)}
              min={0}
              max={15}
              step={0.5}
              marks={[{ value: 0, label: '0%' }, { value: 5, label: '5%' }, { value: 10, label: '10%' }, { value: 15, label: '15%' }]}
              aria-label={t.projection.expectedReturn}
              size="small"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <NumberField label={t.projection.monthly} value={w.monthly} onValueChange={w.setMonthly} unit={t.form.baht} size="small" fullWidth />
            {required > 0 && Math.round(required) !== Math.round(w.monthlyNum) && (
              <Button size="small" onClick={() => w.setMonthly(String(Math.ceil(required / 100) * 100))} sx={{ mt: 0.5 }}>
                {t.projection.useRequired} ({hidden ? '••••' : formatMoney(Math.ceil(required / 100) * 100, { dp: 0 })})
              </Button>
            )}
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <NumberField
              label={t.projection.growth}
              value={w.growth}
              onValueChange={w.setGrowth}
              unit={`% ${t.projection.perYear}`}
              helperText={t.projection.growthHelp}
              size="small"
              fullWidth
              data-testid="assumption-growth"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <NumberField label={t.projection.inflation} value={w.inflation} onValueChange={w.setInflation} unit={`% ${t.projection.perYear}`} size="small" fullWidth />
            <FormControlLabel
              control={<Switch size="small" checked={w.real} onChange={(e) => w.setReal(e.target.checked)} />}
              label={<Typography variant="body2">{t.projection.real}</Typography>}
              sx={{ mt: 0.5, ml: 0 }}
              data-testid="toggle-real"
            />
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {t.projection.realHelp}
            </Typography>
          </Grid>
        </Grid>
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, justifyContent: 'flex-end' }}>
          <Button color="inherit" disabled={!w.dirty || busy} onClick={w.reset}>
            {t.projection.reset}
          </Button>
          <Button variant="contained" disabled={!w.dirty} loading={busy} onClick={save} data-testid="save-assumptions">
            {t.projection.save}
          </Button>
        </Stack>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
        {t.projection.disclaimer}
      </Typography>
    </SectionCard>
  )
}
