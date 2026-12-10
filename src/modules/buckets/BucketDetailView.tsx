'use client'
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import MoreVertOutlinedIcon from '@mui/icons-material/MoreVertOutlined'
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { archiveBucketAction, restoreBucketAction } from '@/server/buckets/actions'
import { syncTaxBucketAction } from '@/server/tax/actions'
import type { BucketDetail } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { Money, PageHeader, PastelChip, PastelIcon, SectionCard, StatusChip, useConfirm } from '@/ui'
import { BucketFormDialog, bucketFormFrom } from './BucketFormDialog'
import { ConfirmContributionDialog } from './ConfirmContributionDialog'
import { DividendCalendarCard } from './DividendCalendarCard'
import { GlideCard } from './GlideCard'
import { baht0, defaultIcon, dueIn, purposeTone, rungRange, statusOf } from './helpers'
import { LadderCard } from './LadderCard'
import { LinksCard } from './LinksCard'
import { bucketMessages } from './messages'
import { MoneyLocationCard } from './MoneyLocationCard'
import { PayDialog } from './PayDialog'
import { PlanCard } from './PlanCard'
import { RecentCard } from './RecentCard'
import { TimelineChart } from './TimelineChart'
import { YearSummaryCard } from './YearSummaryCard'

type DialogKind = 'confirm' | 'pay' | 'edit' | null

function Fact({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'bad' | 'good' }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
        {label}
      </Typography>
      <Typography component="div" sx={{ fontWeight: 700, fontSize: '1.05rem', lineHeight: 1.4 }}>
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" component="div" sx={{ color: tone === 'bad' ? pastel.coral.fg : tone === 'good' ? pastel.mint.fg : 'text.secondary', fontWeight: tone ? 600 : 400 }}>
          {hint}
        </Typography>
      )}
    </Box>
  )
}

