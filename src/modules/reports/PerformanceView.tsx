'use client'
import Box from '@mui/material/Box'
import Chip from '@mui/material/Chip'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { LineChart } from '@mui/x-charts/LineChart'
import { useState } from 'react'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatNumber, formatPct } from '@/lib/format'
import type { PerformanceReport, PerformanceRow, PeriodKey, PeriodStats } from '@/server/reports/performance'
import { CHART_COLORS } from '@/theme/tokens'
import { DataAsOf, Money, PageHeader, Pct, SectionCard, SortCell, StatCard, TableToolbar, useTableView } from '@/ui'
import { Term } from '@/ui/Term'
import { reportsMessages } from './messages'
import { PeriodToggle } from './PeriodToggle'

const TOTAL = 'TOTAL'

/** TWR to headline: per year when the period is a year or longer, else the whole-period return. */
function twrHeadline(s: PeriodStats) {
  return s.key === 'ALL' && s.twrAnnualPct !== null ? { v: s.twrAnnualPct, annual: true } : { v: s.twrPct, annual: false }
}
function mwrHeadline(s: PeriodStats) {
  return s.key === 'ALL' && s.xirrAnnualPct !== null ? { v: s.xirrAnnualPct, annual: true } : { v: s.mwrPct, annual: false }
}

