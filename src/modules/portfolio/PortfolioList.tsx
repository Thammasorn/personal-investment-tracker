'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import type { Currency } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import { AllocationCard } from '@/modules/dashboard/AllocationCard'
import { archivePortfolioAction } from '@/server/portfolio/actions'
import type { PortfolioInsights } from '@/server/portfolio/insights'
import type { PortfolioCard, PortfolioListData } from '@/server/portfolio/portfolios'
import { pastel } from '@/theme/tokens'
import { DataAsOf, EmptyState, Money, PageHeader, PastelChip, PastelIcon, Pct, SectionCard, StatCard, StatusChip } from '@/ui'
import { portfolioMessages } from './messages'
import { PORTFOLIO_EMOJI, portfolioTone } from './meta'
import { PerformersCard } from './PerformersCard'
import { PortfolioFormDialog, type PortfolioFormValue } from './PortfolioFormDialog'
import { Sparkline } from './Sparkline'
import { ValueChart } from './ValueChart'
import { WatchCard } from './WatchCard'
import { iconize } from '@/ui/Glyph'

function Period({ label, pnl, pct, currency }: { label: string; pnl: number; pct: number; currency: Currency }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
        {label}
      </Typography>
      <Pct value={pct} sx={{ fontWeight: 600, fontSize: '0.875rem' }} />
      <Money value={pnl} currency={currency} sign colored compact dp={1} sx={{ display: 'block', fontSize: '0.72rem', opacity: 0.85 }} />
    </Box>
  )
}

function Card({ card, onEdit }: { card: PortfolioCard; onEdit: () => void }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const p = card.view
  const tone = portfolioTone(p)
  // USD portfolios show USD; the account totals at the top stay in THB
  const n = p.native
  const ccy = n?.currency ?? 'THB'
  return (
    <Paper
      variant="outlined"
      sx={{
        position: 'relative',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        transition: 'box-shadow .15s, border-color .15s',
        '&:hover': { boxShadow: 'var(--pt-shadow)', borderColor: pastel[tone].main },
      }}
    >
      <Box
        component={Link}
        href={routes.portfolio(p.id)}
        aria-label={p.name}
        sx={{ position: 'absolute', inset: 0, borderRadius: 'inherit', zIndex: 1 }}
      />
      <Stack spacing={1.5} sx={{ p: 2.25, flex: 1 }}>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
          <PastelIcon tone={tone}>{PORTFOLIO_EMOJI[p.type]}</PastelIcon>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="h6" component="h2" noWrap>
              {p.name}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {[p.institution, card.accountLast4 ? `•••• ${card.accountLast4}` : null].filter(Boolean).join(' · ') || t.portfolioType[p.type]}
            </Typography>
          </Box>
          <Tooltip title={t.edit}>
            <IconButton size="small" onClick={onEdit} aria-label={t.edit} sx={{ position: 'relative', zIndex: 2, mt: -0.5, mr: -0.75 }}>
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>

        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
          <PastelChip tone={tone}>{t.portfolioType[p.type]}</PastelChip>
          <StatusChip status={card.status} locale={locale} />
          {p.currency === 'USD' && <PastelChip tone="grey">USD</PastelChip>}
        </Stack>

        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary">
              {t.value}
            </Typography>
            <Money value={n ? n.value : p.valueThb} currency={ccy} component="div" sx={{ fontSize: '1.4rem', fontWeight: 700, lineHeight: 1.25 }} />
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
              <Money value={n ? n.unrealized : p.unrealizedThb} currency={ccy} sign colored sx={{ fontSize: '0.85rem', fontWeight: 600 }} />
              <Pct value={n ? n.unrealizedPct : p.unrealizedPct} sx={{ fontSize: '0.8rem' }} />
            </Stack>
            {n && (
              <Typography variant="caption" color="text.secondary" component="div" className="tnum">
                ≈ <Money value={p.valueThb} dp={0} />
              </Typography>
            )}
          </Box>
          <Sparkline data={card.spark} width={104} height={44} label={t.last90} />
        </Stack>

        <Box sx={{ flex: 1 }} />
        <Stack direction="row" spacing={2} sx={{ pt: 1.25, borderTop: '1px solid var(--pt-border)', justifyContent: 'space-between' }}>
          <Period label={t.latestMove} pnl={n ? n.lastMove.pnl : p.lastMove.pnlThb} pct={n ? n.lastMove.pct : p.lastMove.pct} currency={ccy} />
          <Period label={t.mtd} pnl={n ? n.mtd.pnl : p.mtd.pnlThb} pct={n ? n.mtd.pct : p.mtd.pct} currency={ccy} />
          <Period label={t.ytd} pnl={n ? n.ytd.pnl : p.ytd.pnlThb} pct={n ? n.ytd.pct : p.ytd.pct} currency={ccy} />
        </Stack>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
          <Typography variant="caption" color="text.secondary" noWrap>
            {p.hasTransactions ? t.holdingsCount(p.holdings.length) : t.noHoldingsYet}
            {card.goalName ? iconize(` · ${card.goalName}`) : ''}
          </Typography>
          {p.holdings.some((h) => h.stale) && <DataAsOf date={p.priceAsOf} locale={locale} stale />}
        </Stack>
      </Stack>
    </Paper>
  )
}

