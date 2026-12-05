import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { notFound } from 'next/navigation'
import { getLocale, getT } from '@/i18n/server'
import { formatDate, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import PolicySummaryCard from '@/modules/goals/PolicySummaryCard'
import RelatedNotes from '@/modules/notes/RelatedNotes'
import { AllocationDonut } from '@/modules/portfolio/AllocationDonut'
import { portfolioMessages } from '@/modules/portfolio/messages'
import { PORTFOLIO_EMOJI, portfolioTone } from '@/modules/portfolio/meta'
import { PortfolioActions, PortfolioTabs } from '@/modules/portfolio/PortfolioDetail'
import { ValueChart } from '@/modules/portfolio/ValueChart'
import { getPortfolioDetailData } from '@/server/portfolio/portfolios'
import { getPortfolioIncome, getQuickAddData, listPendingTransactions, listTransactions } from '@/server/portfolio/transactions'
import { requireUser } from '@/server/session'
import { DataAsOf, Money, PageHeader, PastelChip, PastelIcon, Pct, StatCard, StatusChip, LinkButton } from '@/ui'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Portfolio detail: headline numbers, value history, allocation, holdings (PORT-04/05), transactions, dividends. */
export default async function PortfolioPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const data = await getPortfolioDetailData(user.id, id)
  if (!data) notFound()
  const [t, locale, txPage, pending, income, quick] = await Promise.all([
    getT(portfolioMessages),
    getLocale(),
    listTransactions(user.id, { portfolioId: id, status: 'CONFIRMED' }, { pageSize: 30 }),
    listPendingTransactions(user.id, id),
    getPortfolioIncome(user.id, id),
    getQuickAddData(user.id),
  ])
  const { view: p, valuation } = data
  const tone = portfolioTone(p)
  const usd = p.currency === 'USD'
  const priceEffect = p.holdings.reduce((a, h) => a + h.priceEffectThb, 0)
  const fxEffect = p.holdings.reduce((a, h) => a + h.fxEffectThb, 0)
  const slices = [
    ...p.holdings.map((h) => ({ id: h.instrumentId, label: h.symbol, valueThb: h.valueThb })),
    ...(p.trackCash && p.cashThb > 0 ? [{ id: 'cash', label: t.cash, valueThb: p.cashThb }] : []),
  ]

  return (
    <>
      <LinkButton
        href={routes.portfolios()}
        size="small"
        color="inherit"
        startIcon={<ArrowBackRoundedIcon sx={{ fontSize: 16 }} />}
        sx={{ mb: 1, ml: -1, color: 'text.secondary', fontWeight: 500 }}
      >
        {t.listTitle}
      </LinkButton>
      <PageHeader
        icon={<PastelIcon tone={tone} size={44}>{PORTFOLIO_EMOJI[p.type]}</PastelIcon>}
        title={p.name}
        subtitle={
          <Stack direction="row" spacing={0.75} component="span" sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5, mt: 0.25 }}>
            <PastelChip tone={tone}>{t.portfolioType[p.type]}</PastelChip>
            <StatusChip status={data.status} locale={locale} />
            <span>{[p.institution, data.accountLast4 ? `•••• ${data.accountLast4}` : null, data.goal ? `${data.goal.icon ?? '🎯'} ${data.goal.name}` : null].filter(Boolean).join(' · ')}</span>
          </Stack>
        }
        actions={
          <PortfolioActions
            portfolio={p}
            form={{
              id: p.id,
              type: p.type,
              name: p.name,
              institution: p.institution,
              accountLast4: data.accountLast4,
              currency: p.currency,
              trackCash: p.trackCash,
              goalId: p.goalId,
              benchmarkSymbol: p.benchmarkSymbol,
              color: p.color,
              hasTransactions: p.hasTransactions,
            }}
            goals={data.goals}
            portfolios={quick.portfolios}
            holdings={quick.holdings}
            today={valuation.today}
          />
        }
      />

      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, sm: 6, lg: 3.6 }}>
          <StatCard
            label={t.value}
            tone={tone}
            value={<Money value={p.valueThb} />}
            footer={
              <Stack spacing={0.25}>
                {usd && (
                  <span className="tnum">
                    <Money value={p.valueThb / (valuation.usdThb || 1)} currency="USD" /> · {t.usdThb(formatNumber(valuation.usdThb, 2))}
                  </span>
                )}
                <DataAsOf date={p.priceAsOf} locale={locale} stale={p.holdings.some((h) => h.stale)} />
              </Stack>
            }
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3.6 }}>
          <StatCard
            label={t.unrealized}
            value={
              <>
                <Money value={p.unrealizedThb} sign colored /> <Pct value={p.unrealizedPct} sx={{ fontSize: '0.9rem', fontWeight: 600 }} />
              </>
            }
            footer={
              usd ? (
                <span title={t.fxSplitHelp}>
                  {t.priceEffect} <Money value={priceEffect} sign colored dp={0} /> · {t.fxEffect} <Money value={fxEffect} sign colored dp={0} />
                </span>
              ) : (
                <span>
                  {t.cost} <Money value={p.costThb} dp={0} />
                </span>
              )
            }
          />
        </Grid>
        <Grid size={{ xs: 4, sm: 4, lg: 1.6 }}>
          <StatCard
            label={t.latestMove}
            value={<Pct value={p.lastMove.pct} sx={{ fontSize: { xs: '1.15rem', sm: 'inherit' } }} />}
            footer={
              <>
                <Money value={p.lastMove.pnlThb} sign colored dp={0} />
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                  {p.lastMove.date ? ` · ${formatDate(p.lastMove.date, locale, 'dayMonth')}` : ''}
                </Box>
              </>
            }
          />
        </Grid>
        <Grid size={{ xs: 4, sm: 4, lg: 1.6 }}>
          <StatCard label={t.mtd} value={<Pct value={p.mtd.pct} sx={{ fontSize: { xs: '1.15rem', sm: 'inherit' } }} />} footer={<Money value={p.mtd.pnlThb} sign colored dp={0} />} />
        </Grid>
        <Grid size={{ xs: 4, sm: 4, lg: 1.6 }}>
          <StatCard label={t.ytd} value={<Pct value={p.ytd.pct} sx={{ fontSize: { xs: '1.15rem', sm: 'inherit' } }} />} footer={<Money value={p.ytd.pnlThb} sign colored dp={0} />} />
        </Grid>
      </Grid>

      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, md: 8 }}>
          <ValueChart series={data.series} today={valuation.today} />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Stack spacing={2} sx={{ height: '100%' }}>
            <AllocationDonut slices={slices} />
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
              <StatCard label={t.realized} value={<Money value={p.realizedThb} sign colored dp={0} sx={{ fontSize: '1.05rem' }} />} />
              <StatCard
                label={t.dividendsReceived}
                value={<Money value={p.dividendsNetThb + p.interestNetThb} dp={0} sx={{ fontSize: '1.05rem' }} />}
                footer={
                  p.drawdownPct < 0 ? (
                    <Typography variant="caption" title={t.drawdownHelp}>
                      {t.drawdown} <Pct value={p.drawdownPct} dp={1} />
                    </Typography>
                  ) : undefined
                }
              />
            </Box>
          </Stack>
        </Grid>
      </Grid>

      <Box sx={{ mb: 2 }}>
        <PolicySummaryCard portfolioId={p.id} />
      </Box>

      <PortfolioTabs
        portfolio={p}
        transactions={txPage.rows}
        transactionTotal={txPage.total}
        pending={pending}
        income={income}
        portfolios={quick.portfolios}
        holdings={quick.holdings}
        today={valuation.today}
      />

      <Box sx={{ mt: 2 }}>
        <RelatedNotes entityType="PORTFOLIO" entityId={p.id} />
      </Box>
    </>
  )
}