export function PerformanceView({ report }: { report: PerformanceReport }) {
  const t = useT(reportsMessages)
  const locale = useLocale()
  const [period, setPeriod] = useState<PeriodKey>('YTD')
  const [selected, setSelected] = useState<string>(TOTAL)

  const rows: PerformanceRow[] = [report.total, ...report.portfolios]
  const row = rows.find((r) => r.id === selected) ?? report.total
  const nameOf = (r: PerformanceRow) => (r.id === TOTAL ? t.total : r.name)
  const s = row.periods[period]
  const twrH = twrHeadline(s)
  const mwrH = mwrHeadline(s)
  const chart = report.charts[row.id]?.[period]
  const hasHistory = report.total.inception !== null
  // the "all portfolios" line stays on top; only the portfolios below it are sorted
  const view = useTableView(report.portfolios, {
    sort: {
      name: (r) => r.name,
      value: (r) => r.valueThb,
      twr: (r) => twrHeadline(r.periods[period]).v,
      mwr: (r) => mwrHeadline(r.periods[period]).v,
      benchmark: (r) => (r.benchmarkSymbol ? r.periods[period].benchmarkPct : null),
      excess: (r) => r.periods[period].excessPct,
    },
  })
  const tableRows: PerformanceRow[] = [report.total, ...view.rows]

  return (
    <>
      <PageHeader title={t.perfTitle} subtitle={t.perfSubtitle} actions={<PeriodToggle value={period} onChange={setPeriod} />} />

      {!hasHistory ? (
        <SectionCard>
          <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
            {t.noData}
          </Typography>
        </SectionCard>
      ) : (
        <Grid container spacing={2}>
          <Grid size={12}>
            <Stack direction="row" spacing={1} sx={{ overflowX: 'auto', pb: 0.5, mx: -0.5, px: 0.5 }} role="tablist" aria-label={t.pickPortfolio}>
              {rows.map((r) => (
                <Chip
                  key={r.id}
                  label={nameOf(r)}
                  color={r.id === row.id ? 'primary' : 'default'}
                  variant={r.id === row.id ? 'filled' : 'outlined'}
                  onClick={() => setSelected(r.id)}
                  role="tab"
                  aria-selected={r.id === row.id}
                  sx={{ flexShrink: 0 }}
                />
              ))}
            </Stack>
          </Grid>

          <Grid size={{ xs: 12, sm: 4 }}>
            <StatCard
              label={
                <>
                  <Term k="twr">{t.twrLong}</Term> · {twrH.annual ? t.perYear : t.overPeriod}
                </>
              }
              value={<Pct value={twrH.v} sign colored />}
              footer={
                <>
                  {s.from ? `${t.since(formatDate(s.from, locale, 'medium'))}` : ''}
                  {twrH.annual && s.twrPct !== null ? ` · ${t.overPeriod} ${formatPct(s.twrPct, { sign: true })}` : ''}
                  <Typography variant="caption" component="div" color="text.secondary" sx={{ mt: 0.5 }}>
                    {t.twrHelp}
                  </Typography>
                </>
              }
              tone="accent"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <StatCard
              label={
                <>
                  <Term k="xirr">{t.mwrLong}</Term> · {mwrH.annual ? t.perYear : t.overPeriod}
                </>
              }
              value={<Pct value={mwrH.v} sign colored />}
              footer={
                <Typography variant="caption" component="div" color="text.secondary">
                  {t.mwrHelp}
                </Typography>
              }
              tone="mint"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <StatCard
              label={row.benchmarkSymbol ? `${t.excess} ${row.benchmarkSymbol}` : t.benchmark}
              value={
                s.excessPct !== null ? (
                  <Pct value={s.excessPct} sign colored dp={2} />
                ) : (
                  <Typography component="span" variant="h6" color="text.secondary">
                    –
                  </Typography>
                )
              }
              footer={
                row.benchmarkSymbol && s.benchmarkPct !== null
                  ? `${row.benchmarkSymbol} ${formatPct(s.benchmarkPct, { sign: true })} · ${t.twr} ${formatPct(s.twrPct, { sign: true })}`
                  : `${t.noBenchmark} — ${t.setBenchmark}`
              }
              tone="peach"
            />
          </Grid>

          {twrH.v !== null && mwrH.v !== null && (
            <Grid size={12}>
              <Typography variant="body2" color="text.secondary" sx={{ px: 0.5 }} data-testid="twr-vs-xirr">
                {t.twrVsXirr}
              </Typography>
            </Grid>
          )}

          <Grid size={12}>
            <SectionCard title={t.chartTitle} subtitle={`${nameOf(row)} · ${t.chartHelp}`}>
              {!chart || chart.dates.length < 2 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
                  {t.chartEmpty}
                </Typography>
              ) : (
                <Box sx={{ mx: -1 }}>
                  <LineChart
                    height={280}
                    margin={{ left: 0, right: 12, top: 12, bottom: 0 }}
                    xAxis={[
                      {
                        scaleType: 'point',
                        data: chart.dates,
                        valueFormatter: (d: string) => formatDate(d, locale, 'short'),
                        tickInterval: (_v: unknown, i: number) => i % Math.max(1, Math.ceil(chart.dates.length / 5)) === 0,
                        disableLine: true,
                        disableTicks: true,
                        height: 26,
                        tickLabelStyle: { fontSize: 11 },
                      },
                    ]}
                    yAxis={[{ valueFormatter: (v: number) => formatNumber(v, 0), disableLine: true, disableTicks: true, width: 40 }]}
                    series={[
                      {
                        id: 'pf',
                        label: t.chartPortfolio,
                        data: chart.portfolio,
                        color: CHART_COLORS[0],
                        showMark: false,
                        curve: 'linear',
                        connectNulls: true,
                        valueFormatter: (v) => (v === null ? '–' : formatNumber(v, 1)),
                      },
                      ...(chart.benchmark && row.benchmarkSymbol
                        ? [
                            {
                              id: 'bm',
                              label: t.chartBenchmark(row.benchmarkSymbol),
                              data: chart.benchmark,
                              color: CHART_COLORS[2],
                              showMark: false,
                              curve: 'linear' as const,
                              connectNulls: true,
                              valueFormatter: (v: number | null) => (v === null ? '–' : formatNumber(v, 1)),
                            },
                          ]
                        : []),
                    ]}
                    grid={{ horizontal: true }}
                    slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
                    sx={{
                      '& .MuiLineElement-series-bm': { strokeDasharray: '5 4' },
                      '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' },
                    }}
                  />
                </Box>
              )}
            </SectionCard>
          </Grid>

          <Grid size={12}>
            <SectionCard title={t.tableTitle} subtitle={t.periods[period]}>
              <TableToolbar
                flush
                view={view}
                searchable={false}
                sortOptions={[
                  { key: 'name', label: t.colPortfolio },
                  { key: 'value', label: t.value },
                  { key: 'twr', label: t.twr },
                  { key: 'mwr', label: t.mwr },
                  { key: 'excess', label: t.excess },
                ]}
              />
              {/* desktop table */}
              <Box sx={{ display: { xs: 'none', md: 'block' }, overflowX: 'auto' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <SortCell view={view} col="name">
                        {t.colPortfolio}
                      </SortCell>
                      <SortCell view={view} col="value" align="right">
                        {t.value}
                      </SortCell>
                      <SortCell view={view} col="twr" align="right">
                        {t.twr}
                      </SortCell>
                      <SortCell view={view} col="mwr" align="right">
                        {t.mwr}
                      </SortCell>
                      <SortCell view={view} col="benchmark" align="right">
                        {t.benchmark}
                      </SortCell>
                      <SortCell view={view} col="excess" align="right">
                        {t.excess}
                      </SortCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {tableRows.map((r) => {
                      const p = r.periods[period]
                      const a = twrHeadline(p)
                      const m = mwrHeadline(p)
                      return (
                        <TableRow
                          key={r.id}
                          hover
                          selected={r.id === row.id}
                          onClick={() => setSelected(r.id)}
                          sx={{ cursor: 'pointer', '& td': { fontWeight: r.id === TOTAL ? 600 : undefined } }}
                        >
                          <TableCell>{nameOf(r)}</TableCell>
                          <TableCell align="right">
                            <Money value={r.valueThb} dp={0} />
                          </TableCell>
                          <TableCell align="right">
                            <Pct value={a.v} sign colored />
                            {a.annual && <Typography component="span" variant="caption" color="text.secondary">{` /${t.perYear}`}</Typography>}
                          </TableCell>
                          <TableCell align="right">
                            <Pct value={m.v} sign colored />
                            {m.annual && <Typography component="span" variant="caption" color="text.secondary">{` /${t.perYear}`}</Typography>}
                          </TableCell>
                          <TableCell align="right" className="tnum">
                            {r.benchmarkSymbol && p.benchmarkPct !== null ? `${r.benchmarkSymbol} ${formatPct(p.benchmarkPct, { sign: true })}` : '–'}
                          </TableCell>
                          <TableCell align="right">
                            {p.excessPct !== null ? <Pct value={p.excessPct} sign colored /> : '–'}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </Box>
              {/* phone: stacked cards */}
              <Stack spacing={1} sx={{ display: { xs: 'flex', md: 'none' } }}>
                {tableRows.map((r) => {
                  const p = r.periods[period]
                  const a = twrHeadline(p)
                  const m = mwrHeadline(p)
                  return (
                    <Box
                      key={r.id}
                      onClick={() => setSelected(r.id)}
                      sx={{
                        p: 1.5,
                        borderRadius: 2,
                        border: '1px solid',
                        borderColor: r.id === row.id ? 'primary.main' : 'divider',
                        cursor: 'pointer',
                      }}
                    >
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
                        <Typography variant="subtitle2" noWrap>
                          {nameOf(r)}
                        </Typography>
                        <Money value={r.valueThb} dp={0} sx={{ fontSize: 14 }} />
                      </Stack>
                      <Stack direction="row" spacing={2} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
                        <Typography variant="body2" color="text.secondary">
                          {t.twr} <Pct value={a.v} sign colored />
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {t.mwr} <Pct value={m.v} sign colored />
                        </Typography>
                        {p.excessPct !== null && (
                          <Typography variant="body2" color="text.secondary">
                            {r.benchmarkSymbol} <Pct value={p.excessPct} sign colored />
                          </Typography>
                        )}
                      </Stack>
                    </Box>
                  )
                })}
              </Stack>
            </SectionCard>
          </Grid>
        </Grid>
      )}

      <Stack spacing={0.5} sx={{ mt: 2 }}>
        <DataAsOf date={report.priceAsOf} locale={locale} />
        <Typography variant="caption" color="text.secondary">
          {t.shortNote}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {t.benchmarkNote}
        </Typography>
      </Stack>
    </>
  )
}
