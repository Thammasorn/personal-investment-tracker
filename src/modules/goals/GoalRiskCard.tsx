'use client'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import { ChartsReferenceLine } from '@mui/x-charts/ChartsReferenceLine'
import { LineChart } from '@mui/x-charts/LineChart'
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import type { ISODate } from '@/domain/dates'
import { planCashFlows } from '@/domain/goal-plan'
import { compareMixes, requiredMonthlyFor, simulateGoal } from '@/domain/monte-carlo'
import { shiftAssumptions } from '@/domain/risk-model'
import { isOverCap } from '@/domain/risk-model'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatNumber, formatPct } from '@/lib/format'
import type { GoalRiskModel } from '@/server/goals/risk'
import { CHART_COLORS, pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { Money } from '@/ui/Money'
import { DataAsOf } from '@/ui/Notices'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { chanceMessages, type ChanceMessages } from './chance-messages'
import type { PlanGoal, WhatIf } from './GoalPlanBoard'

const assumptions = (m: GoalRiskModel) =>
  Object.fromEntries(
    m.groups.map((g) => [g.group, { returnPct: g.returnPct, volPct: g.volPct }]),
  ) as Parameters<typeof compareMixes>[2]

export function chanceTone(
  pct: number,
  m: Pick<GoalRiskModel, 'confidencePct' | 'lowChancePct'>,
): PastelName {
  return pct >= m.confidencePct ? 'mint' : pct >= m.lowChancePct ? 'butter' : 'coral'
}
export function chanceBand(
  pct: number,
  m: Pick<GoalRiskModel, 'confidencePct' | 'lowChancePct'>,
  t: ChanceMessages,
): string {
  return pct >= m.confidencePct ? t.band.good : pct >= m.lowChancePct ? t.band.fair : t.band.low
}

/** a tick every 3 / 6 / 12 / 24… months so the axis shows about five dates */
function ticksFor(months: number): number[] {
  const step = months <= 15 ? 3 : months <= 30 ? 6 : 12 * Math.ceil(months / 60)
  const out: number[] = []
  for (let m = 0; m <= months; m += step) out.push(m)
  return out
}

function Stat({
  label,
  value,
  help,
  testId,
}: {
  label: string
  value: ReactNode
  help?: ReactNode
  testId?: string
}) {
  return (
    <Box data-testid={testId}>
      <Typography variant="caption" color="text.secondary" component="div">
        {label}
      </Typography>
      <Box sx={{ fontWeight: 700, fontSize: '1.1rem' }}>{value}</Box>
      {help && (
        <Typography variant="caption" color="text.secondary" component="div">
          {help}
        </Typography>
      )}
    </Box>
  )
}

/**
 * GOAL-09 (proposed): Monte Carlo of the goal with the plan the user is trying out — chance of
 * reaching it, the spread of outcomes over time, how risky the money is against the goal's cap,
 * and a mechanical "what if the mix were different" table. Runs in the browser.
 */
/** GOAL-02 ↔ GOAL-09: one simulation per page, shared by the summary and the chance card. */
export function useGoalSim(goal: PlanGoal, model: GoalRiskModel | null, w: WhatIf, today: ISODate) {
  const monthly = useDeferredValue(w.monthlyNum)
  const growth = useDeferredValue(w.growthNum)
  const inflation = useDeferredValue(w.inflationNum)
  // one return assumption: the user's own (the slider) — the mix only sets the volatility
  const ret = useDeferredValue(w.ret)
  const flows = useMemo(
    () =>
      planCashFlows({
        currentValue: goal.currentValueThb,
        targetAmount: goal.targetAmount,
        targetDate: goal.targetDate,
        today,
        monthlyContribution: monthly,
        annualReturnPct: 0,
        plan: { events: goal.plan.events, contributionGrowthPct: growth, inflationPct: inflation },
      }),
    [goal, today, monthly, growth, inflation],
  )
  const sim = useMemo(
    () =>
      model
        ? simulateGoal({
            flows,
            base: monthly,
            target: goal.targetAmount,
            returnPct: ret,
            volPct: model.volPct,
          })
        : null,
    [flows, monthly, goal.targetAmount, model, ret],
  )
  const need = sim && model ? requiredMonthlyFor(sim, model.confidencePct) : null
  return { flows, sim, monthly, ret, need: need === null ? null : Math.ceil(need / 100) * 100 }
}
export type GoalSim = ReturnType<typeof useGoalSim>

export function GoalRiskCard({
  goal,
  model,
  whatIf: w,
  sim: simState,
  priceAsOf,
}: {
  goal: PlanGoal
  model: GoalRiskModel | null
  whatIf: WhatIf
  sim: GoalSim
  priceAsOf: ISODate | null
}) {
  const t = useT(chanceMessages)
  const locale = useLocale()
  const { hidden } = usePrivacy()
  const [showSources, setShowSources] = useState(false)
  const [showMixes, setShowMixes] = useState(false)
  const { flows, sim, monthly, ret } = simState
  const mixes = useMemo(
    () =>
      model && showMixes
        ? compareMixes(
            { flows, base: monthly, target: goal.targetAmount },
            model.mix,
            shiftAssumptions(assumptions(model), ret - model.returnPct),
          )
        : [],
    [flows, monthly, goal.targetAmount, model, showMixes, ret],
  )

  if (!model || !sim) {
    return (
      <SectionCard id="chance" title={t.title}>
        <EmptyState
          compact
          icon="🎯"
          title={t.emptyTitle}
          description={t.emptyBody}
          action={
            <Button variant="contained" href="#links">
              {t.emptyAction}
            </Button>
          }
        />
      </SectionCard>
    )
  }

  const pct = (v: number, dp = 0) => formatPct(v, { dp })
  const money = (v: number) => (hidden ? '••••' : formatMoney(v, { dp: 0 }))
  const shown = (v: number, deflator: number) => (w.real ? v / deflator : v)
  const tone = chanceTone(sim.successPct, model)
  const need = simState.need
  const overCap = isOverCap(model.volPct, model.riskCapPct)
  const n = sim.n
  const fan = sim.fan
  const dateOf = (m: number) => fan.find((p) => p.month >= Math.round(m))?.date ?? goal.targetDate
  const eventMonths = [...new Set(flows.marks.map((m) => m.month))]
  const pointFmt =
    (key: 'p10' | 'p50' | 'p90') => (_v: number | null, ctx: { dataIndex: number }) => {
      const p = fan[ctx.dataIndex]
      return p ? money(shown(p[key], p.deflator)) : ''
    }
  const midFmt = (_v: number | null, ctx: { dataIndex: number }) => {
    const p = fan[ctx.dataIndex]
    return p ? `${money(shown(p.p25, p.deflator))} – ${money(shown(p.p75, p.deflator))}` : ''
  }
  const level = model.riskLevel ? t.risk.level(model.riskLevel) : t.risk.levelUnknown

  return (
    <SectionCard
      id="chance"
      title={t.title}
      subtitle={t.subtitle(formatNumber(sim.paths, 0))}
      action={
        <PastelChip tone={tone} size="medium">
          {chanceBand(sim.successPct, model, t)}
        </PastelChip>
      }
    >
      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Box
            sx={{ p: 2, borderRadius: 3, bgcolor: pastel[tone].bg, color: pastel[tone].fg }}
            data-testid="goal-chance"
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t.headline}
            </Typography>
            <Typography
              className="tnum"
              sx={{ fontSize: '2.6rem', fontWeight: 800, lineHeight: 1.1 }}
            >
              {pct(sim.successPct)}
            </Typography>
            <Typography variant="caption" component="div">
              {t.headlineHelp(
                money(goal.targetAmount),
                formatDate(goal.targetDate, locale, 'monthYear'),
              )}
            </Typography>
          </Box>
          <Stack spacing={1.5} sx={{ mt: 2 }}>
            <Stat
              label={t.needFor(pct(model.confidencePct))}
              testId="goal-chance-need"
              value={
                need === null ? (
                  <Typography sx={{ fontWeight: 600 }}>{t.needNever}</Typography>
                ) : (
                  <Money value={need} dp={0} />
                )
              }
              help={
                need !== null && (
                  <>
                    {t.needForHelp(money(monthly))}
                    {need - monthly >= 100 && (
                      <Button
                        size="small"
                        sx={{ ml: 1, py: 0 }}
                        onClick={() => w.setMonthly(String(need))}
                      >
                        {t.useNeed}
                      </Button>
                    )}
                  </>
                )
              }
            />
            {flows.events.some((e) => e < 0) && (
              <Stat
                label={t.eventShortfall}
                value={<span className="tnum">{pct(sim.eventShortfallPct)}</span>}
                help={t.eventShortfallHelp}
              />
            )}
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 8 }}>
          {n >= 2 && (
            <Box data-private sx={{ mx: -1 }} data-testid="goal-chance-chart">
              <LineChart
                height={260}
                margin={{ left: 0, right: 16, top: 12, bottom: 0 }}
                xAxis={[
                  {
                    scaleType: 'linear',
                    data: fan.map((p) => p.month),
                    min: 0,
                    max: n,
                    tickInterval: ticksFor(n),
                    valueFormatter: (m: number) => formatDate(dateOf(m), locale, 'monthYear'),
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
                  },
                ]}
                series={[
                  {
                    id: 'lo',
                    label: t.chart.p10,
                    data: fan.map((p) => shown(p.p10, p.deflator)),
                    stack: 'fan',
                    area: true,
                    showMark: false,
                    color: CHART_COLORS[0],
                    valueFormatter: pointFmt('p10'),
                  },
                  {
                    id: 'b1',
                    data: fan.map((p) => shown(p.p25 - p.p10, p.deflator)),
                    stack: 'fan',
                    area: true,
                    showMark: false,
                    color: CHART_COLORS[0],
                    valueFormatter: () => null,
                  },
                  {
                    id: 'mid',
                    label: t.chart.mid,
                    data: fan.map((p) => shown(p.p75 - p.p25, p.deflator)),
                    stack: 'fan',
                    area: true,
                    showMark: false,
                    color: CHART_COLORS[0],
                    valueFormatter: midFmt,
                  },
                  {
                    id: 'hi',
                    label: t.chart.p90,
                    data: fan.map((p) => shown(p.p90 - p.p75, p.deflator)),
                    stack: 'fan',
                    area: true,
                    showMark: false,
                    color: CHART_COLORS[0],
                    valueFormatter: pointFmt('p90'),
                  },
                  {
                    id: 'p50',
                    label: t.chart.p50,
                    data: fan.map((p) => shown(p.p50, p.deflator)),
                    showMark: false,
                    color: CHART_COLORS[1],
                    valueFormatter: pointFmt('p50'),
                  },
                  {
                    id: 'target',
                    label: t.chart.target,
                    data: fan.map((p) => shown(goal.targetAmount, p.deflator)),
                    showMark: false,
                    color: CHART_COLORS[9],
                    valueFormatter: (v) => (v === null ? '' : money(v)),
                  },
                ]}
                grid={{ horizontal: true }}
                slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
                sx={{
                  '& .MuiLineChart-line[data-series="lo"], & .MuiLineChart-line[data-series="b1"], & .MuiLineChart-line[data-series="mid"], & .MuiLineChart-line[data-series="hi"]':
                    { strokeWidth: 0 },
                  '& .MuiLineChart-area[data-series="lo"]': { fillOpacity: 0 },
                  '& .MuiLineChart-area[data-series="b1"], & .MuiLineChart-area[data-series="hi"]':
                    { fillOpacity: 0.14 },
                  '& .MuiLineChart-area[data-series="mid"]': { fillOpacity: 0.3 },
                  '& .MuiLineChart-line[data-series="target"]': { strokeDasharray: '2 4' },
                  '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' },
                }}
              >
                {eventMonths.map((m) => (
                  <ChartsReferenceLine
                    key={m}
                    x={m}
                    lineStyle={{
                      stroke: 'var(--pt-text-2)',
                      strokeOpacity: 0.55,
                      strokeDasharray: '3 4',
                    }}
                  />
                ))}
              </LineChart>
            </Box>
          )}
          <Grid container spacing={2} sx={{ mt: 1 }}>
            <Grid size={{ xs: 6, sm: 4 }}>
              <Stat
                label={t.typical}
                value={<Money value={shown(sim.terminal.p50, flows.deflators[n] ?? 1)} dp={0} />}
                help={t.typicalHelp}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4 }}>
              <Stat
                label={t.bad}
                testId="goal-chance-bad"
                value={<Money value={shown(sim.terminal.p10, flows.deflators[n] ?? 1)} dp={0} />}
                help={sim.badCaseGap > 0 ? t.badHelp(money(sim.badCaseGap)) : t.badHelpOk}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <Stat
                label={t.drawdown}
                value={<span className="tnum">{pct(sim.drawdown.p10)}</span>}
                help={t.drawdownHelp(pct(sim.drawdown.p50))}
              />
            </Grid>
          </Grid>
        </Grid>
      </Grid>

      <Box
        sx={{ mt: 2.5, p: 2, borderRadius: 3, bgcolor: 'var(--pt-surface-2)' }}
        data-testid="goal-risk"
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          sx={{ justifyContent: 'space-between', gap: 1, alignItems: { sm: 'center' } }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            {t.risk.title}
          </Typography>
          <PastelChip tone={overCap ? 'coral' : 'mint'}>
            {overCap ? t.risk.over : t.risk.within}
          </PastelChip>
        </Stack>
        <Grid container spacing={2} sx={{ mt: 0.5 }}>
          <Grid size={{ xs: 6, sm: 3 }}>
            <Stat
              label={t.risk.vol}
              value={<span className="tnum">{pct(model.volPct, 1)}</span>}
              help={t.risk.cap(pct(model.riskCapPct))}
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 3 }}>
            <Stat label={t.risk.expected} value={<span className="tnum">{pct(ret, 1)}</span>} />
          </Grid>
          <Grid size={{ xs: 6, sm: 3 }}>
            <Stat
              label={t.risk.badYear}
              value={
                <span className="tnum">{formatPct(model.badYearPct, { dp: 0, sign: true })}</span>
              }
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 3 }}>
            <Typography variant="caption" color="text.secondary" component="div">
              {t.risk.mix}
            </Typography>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
              {model.mix.map((m) => (
                <PastelChip key={m.group} tone="grey">
                  {t.group[m.group]} <span className="tnum">{pct(m.weightPct)}</span>
                </PastelChip>
              ))}
            </Stack>
          </Grid>
        </Grid>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1.5 }}>
          {t.risk.volHelp} · {t.risk.capHelp(level, t.risk.months(n))}
        </Typography>
        {model.source === 'POLICY' && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
            {t.risk.fromPolicy}
          </Typography>
        )}
        {Math.abs(w.ret - model.returnPct) >= 0.1 && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
            {t.risk.mixReturn(pct(model.returnPct, 1))}
            <Button
              size="small"
              sx={{ ml: 1, py: 0 }}
              onClick={() => w.setRet(Math.round(model.returnPct * 2) / 2)}
            >
              {t.risk.useMixReturn}
            </Button>
          </Typography>
        )}
        <Button
          size="small"
          color="inherit"
          onClick={() => setShowSources((s) => !s)}
          endIcon={
            <ExpandMoreOutlinedIcon
              sx={{
                transform: showSources ? 'rotate(180deg)' : undefined,
                transition: 'transform .2s',
              }}
            />
          }
          sx={{ mt: 1 }}
        >
          {t.risk.sourcesTitle}
        </Button>
        <Collapse in={showSources}>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
            {t.risk.sourcesHelp}
          </Typography>
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>{t.risk.group}</TableCell>
                  <TableCell align="right">{t.risk.weight}</TableCell>
                  <TableCell align="right">{t.risk.assumption}</TableCell>
                  <TableCell align="right">{t.risk.history}</TableCell>
                  <TableCell align="right">{t.risk.used}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {model.groups
                  .filter((g) => model.mix.some((m) => m.group === g.group))
                  .map((g) => (
                    <TableRow key={g.group}>
                      <TableCell>{t.group[g.group]}</TableCell>
                      <TableCell align="right" className="tnum">
                        {pct(model.mix.find((m) => m.group === g.group)?.weightPct ?? 0)}
                      </TableCell>
                      <TableCell align="right" className="tnum">
                        {t.risk.retVol(pct(g.cma.returnPct, 1), pct(g.cma.volPct, 0))}
                      </TableCell>
                      <TableCell align="right" className="tnum">
                        {g.hist && g.hist.volPct !== null && g.hist.returnPct !== null
                          ? `${t.risk.retVol(pct(g.hist.returnPct, 1), pct(g.hist.volPct, 0))} · ${t.risk.months(g.hist.months)}`
                          : t.risk.noHistory}
                      </TableCell>
                      <TableCell align="right" className="tnum" sx={{ fontWeight: 600 }}>
                        {t.risk.retVol(pct(g.returnPct, 1), pct(g.volPct, 0))}
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </Box>
        </Collapse>
      </Box>

      <Button
        size="small"
        color="inherit"
        onClick={() => setShowMixes((v) => !v)}
        endIcon={
          <ExpandMoreOutlinedIcon
            sx={{
              transform: showMixes ? 'rotate(180deg)' : undefined,
              transition: 'transform .2s',
            }}
          />
        }
        sx={{ mt: 2 }}
        data-testid="goal-mixes-toggle"
      >
        {showMixes ? t.mixes.hide : t.mixes.show}
      </Button>
      <Collapse in={showMixes} unmountOnExit>
        <Box sx={{ mt: 1 }} data-testid="goal-mixes">
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            {t.mixes.title}
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
            {t.mixes.help}
          </Typography>
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>{t.mixes.growth}</TableCell>
                  <TableCell align="right">{t.mixes.ret}</TableCell>
                  <TableCell align="right">{t.mixes.vol}</TableCell>
                  <TableCell align="right">{t.mixes.chance}</TableCell>
                  <TableCell align="right">{t.mixes.p10}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {mixes.map((r) => {
                  const over = isOverCap(r.volPct, model.riskCapPct)
                  return (
                    <TableRow
                      key={`${r.growthPct}:${r.current}`}
                      sx={{
                        opacity: over && !r.current ? 0.55 : 1,
                        '& td': { fontWeight: r.current ? 700 : undefined },
                      }}
                    >
                      <TableCell>
                        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                          <span className="tnum">{pct(r.growthPct)}</span>
                          {r.current && <PastelChip tone="accent">{t.mixes.current}</PastelChip>}
                          {over && <PastelChip tone="coral">{t.mixes.overCap}</PastelChip>}
                        </Stack>
                      </TableCell>
                      <TableCell align="right" className="tnum">
                        {pct(r.returnPct, 1)}
                      </TableCell>
                      <TableCell align="right" className="tnum">
                        {pct(r.volPct, 1)}
                      </TableCell>
                      <TableCell align="right" className="tnum">
                        <Box
                          component="span"
                          sx={{ color: pastel[chanceTone(r.successPct, model)].fg }}
                        >
                          {pct(r.successPct)}
                        </Box>
                      </TableCell>
                      <TableCell align="right">
                        <Money value={r.p10} dp={0} />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </Box>
        </Box>
      </Collapse>

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        sx={{ mt: 1.5, justifyContent: 'space-between', gap: 1 }}
      >
        <Typography variant="caption" color="text.secondary">
          {t.disclaimer}
        </Typography>
        <DataAsOf date={priceAsOf} locale={locale} />
      </Stack>
    </SectionCard>
  )
}
