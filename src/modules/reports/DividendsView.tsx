'use client'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { BarChart } from '@mui/x-charts/BarChart'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { DividendReport } from '@/server/reports/dividends'
import { CHART_COLORS } from '@/theme/tokens'
import { EmptyState, LinkButton, Money, NoMatch, PageHeader, PastelChip, SectionCard, SortCell, StatCard, TableToolbar, useTableView } from '@/ui'
import { reportsMessages } from './messages'
import { YearSelect } from './YearSelect'
import { Term } from '@/ui/Term'

export function DividendsView({ report }: { report: DividendReport }) {
  const t = useT(reportsMessages)
  const locale = useLocale()
  const { year, totals } = report
  const empty = totals.count === 0
  const view = useTableView(report.holdings, {
    sort: {
      holding: (h) => h.symbol,
      count: (h) => h.count,
      gross: (h) => h.grossThb,
      tax: (h) => h.taxThb,
      net: (h) => h.netThb,
      yoc: (h) => h.yieldOnCostPct,
    },
    search: (h) => [h.symbol, h.name, h.portfolioName],
  })

  return (
    <>
      <PageHeader
        title={t.divTitle}
        subtitle={t.divSubtitle(year)}
        actions={<YearSelect year={year} years={report.years} target="dividends" />}
      />

      {empty ? (
        <SectionCard>
          <EmptyState
            icon="🌱"
            title={t.divEmpty(year)}
            action={
              <LinkButton href={routes.transactions()} variant="contained">
                {t.divEmptyCta}
              </LinkButton>
            }
          />
        </SectionCard>
      ) : (
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard
              label={t.netReceived}
              value={<Money value={totals.net} dp={0} />}
              footer={
                <>
                  {t.grossLine(formatMoney(totals.gross, { dp: 0 }))} · {t.payments(totals.count)}
                  {report.previousYearNet > 0 && (
                    <Box component="div" data-private>
                      {t.vsLastYear(formatMoney(report.previousYearNet, { dp: 0 }))}
                    </Box>
                  )}
                </>
              }
              tone="mint"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard
              label={t.withholding}
              value={<Money value={totals.tax} dp={0} />}
              footer={`${t.withholdingHelp} · ${formatPct(totals.gross > 0 ? (totals.tax / totals.gross) * 100 : 0, { dp: 1 })}`}
              tone="peach"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard
              label={<Term k="yieldOnCost">{t.yieldOnCost}</Term>}
              value={<span className="tnum">{formatPct(report.yieldOnCostPct, { dp: 2 })}</span>}
              footer={t.yieldOnCostHelp}
              tone="lavender"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard label={t.ttm} value={<Money value={report.ttmNet} dp={0} />} footer={t.seriesNet} tone="sky" />
          </Grid>

          <Grid size={{ xs: 12, md: 8 }}>
            <SectionCard title={t.monthlyTitle} sx={{ height: '100%' }}>
              <Box data-private sx={{ mx: -1 }}>
                <BarChart
                  height={260}
                  margin={{ left: 0, right: 8, top: 12, bottom: 0 }}
                  xAxis={[
                    {
                      scaleType: 'band',
                      data: report.months.map((m) => m.month),
                      valueFormatter: (m: string) => formatDate(`${m}-01`, locale, 'monthYear').split(' ')[0] ?? m,
                      disableLine: true,
                      disableTicks: true,
                      height: 26,
                      tickLabelStyle: { fontSize: 11 },
                    },
                  ]}
                  yAxis={[
                    { valueFormatter: (v: number) => formatMoney(v, { compact: true, symbol: false }), disableLine: true, disableTicks: true, width: 44 },
                  ]}
                  series={[
                    { id: 'net', label: t.seriesNet, data: report.months.map((m) => m.net), stack: 'd', color: CHART_COLORS[1], valueFormatter: (v) => formatMoney(v ?? 0) },
                    { id: 'tax', label: t.seriesTax, data: report.months.map((m) => m.tax), stack: 'd', color: CHART_COLORS[2], valueFormatter: (v) => formatMoney(v ?? 0) },
                  ]}
                  borderRadius={6}
                  grid={{ horizontal: true }}
                  slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
                  sx={{ '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' } }}
                />
              </Box>
            </SectionCard>
          </Grid>

          <Grid size={{ xs: 12, md: 4 }}>
            <SectionCard title={t.byYearTitle} sx={{ height: '100%' }}>
              <Stack spacing={1}>
                {[...report.byYear].reverse().map((y) => (
                  <Stack
                    key={y.year}
                    direction="row"
                    component={Link}
                    href={routes.reportDividends(y.year)}
                    sx={{
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      p: 1,
                      borderRadius: 2,
                      color: 'inherit',
                      textDecoration: 'none',
                      bgcolor: y.year === year ? 'action.selected' : undefined,
                      '&:hover': { bgcolor: 'action.hover' },
                    }}
                  >
                    <Typography variant="body2">{t.yearOption(y.year)}</Typography>
                    <Box sx={{ textAlign: 'right' }}>
                      <Money value={y.net} dp={0} sx={{ fontWeight: 600 }} />
                      <Typography variant="caption" color="text.secondary" component="div" data-private>
                        {t.colTax} {formatMoney(y.tax, { dp: 0 })}
                      </Typography>
                    </Box>
                  </Stack>
                ))}
              </Stack>
            </SectionCard>
          </Grid>

          <Grid size={12}>
            <SectionCard title={t.byHoldingTitle}>
              <TableToolbar
                flush
                view={view}
                sortOptions={[
                  { key: 'holding', label: t.colHolding },
                  { key: 'count', label: t.colCount },
                  { key: 'gross', label: t.colGross },
                  { key: 'tax', label: t.colTax },
                  { key: 'net', label: t.colNet },
                  { key: 'yoc', label: t.colYoc },
                ]}
              />
              {view.rows.length === 0 && <NoMatch view={view} />}
              <Box sx={{ display: { xs: 'none', md: view.rows.length ? 'block' : 'none' }, overflowX: 'auto' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <SortCell view={view} col="holding">
                        {t.colHolding}
                      </SortCell>
                      <SortCell view={view} col="count" align="right">
                        {t.colCount}
                      </SortCell>
                      <SortCell view={view} col="gross" align="right">
                        {t.colGross}
                      </SortCell>
                      <SortCell view={view} col="tax" align="right">
                        {t.colTax}
                      </SortCell>
                      <SortCell view={view} col="net" align="right">
                        {t.colNet}
                      </SortCell>
                      <SortCell view={view} col="yoc" align="right">
                        {t.colYoc}
                      </SortCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {view.rows.map((h) => (
                      <TableRow key={h.key} hover>
                        <TableCell>
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                            {h.instrumentId ? (
                              <Typography component={Link} href={routes.instrument(h.instrumentId)} variant="body2" sx={{ fontWeight: 600, color: 'inherit' }}>
                                {h.symbol}
                              </Typography>
                            ) : (
                              <Typography variant="body2">{h.symbol}</Typography>
                            )}
                            {!h.stillHeld && <PastelChip tone="grey">{t.sold}</PastelChip>}
                          </Stack>
                          <Typography variant="caption" color="text.secondary">
                            {h.portfolioName}
                          </Typography>
                        </TableCell>
                        <TableCell align="right" className="tnum">
                          {h.count}
                        </TableCell>
                        <TableCell align="right">
                          <Money value={h.grossThb} />
                        </TableCell>
                        <TableCell align="right">
                          <Money value={h.taxThb} />
                          <Typography variant="caption" color="text.secondary" component="div">
                            {formatPct(h.taxRatePct, { dp: 0 })}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Money value={h.netThb} sx={{ fontWeight: 600 }} />
                        </TableCell>
                        <TableCell align="right" className="tnum">
                          {formatPct(h.yieldOnCostPct, { dp: 2 })}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
              <Stack spacing={1} sx={{ display: { xs: 'flex', md: 'none' } }}>
                {view.rows.map((h) => (
                  <Box key={h.key} sx={{ p: 1.5, borderRadius: 2, border: '1px solid', borderColor: 'divider' }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle2" noWrap>
                          {h.symbol} {!h.stillHeld && <PastelChip tone="grey">{t.sold}</PastelChip>}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" noWrap component="div">
                          {h.portfolioName} · {t.payments(h.count)}
                        </Typography>
                      </Box>
                      <Money value={h.netThb} sx={{ fontWeight: 600 }} />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" component="div" data-private sx={{ mt: 0.5 }}>
                      {t.colGross} {formatMoney(h.grossThb)} · {t.colTax} {formatMoney(h.taxThb)} · {t.colYoc} {formatPct(h.yieldOnCostPct, { dp: 2 })}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </SectionCard>
          </Grid>
        </Grid>
      )}
    </>
  )
}
