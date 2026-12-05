'use client'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Slider from '@mui/material/Slider'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { LineChart } from '@mui/x-charts/LineChart'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { ISODate } from '@/domain/dates'
import { goalProgress, projectionSeries } from '@/domain/goals'
import { toNum } from '@/domain/money'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import { updateGoalAssumptionsAction } from '@/server/goals/actions'
import { CHART_COLORS, pastel } from '@/theme/tokens'
import { SectionCard } from '@/ui/Cards'
import { Money } from '@/ui/Money'
import { NumberField } from '@/ui/NumberField'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { VERDICT_TONE, VerdictChip, verdictLine } from './GoalBits'
import { goalsMessages } from './messages'

export type ProjectionGoal = {
  id: string
  currentValueThb: number
  targetAmount: number
  targetDate: ISODate
  expectedReturnPct: number
  monthlyContribution: number
}

/**
 * GOAL-02: projection chart (current plan vs the path that gets there on time) with the two
 * adjustable assumptions. Everything recalculates in the browser while the user plays with it.
 */
export function ProjectionPanel({ goal, today }: { goal: ProjectionGoal; today: ISODate }) {
  const t = useT(goalsMessages)
  const locale = useLocale()
  const router = useRouter()
  const { hidden } = usePrivacy()
  const [ret, setRet] = useState(goal.expectedReturnPct)
  const [monthly, setMonthly] = useState(String(goal.monthlyContribution))
  const [busy, setBusy] = useState(false)
  const monthlyNum = Number(monthly || 0)
  const dirty = ret !== goal.expectedReturnPct || monthlyNum !== goal.monthlyContribution

  const { progress, points } = useMemo(() => {
    const input = {
      currentValue: goal.currentValueThb,
      targetAmount: goal.targetAmount,
      targetDate: goal.targetDate,
      today,
      monthlyContribution: monthlyNum,
      annualReturnPct: ret,
    }
    return { progress: goalProgress(input), points: projectionSeries(input, 36) }
  }, [goal, today, monthlyNum, ret])

  const view = {
    verdict: progress.verdict,
    reachDate: progress.reachDate,
    extraMonthlyNeeded: toNum(progress.extraMonthlyNeeded, 0),
    remainingThb: toNum(progress.remaining, 0),
  }
  const tone = VERDICT_TONE[progress.verdict]
  const required = toNum(progress.requiredMonthly, 0)

  const save = async () => {
    setBusy(true)
    const res = await updateGoalAssumptionsAction({ id: goal.id, expectedReturnPct: ret, monthlyContribution: monthlyNum })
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

      {points.length < 2 ? null : (
        <Box data-private sx={{ mx: -1 }}>
          <LineChart
            height={280}
            margin={{ left: 0, right: 16, top: 12, bottom: 0 }}
            xAxis={[
              {
                scaleType: 'point',
                data: points.map((p) => p.date),
                valueFormatter: (d: string) => formatDate(d, locale, 'monthYear'),
                tickInterval: (_v: unknown, i: number) => i % Math.max(1, Math.ceil(points.length / 5)) === 0,
                disableLine: true,
                disableTicks: true,
              },
            ]}
            yAxis={[{ valueFormatter: (v: number) => formatMoney(v, { compact: true, symbol: false }), disableLine: true, disableTicks: true, width: 48, min: 0 }]}
            series={[
              {
                id: 'planned',
                label: t.projection.planned,
                data: points.map((p) => toNum(p.planned, 0)),
                color: CHART_COLORS[0],
                area: true,
                showMark: false,
                curve: 'monotoneX',
                valueFormatter: (v) => formatMoney(v, { dp: 0 }),
              },
              {
                id: 'required',
                label: t.projection.required,
                data: points.map((p) => toNum(p.required, 0)),
                color: CHART_COLORS[1],
                showMark: false,
                curve: 'monotoneX',
                valueFormatter: (v) => formatMoney(v, { dp: 0 }),
              },
              {
                id: 'target',
                label: t.projection.targetLine,
                data: points.map(() => goal.targetAmount),
                color: CHART_COLORS[9],
                showMark: false,
                curve: 'linear',
                valueFormatter: (v) => formatMoney(v, { dp: 0 }),
              },
            ]}
            grid={{ horizontal: true }}
            slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
            sx={{
              '& .MuiAreaElement-root': { fillOpacity: 0.14 },
              '& .MuiLineElement-series-required': { strokeDasharray: '6 4' },
              '& .MuiLineElement-series-target': { strokeDasharray: '2 4' },
              '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' },
            }}
          />
        </Box>
      )}

      <Grid container spacing={2} sx={{ mt: 1 }}>
        <Grid size={{ xs: 6, sm: 4 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.projected}
          </Typography>
          <Money value={toNum(progress.projectedValue, 0)} dp={0} component="div" sx={{ fontWeight: 700, fontSize: '1.1rem' }} />
          <Typography variant="caption" color="text.secondary">
            {t.projectedHelp(formatPct(toNum(progress.projectedPct, 0), { dp: 0 }))}
          </Typography>
        </Grid>
        <Grid size={{ xs: 6, sm: 4 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.requiredMonthly}
          </Typography>
          <Money value={required} dp={0} component="div" sx={{ fontWeight: 700, fontSize: '1.1rem' }} />
          <Typography variant="caption" color="text.secondary">
            {t.requiredMonthlyHelp}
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

      <Box sx={{ mt: 2.5, p: 2, borderRadius: 3, bgcolor: 'var(--pt-surface-2)', border: '1px solid', borderColor: 'divider' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          {t.projection.assumptions}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {t.projection.assumptionsHelp}
        </Typography>
        <Grid container spacing={2.5} sx={{ mt: 0.5, alignItems: 'center' }}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Typography variant="body2">{t.projection.expectedReturn}</Typography>
              <Typography className="tnum" sx={{ fontWeight: 700 }} data-testid="assumption-return">
                {formatPct(ret, { dp: 1 })} {t.projection.perYear}
              </Typography>
            </Stack>
            <Slider
              value={ret}
              onChange={(_e, v) => setRet(v as number)}
              min={0}
              max={15}
              step={0.5}
              marks={[{ value: 0, label: '0%' }, { value: 5, label: '5%' }, { value: 10, label: '10%' }, { value: 15, label: '15%' }]}
              aria-label={t.projection.expectedReturn}
              size="small"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <NumberField label={t.projection.monthly} value={monthly} onValueChange={setMonthly} unit={t.form.baht} size="small" fullWidth />
            {required > 0 && Math.round(required) !== Math.round(monthlyNum) && (
              <Button size="small" onClick={() => setMonthly(String(Math.ceil(required / 100) * 100))} sx={{ mt: 0.5 }}>
                {t.projection.useRequired} ({hidden ? '••••' : formatMoney(Math.ceil(required / 100) * 100, { dp: 0 })})
              </Button>
            )}
          </Grid>
        </Grid>
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, justifyContent: 'flex-end' }}>
          <Button
            color="inherit"
            disabled={!dirty || busy}
            onClick={() => {
              setRet(goal.expectedReturnPct)
              setMonthly(String(goal.monthlyContribution))
            }}
          >
            {t.projection.reset}
          </Button>
          <Button variant="contained" disabled={!dirty} loading={busy} onClick={save} data-testid="save-assumptions">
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
