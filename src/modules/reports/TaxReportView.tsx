import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import type { Locale } from '@/domain/enums'
import { getLocale, getT } from '@/i18n/server'
import { formatDate, formatMoney, formatNumber, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { TaxReport } from '@/server/reports/tax'
import { EmptyState, LinkButton, Money, PageHeader, PastelChip, SectionCard, StatCard } from '@/ui'
import { reportsMessages } from './messages'
import { PrintButton } from './PrintButton'
import { YearSelect } from './YearSelect'

const LOT_TONE: Record<string, 'mint' | 'butter' | 'peach' | 'grey'> = {
  SELLABLE: 'mint',
  LOCKED: 'butter',
  NEEDS_BIRTH_YEAR: 'peach',
  NO_CONFIG: 'grey',
}

/** RPT-03: printable year-end tax-saving summary (Save as PDF from the print dialog, §16). */
export async function TaxReportView({ report }: { report: TaxReport }) {
  const t = await getT(reportsMessages)
  const locale: Locale = await getLocale()
  const { year } = report

  return (
    <Box className="rpt-print">
      <PageHeader
        title={t.taxTitle}
        subtitle={t.taxSubtitle(year)}
        actions={
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <YearSelect year={year} years={report.years} target="tax" />
            <PrintButton />
          </Stack>
        }
      />

      {!report.available ? (
        <SectionCard>
          <EmptyState icon="🧾" title={t.taxUnavailable} />
        </SectionCard>
      ) : (
        <Stack spacing={2}>
          {!report.hasConfig && <Alert severity="warning">{t.taxNoConfig(year)}</Alert>}
          {report.hasConfig && !report.verified && <Alert severity="info">{t.taxUnverified}</Alert>}
          {report.hasConfig && !report.hasProfile && (
            <Alert
              severity="info"
              action={
                <LinkButton href={routes.tax(year)} size="small" className="no-print">
                  {t.openPlanner}
                </LinkButton>
              }
            >
              {t.taxNoProfile}
            </Alert>
          )}

          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <StatCard label={t.boughtTotal} value={<Money value={report.boughtTotal} dp={0} />} tone="lavender" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <StatCard
                label={t.savedSoFar}
                value={<Money value={report.savedSoFar} dp={0} />}
                footer={report.marginalRatePct ? t.marginal(formatPct(report.marginalRatePct, { dp: 0 })) : undefined}
                tone="mint"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <StatCard
                label={t.estTax}
                value={<Money value={report.estimatedTax} dp={0} />}
                footer={report.hasProfile ? t.estTaxLine(formatMoney(report.taxWithoutFunds, { dp: 0 })) : undefined}
                tone="peach"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <StatCard
                label={t.roomLeft}
                value={<Money value={report.totalRoom} dp={0} />}
                footer={report.totalSaving > 0 ? t.roomLine(formatMoney(report.totalSaving, { dp: 0 })) : undefined}
                tone="sky"
              />
            </Grid>
          </Grid>

          <SectionCard title={t.byTypeTitle}>
            {report.groups.length === 0 ? (
              <EmptyState
                compact
                icon="🧺"
                title={t.noPurchases(year)}
                action={
                  <LinkButton href={routes.tax(year)} variant="outlined" className="no-print">
                    {t.openPlanner}
                  </LinkButton>
                }
              />
            ) : (
              <Stack spacing={2.5}>
                {report.groups.map((g) => (
                  <Box key={g.fundType}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 1, mb: 0.5 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <PastelChip tone="lavender">{g.fundType}</PastelChip>
                        <Typography variant="subtitle2">{g.label}</Typography>
                      </Stack>
                      <Money value={g.total} dp={0} sx={{ fontWeight: 700 }} />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" component="div" data-private sx={{ mb: 1 }}>
                      {g.cap !== null ? t.capLine(formatMoney(g.cap, { dp: 0 }), formatMoney(g.room, { dp: 0 })) : t.noCap}
                      {g.saving > 0 && g.room > 0 ? ` · ${t.savingLine(formatMoney(g.saving, { dp: 0 }))}` : ''}
                    </Typography>
                    {g.purchases.length > 0 && (
                      <Box sx={{ overflowX: 'auto' }}>
                        <Table size="small" sx={{ minWidth: 520 }}>
                          <TableHead>
                            <TableRow>
                              <TableCell>{t.colDate}</TableCell>
                              <TableCell>{t.colFund}</TableCell>
                              <TableCell>{t.colPortfolio}</TableCell>
                              <TableCell align="right">{t.colUnits}</TableCell>
                              <TableCell align="right">{t.colAmount}</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {g.purchases.map((p) => (
                              <TableRow key={p.txId}>
                                <TableCell className="tnum">{formatDate(p.date, locale, 'medium')}</TableCell>
                                <TableCell>
                                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                    {p.symbol}
                                  </Typography>
                                  {p.amc && (
                                    <Typography variant="caption" color="text.secondary">
                                      {p.amc}
                                    </Typography>
                                  )}
                                </TableCell>
                                <TableCell>{p.portfolioName}</TableCell>
                                <TableCell align="right" className="tnum">
                                  {formatNumber(p.units, 4)}
                                </TableCell>
                                <TableCell align="right">
                                  <Money value={p.amountThb} />
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </Box>
                    )}
                  </Box>
                ))}
              </Stack>
            )}
          </SectionCard>

          <SectionCard title={t.lotsTitle}>
            {report.lots.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t.noLots}
              </Typography>
            ) : (
              <Box sx={{ overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 600 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t.colFund}</TableCell>
                      <TableCell>{t.colOrigin}</TableCell>
                      <TableCell align="right">{t.colUnits}</TableCell>
                      <TableCell align="right">{t.colCost}</TableCell>
                      <TableCell align="right">{t.colValue}</TableCell>
                      <TableCell>{t.colStatus}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {report.lots.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {l.symbol}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {l.fundType} · {l.portfolioName}
                          </Typography>
                        </TableCell>
                        <TableCell className="tnum">{formatDate(l.originDate, locale, 'medium')}</TableCell>
                        <TableCell align="right" className="tnum">
                          {formatNumber(l.units, 4)}
                        </TableCell>
                        <TableCell align="right">
                          <Money value={l.costThb} dp={0} />
                        </TableCell>
                        <TableCell align="right">
                          <Money value={l.valueThb} dp={0} />
                        </TableCell>
                        <TableCell>
                          <PastelChip tone={LOT_TONE[l.status] ?? 'grey'}>{t.lotStatus[l.status] ?? l.status}</PastelChip>
                          {l.status === 'LOCKED' && l.eligibleDate && (
                            <Typography variant="caption" color="text.secondary" component="div">
                              {t.unlockOn(formatDate(l.eligibleDate, locale, 'medium'))}
                            </Typography>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </SectionCard>
        </Stack>
      )}

      <Stack spacing={0.5} sx={{ mt: 2 }}>
        <Typography variant="caption" color="text.secondary">
          {t.taxDisclaimer}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {t.printedOn(formatDate(report.today, locale, 'medium'))}
        </Typography>
      </Stack>
    </Box>
  )
}