/** /portfolios — totals, one card per portfolio (PORT-01, G1) and the overview of all the money together. */
export function PortfolioList({ data, insights }: { data: PortfolioListData; insights: PortfolioInsights }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  // first run: the empty dashboard and onboarding link straight to "create a portfolio"
  const fromLink = useSearchParams().get('new') === '1'
  const [creating, setCreating] = useState(false)
  const closeCreate = () => {
    setCreating(false)
    if (fromLink) window.history.replaceState(null, '', routes.portfolios())
  }
  const [editing, setEditing] = useState<PortfolioFormValue | null>(null)
  const { valuation: v, cards } = data
  // nothing booked anywhere yet → there is no history, mix or ranking to show
  const hasMoney = insights.trend.points.length > 0

  const edit = (card: PortfolioCard) => {
    const p = card.view
    const row = data.rows[p.id]
    setEditing({
      id: p.id,
      type: p.type,
      name: p.name,
      institution: p.institution,
      accountLast4: row?.accountLast4 ?? null,
      currency: p.currency,
      trackCash: p.trackCash,
      goalLabel: card.goalName,
      benchmarkSymbol: p.benchmarkSymbol,
      color: p.color,
      hasTransactions: p.hasTransactions,
    })
  }

  const restore = async (id: string) => {
    const res = await archivePortfolioAction({ id, archived: false })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.restored)
  }

  const createButton = (
    <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setCreating(true)} data-testid="new-portfolio">
      {t.newPortfolio}
    </Button>
  )

  return (
    <>
      <PageHeader
        title={t.listTitle}
        subtitle={t.listSubtitle}
        actions={
          cards.length > 0 ? (
            <>
              <Button component={Link} href={routes.importCsv()} variant="outlined" color="inherit" startIcon={<UploadFileOutlinedIcon />}>
                {t.importCsv}
              </Button>
              {createButton}
            </>
          ) : undefined
        }
      />

      {cards.length === 0 ? (
        <SectionCard>
          <EmptyState icon="🌱" title={t.emptyTitle} description={t.emptyDesc} action={createButton} />
        </SectionCard>
      ) : (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid size={{ xs: 12, lg: 3 }}>
              <StatCard
                label={t.totalValue}
                tone="accent"
                icon="💼"
                value={<Money value={v.total.valueThb} />}
                footer={
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                    <span>
                      {t.cost} <Money value={v.total.costThb} dp={0} />
                    </span>
                    <DataAsOf date={v.priceAsOf} locale={locale} stale={v.staleHoldings.length > 0} />
                  </Stack>
                }
              />
            </Grid>
            <Grid size={{ xs: 6, lg: 2.25 }}>
              <StatCard
                label={t.unrealizedShort}
                value={<Money value={v.total.unrealizedThb} sign colored compact={Math.abs(v.total.unrealizedThb) >= 1e7} dp={0} />}
                footer={<Pct value={v.total.unrealizedPct} />}
              />
            </Grid>
            <Grid size={{ xs: 6, lg: 2.25 }}>
              <StatCard
                label={t.latestMove}
                value={<Pct value={v.total.lastMove.pct} />}
                footer={
                  <>
                    <Money value={v.total.lastMove.pnlThb} sign colored dp={0} />
                    {v.total.lastMove.date ? ` · ${formatDate(v.total.lastMove.date, locale, 'dayMonth')}` : ''}
                  </>
                }
              />
            </Grid>
            <Grid size={{ xs: 6, lg: 2.25 }}>
              <StatCard label={t.mtd} value={<Pct value={v.total.mtd.pct} />} footer={<Money value={v.total.mtd.pnlThb} sign colored dp={0} />} />
            </Grid>
            <Grid size={{ xs: 6, lg: 2.25 }}>
              <StatCard label={t.ytd} value={<Pct value={v.total.ytd.pct} />} footer={<Money value={v.total.ytd.pnlThb} sign colored dp={0} />} />
            </Grid>
          </Grid>

          {/* on a phone the portfolios come first (they are the way in); on a desktop the charts sit above them */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {hasMoney && (
              <Box sx={{ order: { xs: 2, md: 1 } }}>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, md: 8 }}>
                    <ValueChart
                      title={t.trendTitle}
                      series={insights.trend.points}
                      breakdown={{ parts: insights.trend.parts, values: insights.trend.partValues }}
                      today={insights.today}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, md: 4 }}>
                    <AllocationCard view={insights.allocation} title={t.allocationAll} direction={{ xs: 'column', sm: 'row', md: 'column' }} />
                  </Grid>
                </Grid>
              </Box>
            )}

            <Box sx={{ order: { xs: 1, md: 2 } }}>
              <Grid container spacing={2}>
                {cards.map((card) => (
                  <Grid key={card.view.id} size={{ xs: 12, sm: 6, lg: 4 }}>
                    <Card card={card} onEdit={() => edit(card)} />
                  </Grid>
                ))}
              </Grid>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5, textAlign: 'right' }} className="tnum">
                {t.usdThb(formatNumber(v.usdThb, 4))}
                {v.usdThbDate ? ` · ${formatDate(v.usdThbDate, locale, 'short')}` : ''}
              </Typography>
            </Box>

            {hasMoney && (
              <Box sx={{ order: 3 }}>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, md: insights.watch ? 7 : 12 }}>
                    <PerformersCard performers={insights.performers} priceAsOf={insights.priceAsOf} />
                  </Grid>
                  {insights.watch && (
                    <Grid size={{ xs: 12, md: 5 }}>
                      <WatchCard watch={insights.watch} />
                    </Grid>
                  )}
                </Grid>
              </Box>
            )}
          </Box>
        </>
      )}

      {data.archived.length > 0 && (
        <SectionCard title={t.archivedTitle} subtitle={t.archivedHint} sx={{ mt: 3 }} dense>
          <Stack divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
            {data.archived.map((a) => (
              <Stack key={a.id} direction="row" spacing={1.5} sx={{ px: 2.5, py: 1.25, alignItems: 'center' }}>
                <PastelIcon tone="grey" size={32}>
                  {PORTFOLIO_EMOJI[a.type]}
                </PastelIcon>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                    {a.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                    {[t.portfolioType[a.type], a.institution].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                <Button size="small" onClick={() => restore(a.id)}>
                  {t.restore}
                </Button>
              </Stack>
            ))}
          </Stack>
        </SectionCard>
      )}

      <PortfolioFormDialog open={creating || fromLink} onClose={closeCreate} goals={data.goals} />
      <PortfolioFormDialog open={!!editing} onClose={() => setEditing(null)} initial={editing} goals={data.goals} />
    </>
  )
}
