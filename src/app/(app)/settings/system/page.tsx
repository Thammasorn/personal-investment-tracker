import AccountBalanceRoundedIcon from '@mui/icons-material/AccountBalanceRounded'
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded'
import CurrencyExchangeRoundedIcon from '@mui/icons-material/CurrencyExchangeRounded'
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded'
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import QueryStatsRoundedIcon from '@mui/icons-material/QueryStatsRounded'
import SavingsRoundedIcon from '@mui/icons-material/SavingsRounded'
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded'
import ShowChartRoundedIcon from '@mui/icons-material/ShowChartRounded'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import { todayBkk } from '@/domain/dates'
import type { Locale, Market } from '@/domain/enums'
import { getLocale, getT } from '@/i18n/server'
import { lastJobRuns } from '@/jobs/run'
import { formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import { LinkButton } from '@/ui/LinkButton'
import {
  STALE_AFTER_DAYS,
  getDataSourceStatus,
  getFxStatus,
  getPriceFreshness,
  type PriceFreshness,
} from '@/server/market/status'
import { requireUser } from '@/server/session'
import { pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, PageHeader, PastelChip, PastelIcon, SectionCard, StatCard } from '@/ui'
import { ManualEntry } from './ManualEntry'
import { systemMessages, type SystemMessages } from './messages'
import { RefreshNowButton } from './RefreshNowButton'

export const dynamic = 'force-dynamic'

const MARKET_TONE: Record<Market, PastelName> = {
  US: 'sky',
  SET: 'mint',
  MAI: 'mint',
  TH_FUND: 'peach',
  CASH: 'grey',
  INDEX: 'lilac',
}
const SOURCE_TONE: Record<string, PastelName> = {
  yahoo: 'lilac',
  finnomena: 'peach',
  sec: 'sky',
  manual: 'grey',
  mock: 'butter',
  synthetic: 'butter',
}

type JobRun = Awaited<ReturnType<typeof lastJobRuns>>[number]

function sourceLabel(t: SystemMessages, source: string | null): string {
  if (!source) return '–'
  return (t.source as Record<string, string>)[source] ?? source
}

function StatusChip({ row, t }: { row: PriceFreshness; t: SystemMessages }) {
  if (!row.marketPriced) return <PastelChip tone="grey">{t.statusManual}</PastelChip>
  if (row.lastDate === null) return <PastelChip tone="coral">{t.statusNoPrice}</PastelChip>
  if (row.stale) return <PastelChip tone="coral">{t.statusStale(row.ageDays ?? 0)}</PastelChip>
  return <PastelChip tone="mint">{t.statusFresh}</PastelChip>
}

/** "5 ธ.ค. 22:15" — day, month and time in Bangkok; short enough for a stat tile. */
function shortDateTime(d: Date, locale: Locale): string {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
  return `${formatDate(d, locale, 'dayMonth')} ${time}`
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** One plain sentence about what a job run did, from its recorded stats. */
function jobSummary(run: JobRun, t: SystemMessages): { text: string; warning?: string } {
  if (run.ok === false) return { text: run.message ?? t.jobFailed }
  const s = (run.stats ?? {}) as Record<string, unknown>
  switch (run.job) {
    case 'prices': {
      const failed = Array.isArray(s.failed) ? (s.failed as { symbol?: string }[]) : []
      const symbols = failed
        .slice(0, 4)
        .map((f) => f.symbol ?? '?')
        .join(', ')
      const warnings = [
        failed.length > 0
          ? t.jobPricesFailed(failed.length, symbols + (failed.length > 4 ? '…' : ''))
          : null,
        s.fxError ? t.jobFxError : null,
      ].filter(Boolean)
      return {
        text: t.jobPrices(num(s.pricesWritten), num(s.instruments)),
        warning: warnings.join(' · ') || undefined,
      }
    }
    case 'snapshots':
      return { text: t.jobSnapshots(num(s.rows)) }
    case 'dividends': {
      const failed = Array.isArray(s.failed) ? s.failed.length : 0
      return {
        text: t.jobDividends(num(s.written)),
        warning: failed > 0 ? t.jobPricesFailed(failed, '…') : undefined,
      }
    }
    case 'rules':
      return { text: t.jobRules(num(s.users)) }
    default:
      return { text: '' }
  }
}

function SourceRow({
  icon,
  tone,
  name,
  what,
  badge,
}: {
  icon: ReactNode
  tone: PastelName
  name: string
  what: ReactNode
  badge?: ReactNode
}) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <PastelIcon tone={tone} size={36}>
        {icon}
      </PastelIcon>
      <Box sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {name}
          </Typography>
          {badge}
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {what}
        </Typography>
      </Box>
    </Stack>
  )
}