/** /buckets/[id] — how much is there, is it enough, where should the money go, what could go wrong. */
export function BucketDetailView({
  detail,
  initialDialog = null,
  notes,
  askAi,
}: {
  detail: BucketDetail
  initialDialog?: DialogKind
  notes?: ReactNode
  /** AI-18: the "ถาม AI เรื่องนี้" card of this bucket (a server component) */
  askAi?: ReactNode
}) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const [dialog, setDialog] = useState<DialogKind>(initialDialog)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const b = detail.summary
  const st = statusOf(t, b)
  const tone = purposeTone(b.purpose)
  const glideActive = detail.glide.severity !== 'NONE'
  const taxPlan = detail.taxPlan?.plan ?? null
  const [syncing, setSyncing] = useState(false)
  const syncTax = async () => {
    if (!detail.taxPlan) return
    setSyncing(true)
    const res = await syncTaxBucketAction({ taxYear: detail.taxPlan.year, bucketId: b.id })
    setSyncing(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.taxSynced)
    router.refresh()
  }

  const archive = async () => {
    setMenu(null)
    if (!(await confirm({ title: t.archiveTitle, message: t.archiveBody, confirmLabel: t.archive }))) return
    const res = await archiveBucketAction({ id: b.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(res.data.portfolioKept ? t.archivedKeptToast : t.archivedToast)
    router.push(routes.buckets())
  }
  const restore = async () => {
    const res = await restoreBucketAction({ id: b.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.restored)
    router.refresh()
  }

  return (
    <>
      <Button component={Link} href={routes.buckets()} size="small" color="inherit" startIcon={<ArrowBackOutlinedIcon />} sx={{ mb: 1, color: 'text.secondary' }} className="no-print">
        {t.back}
      </Button>
      <PageHeader
        icon={
          <PastelIcon tone={tone} size={48}>
            {b.icon ?? defaultIcon(b.purpose)}
          </PastelIcon>
        }
        title={b.name}
        subtitle={[b.accountName, b.recurrence === 'YEARLY' ? t.yearly : t.oneOff].filter(Boolean).join(' · ')}
        actions={
          b.archived ? (
            <Button variant="outlined" onClick={restore}>
              {t.restore}
            </Button>
          ) : (
            <>
              <Button variant="contained" startIcon={<CheckOutlinedIcon />} onClick={() => setDialog('confirm')}>
                {b.contributionOverdue ? t.confirmDepositThisMonth : t.confirmDeposit}
              </Button>
              <Button variant="outlined" startIcon={<PaymentsOutlinedIcon />} onClick={() => setDialog('pay')}>
                {t.markPaid}
              </Button>
              <IconButton aria-label={t.edit} onClick={(e) => setMenu(e.currentTarget)}>
                <MoreVertOutlinedIcon />
              </IconButton>
            </>
          )
        }
      />
      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem
          onClick={() => {
            setMenu(null)
            setDialog('edit')
          }}
        >
          {t.edit}
        </MenuItem>
        {b.portfolioId && (
          <MenuItem component={Link} href={routes.transactions({ portfolioId: b.portfolioId })}>
            {t.recordTrade}
          </MenuItem>
        )}
        {b.portfolioId && (
          <MenuItem component={Link} href={routes.portfolio(b.portfolioId)}>
            {t.viewPortfolio}
          </MenuItem>
        )}
        <MenuItem onClick={archive}>{t.archive}</MenuItem>
      </Menu>

      <Grid container spacing={2}>
        {(b.archived || detail.portfolioMissing) && (
          <Grid size={12}>
            <SectionCard tone="butter">
              <Typography variant="body2">{b.archived ? t.archivedBanner : t.portfolioMissing}</Typography>
            </SectionCard>
          </Grid>
        )}

        {/* how much is there · is it enough */}
        <Grid size={{ xs: 12, lg: glideActive ? 7 : 12 }}>
          <SectionCard sx={{ height: '100%' }}>
            <Stack spacing={2.5}>
              <Box>
                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 1 }}>
                  <Typography variant="caption" color="text.secondary">
                    {t.balance}
                  </Typography>
                  <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                    <StatusChip status={st.status} label={st.label} />
                    <PastelChip tone={b.rung.maxRiskyPct > 0 ? 'peach' : 'sky'}>
                      {t.rungBadge(rungRange(t, b.rung))} · {b.rung.maxRiskyPct > 0 ? t.rungRiskyUpTo(b.rung.maxRiskyPct) : t.rungSafeOnly}
                    </PastelChip>
                  </Stack>
                </Stack>
                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <Money value={b.balance} dp={0} sx={{ fontSize: { xs: '2rem', md: '2.4rem' }, fontWeight: 700, lineHeight: 1.2 }} />
                  <Typography color="text.secondary" component="span">
                    {t.of} <Money value={b.targetAmount} dp={0} />
                  </Typography>
                </Stack>
                <LinearProgress
                  variant="determinate"
                  value={Math.min(100, b.progressPct)}
                  sx={{ mt: 1.25, height: 10, borderRadius: 999, bgcolor: pastel[tone].bg, '& .MuiLinearProgress-bar': { bgcolor: pastel[tone].main, borderRadius: 999 } }}
                />
              </Box>
              {/* one verdict: the projection on the due date (SINK-02) — "vs schedule" lives under the timeline */}
              <Box>
                <Typography variant="h6" component="p" sx={{ fontWeight: 700, color: b.onTrack ? 'var(--pt-gain)' : 'var(--pt-loss)' }} data-private>
                  {b.onTrack
                    ? b.projectedSurplus >= 1
                      ? t.verdictEnoughSpare(baht0(b.projectedAtDue), baht0(b.projectedSurplus))
                      : t.verdictEnough(baht0(b.projectedAtDue))
                    : t.verdictShort(baht0(b.projectedShortfall))}
                </Typography>
                {!b.onTrack && (
                  <Typography variant="body2" color="text.secondary" data-private>
                    {b.remainingContributions > 0 ? t.shortFix(baht0(b.extraPerContribution), b.remainingContributions) : t.shortFixNoTransfers}
                  </Typography>
                )}
              </Box>
              {taxPlan && taxPlan.linkedHere && taxPlan.remaining > 0 && (
                taxPlan.inSync ? (
                  <Typography variant="caption" color="text.secondary">
                    {t.taxFollows(detail.taxPlan!.year, formatDate(taxPlan.endDate, locale))}
                  </Typography>
                ) : (
                  <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-grey-bg)' }}>
                    <Typography variant="body2" sx={{ mb: 1 }} data-private>
                      {t.taxOutOfSync(detail.taxPlan!.year, baht0(taxPlan.remaining), baht0(b.targetAmount))}
                    </Typography>
                    {!b.archived && (
                      <Button size="small" variant="contained" onClick={syncTax} loading={syncing}>
                        {t.taxSync}
                      </Button>
                    )}
                  </Box>
                )
              )}
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: glideActive ? '1fr 1fr 1fr' : 'repeat(3, 1fr)' } }}>
                <Fact label={t.due} value={formatDate(b.dueDate, locale)} hint={dueIn(t, b)} tone={b.overdue ? 'bad' : undefined} />
                <Fact
                  label={t.fMonthly}
                  value={b.monthlyContribution > 0 ? <Money value={b.monthlyContribution} dp={0} /> : '–'}
                  hint={b.monthlyContribution > 0 ? `${t.monthlyLine(b.contributionDay)} · ${t.remainingTransfers(b.remainingContributions)}` : t.noMonthly}
                />
                <Fact label={t.projected} value={<Money value={b.projectedAtDue} dp={0} />} hint={t.projectedHint} />
              </Box>
            </Stack>
          </SectionCard>
        </Grid>

        {/* what could go wrong — shown beside the hero only when something has to move */}
        {glideActive && (
          <Grid size={{ xs: 12, lg: 5 }}>
            <GlideCard glide={detail.glide} summary={b} shockPct={detail.shockPct} />
          </Grid>
        )}

        {/* where should the money go */}
        <Grid size={{ xs: 12, lg: 7 }}>
          <PlanCard planIdle={detail.planIdle} planNext={detail.planNext} nextDate={b.nextContributionDate} />
        </Grid>
        <Grid size={{ xs: 12, lg: 5 }}>
          <MoneyLocationCard summary={b} holdings={detail.holdings} />
        </Grid>

        <Grid size={{ xs: 12, lg: 7 }}>
          <SectionCard title={t.timelineTitle} subtitle={t.timelineSub} sx={{ height: '100%' }}>
            <TimelineChart points={detail.timeline} target={b.targetAmount} />
            <Typography variant="caption" color="text.secondary" component="p" data-private>
              {t.scheduleNow(baht0(b.expectedNow), Math.abs(b.gapNow) < 1 ? t.onPlan : b.gapNow > 0 ? t.aheadBy(baht0(b.gapNow)) : t.behindBy(baht0(-b.gapNow)))}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t.projectedHint}
            </Typography>
          </SectionCard>
        </Grid>
        <Grid size={{ xs: 12, lg: 5 }}>
          <LadderCard bucketId={b.id} ladder={detail.ladder} activeIndex={b.rung.index} isDefault={detail.ladderIsDefault} />
        </Grid>

        {!glideActive && (
          <Grid size={{ xs: 12, lg: 6 }}>
            <GlideCard glide={detail.glide} summary={b} shockPct={detail.shockPct} />
          </Grid>
        )}
        <Grid size={{ xs: 12, lg: 6 }}>
          <LinksCard detail={detail} onEditLinks={() => setDialog('edit')} />
        </Grid>
        <Grid size={{ xs: 12, lg: 6 }}>
          <YearSummaryCard years={detail.years} />
        </Grid>
        <Grid size={{ xs: 12, lg: 6 }}>
          <RecentCard rows={detail.recent} portfolioId={b.portfolioId} />
        </Grid>
        <Grid size={{ xs: 12, lg: glideActive ? 6 : 12 }}>
          <DividendCalendarCard dividends={detail.dividends} whtPct={detail.whtPct} />
        </Grid>
        {askAi && <Grid size={12}>{askAi}</Grid>}
        {notes && <Grid size={12}>{notes}</Grid>}
      </Grid>

      {dialog === 'confirm' && <ConfirmContributionDialog open onClose={() => setDialog(null)} bucket={b} />}
      {dialog === 'pay' && <PayDialog open onClose={() => setDialog(null)} bucket={b} />}
      {dialog === 'edit' && (
        <BucketFormDialog
          open
          onClose={() => setDialog(null)}
          initial={bucketFormFrom(b, { startDate: detail.startDate, baselineRatePct: detail.baselineRatePct })}
          goalOptions={detail.goalOptions}
        />
      )}
    </>
  )
}