export default async function SystemSettingsPage() {
  await requireUser()
  const [t, locale] = await Promise.all([getT(systemMessages), getLocale()])
  const today = todayBkk()
  const [freshness, fx, runs] = await Promise.all([
    getPriceFreshness(today),
    getFxStatus(today),
    lastJobRuns(40),
  ])
  const sources = getDataSourceStatus()

  const auto = freshness.filter((r) => r.marketPriced)
  const manualCount = freshness.length - auto.length
  const stale = auto.filter((r) => r.stale)
  const lastPriceRun = runs.find((r) => r.job === 'prices')
  // the pipeline logs three rows per run — show the latest few of each kind, newest first
  const shownRuns = runs.slice(0, 9)
  const price = (r: PriceFreshness) =>
    r.lastClose === null
      ? '–'
      : `${r.currency === 'USD' ? '$' : '฿'}${formatNumber(r.lastClose, r.market === 'TH_FUND' ? 4 : 2)}`

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} actions={<RefreshNowButton />} />

      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            tone="lavender"
            icon={<ShowChartRoundedIcon />}
            label={t.statTracked}
            value={freshness.length}
            footer={t.statTrackedFooter(auto.length, manualCount)}
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            tone={stale.length > 0 ? 'coral' : 'mint'}
            icon={stale.length > 0 ? <ErrorOutlineRoundedIcon /> : <CheckCircleRoundedIcon />}
            label={t.statStale}
            value={
              <>
                {stale.length}{' '}
                <Typography component="span" variant="body2" color="text.secondary">
                  {t.unitItems}
                </Typography>
              </>
            }
            footer={stale.length > 0 ? t.statStaleSome(STALE_AFTER_DAYS) : t.statStaleNone}
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            tone="sky"
            icon={<CurrencyExchangeRoundedIcon />}
            label={t.statFx}
            value={fx.rate === null ? '–' : formatNumber(fx.rate, 4)}
            footer={
              fx.date ? (
                <Box
                  component="span"
                  sx={fx.stale ? { color: pastel.coral.fg } : undefined}
                  title={formatDate(fx.date, locale, 'long')}
                >
                  {t.asOfShort(formatDate(fx.date, locale))}
                </Box>
              ) : (
                t.statFxNone
              )
            }
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            tone={lastPriceRun?.ok === false ? 'coral' : 'butter'}
            icon={<ScheduleRoundedIcon />}
            label={t.statLastRun}
            value={
              <Typography
                component="span"
                sx={{ fontSize: '1.05rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                title={lastPriceRun ? formatDateTime(lastPriceRun.startedAt, locale) : undefined}
              >
                {lastPriceRun ? shortDateTime(lastPriceRun.startedAt, locale) : t.statLastRunNever}
              </Typography>
            }
            footer={
              lastPriceRun
                ? lastPriceRun.ok === false
                  ? t.statLastRunFailed
                  : lastPriceRun.ok
                    ? t.statLastRunOk
                    : t.jobRunning
                : undefined
            }
          />
        </Grid>

        <Grid size={12}>
          <SectionCard title={t.freshnessTitle} subtitle={t.freshnessSubtitle} dense>
            {freshness.length === 0 ? (
              <EmptyState
                compact
                icon="📈"
                title={t.freshnessEmptyTitle}
                description={t.freshnessEmptyBody}
                action={
                  <LinkButton href={routes.portfolios()} variant="outlined">
                    {t.freshnessEmptyCta}
                  </LinkButton>
                }
              />
            ) : (
              <>
                {/* phones: stacked rows */}
                <Box
                  sx={{ display: { xs: 'block', sm: 'none' }, maxHeight: 432, overflowY: 'auto' }}
                  data-testid="freshness-list"
                >
                  {freshness.map((r) => (
                    <Stack
                      key={r.instrumentId}
                      direction="row"
                      spacing={1.5}
                      sx={{
                        px: 2.5,
                        py: 1.25,
                        borderTop: 1,
                        borderColor: 'divider',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                          <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                            {r.symbol}
                          </Typography>
                          <PastelChip tone={MARKET_TONE[r.market]}>{t.market[r.market]}</PastelChip>
                        </Stack>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          noWrap
                          sx={{ display: 'block' }}
                        >
                          {r.lastDate
                            ? `${formatDate(r.lastDate, locale)} · ${sourceLabel(t, r.source)}`
                            : t.noPriceYet}
                        </Typography>
                      </Box>
                      <Stack spacing={0.5} sx={{ alignItems: 'flex-end', flexShrink: 0 }}>
                        <Typography variant="body2" className="tnum" sx={{ fontWeight: 600 }}>
                          {price(r)}
                        </Typography>
                        <StatusChip row={r} t={t} />
                      </Stack>
                    </Stack>
                  ))}
                </Box>

                {/* tablet / desktop: table */}
                <TableContainer
                  sx={{ display: { xs: 'none', sm: 'block' }, maxHeight: 520 }}
                  data-testid="freshness-table"
                >
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ pl: 2.5 }}>{t.colSymbol}</TableCell>
                        <TableCell>{t.colMarket}</TableCell>
                        <TableCell align="right">{t.colLastPrice}</TableCell>
                        <TableCell>{t.colLastDate}</TableCell>
                        <TableCell>{t.colSource}</TableCell>
                        <TableCell sx={{ pr: 2.5 }}>{t.colStatus}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {freshness.map((r) => (
                        <TableRow
                          key={r.instrumentId}
                          hover
                          sx={{ '&:last-child td': { borderBottom: 0 } }}
                        >
                          <TableCell sx={{ pl: 2.5, maxWidth: 260 }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {r.symbol}
                            </Typography>
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              noWrap
                              sx={{ display: 'block' }}
                            >
                              {r.name}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <PastelChip tone={MARKET_TONE[r.market]}>
                              {t.market[r.market]}
                            </PastelChip>
                          </TableCell>
                          <TableCell align="right" className="tnum" sx={{ whiteSpace: 'nowrap' }}>
                            {price(r)}
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            {r.lastDate ? formatDate(r.lastDate, locale) : '–'}
                          </TableCell>
                          <TableCell>
                            {r.source ? (
                              <PastelChip tone={SOURCE_TONE[r.source] ?? 'grey'}>
                                {sourceLabel(t, r.source)}
                              </PastelChip>
                            ) : (
                              '–'
                            )}
                          </TableCell>
                          <TableCell sx={{ pr: 2.5 }}>
                            <StatusChip row={r} t={t} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </>
            )}
          </SectionCard>
        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>
          <Stack spacing={2}>
            <SectionCard title={t.manualTitle} subtitle={t.manualSubtitle}>
              <ManualEntry
                today={today}
                fx={{ rate: fx.rate, date: fx.date }}
                options={freshness.map((r) => ({
                  id: r.instrumentId,
                  symbol: r.symbol,
                  name: r.name,
                  market: r.market,
                  currency: r.currency,
                  lastClose: r.lastClose,
                  lastDate: r.lastDate,
                  stale: r.stale,
                }))}
              />
            </SectionCard>
            <SectionCard title={t.scheduleTitle} subtitle={t.scheduleSubtitle}>
              <Stack spacing={0.5}>
                {t.schedule.map((line) => {
                  const [time, ...rest] = line.split(' ')
                  return (
                    <Stack key={line} direction="row" spacing={1.5} sx={{ alignItems: 'baseline' }}>
                      <Typography
                        variant="body2"
                        className="tnum"
                        sx={{ fontWeight: 600, minWidth: 44 }}
                      >
                        {time}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {rest.join(' ')}
                      </Typography>
                    </Stack>
                  )
                })}
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', pt: 1 }}
                >
                  {t.scheduleNote}
                </Typography>
              </Stack>
            </SectionCard>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>
          <SectionCard
            title={t.sourcesTitle}
            subtitle={t.sourcesSubtitle}
            action={
              <PastelChip tone={sources.mode === 'live' ? 'mint' : 'butter'}>
                {sources.mode === 'live' ? t.modeLive : t.modeMock}
              </PastelChip>
            }
            sx={{ height: '100%' }}
          >
            <Stack spacing={2}>
              {sources.mode === 'mock' && (
                <Typography
                  variant="body2"
                  sx={{
                    p: 1.5,
                    borderRadius: 3,
                    bgcolor: pastel.butter.bg,
                    color: pastel.butter.fg,
                  }}
                >
                  {t.modeMockHint}
                </Typography>
              )}
              <SourceRow
                icon={<QueryStatsRoundedIcon />}
                tone="lilac"
                name={t.sourceYahooName}
                what={t.sourceYahooWhat}
              />
              <SourceRow
                icon={<SavingsRoundedIcon />}
                tone="peach"
                name={t.sourceFinnomenaName}
                what={t.sourceFinnomenaWhat}
              />
              <SourceRow
                icon={<AccountBalanceRoundedIcon />}
                tone="sky"
                name={t.sourceSecName}
                what={sources.sec.enabled ? t.sourceSecWhat : `${t.sourceSecWhat} — ${t.secOffHint}`}
                badge={
                  <PastelChip tone={sources.sec.enabled ? 'mint' : 'grey'}>{sources.sec.enabled ? t.secOn : t.secOff}</PastelChip>
                }
              />
              <SourceRow
                icon={<EditNoteRoundedIcon />}
                tone="grey"
                name={t.sourceManualName}
                what={t.sourceManualWhat}
              />

              <Stack
                direction="row"
                spacing={1}
                role="note"
                data-testid="data-source-notice"
                sx={{
                  p: 1.5,
                  borderRadius: 3,
                  bgcolor: pastel.butter.bg,
                  color: pastel.butter.fg,
                  alignItems: 'flex-start',
                }}
              >
                <InfoOutlinedIcon sx={{ fontSize: 18, mt: '2px' }} />
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {t.noticeTitle}
                  </Typography>
                  <Typography variant="caption" sx={{ display: 'block', lineHeight: 1.6 }}>
                    {t.noticeBody}
                  </Typography>
                </Box>
              </Stack>

              {sources.fundList.loadedAt && (
                <Typography variant="caption" color="text.secondary">
                  {t.fundListLoaded(
                    sources.fundList.funds,
                    formatDateTime(sources.fundList.loadedAt, locale),
                  )}
                </Typography>
              )}
            </Stack>
          </SectionCard>
        </Grid>

        <Grid size={12}>
          <SectionCard title={t.jobsTitle} subtitle={t.jobsSubtitle} dense>
            {shownRuns.length === 0 ? (
              <EmptyState
                compact
                icon="⏱️"
                title={t.jobsEmptyTitle}
                description={t.jobsEmptyBody}
              />
            ) : (
              <Box data-testid="job-runs">
                {shownRuns.map((run) => {
                  const summary = jobSummary(run, t)
                  const seconds = run.finishedAt
                    ? ((run.finishedAt.getTime() - run.startedAt.getTime()) / 1000).toFixed(1)
                    : null
                  return (
                    <Stack
                      key={run.id}
                      direction="row"
                      spacing={1.5}
                      sx={{
                        px: 2.5,
                        py: 1.25,
                        borderTop: 1,
                        borderColor: 'divider',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {(t.job as Record<string, string>)[run.job] ?? run.job}
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          className="tnum"
                          sx={{ display: 'block' }}
                        >
                          {formatDateTime(run.startedAt, locale)}
                          {seconds ? ` · ${t.jobDuration(seconds)}` : ''}
                          {summary.text ? ` · ${summary.text}` : ''}
                        </Typography>
                        {summary.warning && (
                          <Typography
                            variant="caption"
                            sx={{ display: 'block', color: pastel.coral.fg }}
                          >
                            {summary.warning}
                          </Typography>
                        )}
                      </Box>
                      <Box sx={{ flexShrink: 0 }}>
                        {run.ok === null ? (
                          <PastelChip tone="sky">{t.jobRunning}</PastelChip>
                        ) : run.ok ? (
                          <PastelChip tone="mint">{t.jobOk}</PastelChip>
                        ) : (
                          <PastelChip tone="coral">{t.jobFailed}</PastelChip>
                        )}
                      </Box>
                    </Stack>
                  )
                })}
              </Box>
            )}
          </SectionCard>
        </Grid>
      </Grid>
    </>
  )
}
