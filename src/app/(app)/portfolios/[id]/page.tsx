import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { notFound } from 'next/navigation'
import { getLocale, getT } from '@/i18n/server'
import { formatDate, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import { AllocationCard } from '@/modules/dashboard/AllocationCard'
import PolicySummaryCard from '@/modules/goals/PolicySummaryCard'
import PortfolioGoalsCard from '@/modules/goals/PortfolioGoalsCard'
import RelatedNotes from '@/modules/notes/RelatedNotes'
import { portfolioMessages } from '@/modules/portfolio/messages'
import { PORTFOLIO_EMOJI, portfolioTone } from '@/modules/portfolio/meta'
import { PortfolioActions, PortfolioTabs } from '@/modules/portfolio/PortfolioDetail'
import { ValueChart } from '@/modules/portfolio/ValueChart'
import { getLatestActions } from '@/server/ai/research'
import { buildAllocationView } from '@/server/dashboard/allocation'
import { getPortfolioDetailData } from '@/server/portfolio/portfolios'
import { getPortfolioIncome, getQuickAddData, listPendingTransactions, listTransactions } from '@/server/portfolio/transactions'
import { requireUser } from '@/server/session'
import { DataAsOf, Money, PageHeader, PastelChip, PastelIcon, Pct, SectionCard, StatCard, StatusChip, LinkButton } from '@/ui'
import { iconize } from '@/ui/Glyph'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Portfolio detail: headline numbers, value history, allocation, holdings (PORT-04/05), transactions, dividends. */
export default async function PortfolioPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const data = await getPortfolioDetailData(user.id, id)
  if (!data) notFound()
  const [t, locale, txPage, pending, income, quick, aiActions] = await Promise.all([
    getT(portfolioMessages),
    getLocale(),
    // the whole ledger (up to 500 rows), so the tab's search / sort covers every transaction, not just the latest
    listTransactions(user.id, { portfolioId: id, status: 'CONFIRMED' }, { pageSize: 500 }),
    listPendingTransactions(user.id, id),
    getPortfolioIncome(user.id, id),
    getQuickAddData(user.id),
    getLatestActions(user.id, data.view.holdings.map((h) => h.instrumentId)),
  ])
  const { view: p, valuation } = data
  const tone = portfolioTone(p)
  // USD portfolios are shown in USD; the THB view (incl. the FX effect) gets its own card
  const n = p.native
  const ccy = n?.currency ?? 'THB'
  const priceEffect = p.holdings.reduce((a, h) => a + h.priceEffectThb, 0)
  const fxEffect = p.holdings.reduce((a, h) => a + h.fxEffectThb, 0)
  // what the portfolio is made of, in its own currency: by asset type and by single name (cash is its own slice)
  const allocation = buildAllocationView(
    { portfolios: [n ? { ...p, cashThb: p.cash, holdings: p.holdings.map((h) => ({ ...h, valueThb: h.valueNative })) } : p] },
    ['assetClass', 'holding'],
  )
  const assetClasses = allocation.modes[0]!.all.length
  const lastMove = n ? { ...n.lastMove, pnlThb: n.lastMove.pnl } : p.lastMove
  const mtd = n ? { ...n.mtd, pnlThb: n.mtd.pnl } : p.mtd
  const ytd = n ? { ...n.ytd, pnlThb: n.ytd.pnl } : p.ytd
  const thbItems = n
    ? ([
        [t.thbValue, <Money key="v" value={p.valueThb} />, <span key="r">{t.usdThb(formatNumber(valuation.usdThb, 2))}</span>],
        [
          t.thbPnl,
          <span key="u">
            <Money value={p.unrealizedThb} sign colored /> <Pct value={p.unrealizedPct} sx={{ fontSize: '0.85rem' }} />
          </span>,
          <span key="s">
            {t.priceEffect} <Money value={priceEffect} sign colored dp={0} /> · {t.fxEffect} <Money value={fxEffect} sign colored dp={0} />
          </span>,
        ],
        [t.thbCost, <Money key="c" value={p.costThb} />, null],
        [t.thbRealizedDiv, <Money key="d" value={p.realizedThb + p.dividendsNetThb + p.interestNetThb} sign colored />, null],
      ] as const)
    : []

  return (
    <>
      <LinkButton
        href={routes.portfolios()}
        size="small"
        color="inherit"
        startIcon={<ArrowBackOutlinedIcon sx={{ fontSize: 16 }} />}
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
            <span>{iconize([p.institution, data.accountLast4 ? `•••• ${data.accountLast4}` : null, data.goalLabel].filter(Boolean).join(' · '))}</span>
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
              goalLabel: data.goalLabel,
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
            value={<Money value={n ? n.value : p.valueThb} currency={ccy} />}
            footer={
              <Stack spacing={0.25}>
                {n && (
                  <span className="tnum">
                    ≈ <Money value={p.valueThb} dp={0} /> · {t.usdThb(formatNumber(valuation.usdThb, 2))}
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
                <Money value={n ? n.unrealized : p.unrealizedThb} currency={ccy} sign colored />{' '}
                <Pct value={n ? n.unrealizedPct : p.unrealizedPct} sx={{ fontSize: '0.9rem', fontWeight: 600 }} />
              </>
            }
            footer={
              <span>
                {t.cost} <Money value={n ? n.cost : p.costThb} currency={ccy} dp={0} />
              </span>
            }
          />
        </Grid>
        <Grid size={{ xs: 4, sm: 4, lg: 1.6 }}>
          <StatCard
            label={t.latestMove}
            value={<Pct value={lastMove.pct} sx={{ fontSize: { xs: '1.15rem', sm: 'inherit' } }} />}
            footer={
              <>
                <Money value={lastMove.pnlThb} currency={ccy} sign colored dp={0} />
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                  {lastMove.date ? ` · ${formatDate(lastMove.date, locale, 'dayMonth')}` : ''}
                </Box>
              </>
            }
          />
        </Grid>
        <Grid size={{ xs: 4, sm: 4, lg: 1.6 }}>
          <StatCard label={t.mtd} value={<Pct value={mtd.pct} sx={{ fontSize: { xs: '1.15rem', sm: 'inherit' } }} />} footer={<Money value={mtd.pnlThb} currency={ccy} sign colored dp={0} />} />
        </Grid>
        <Grid size={{ xs: 4, sm: 4, lg: 1.6 }}>
          <StatCard label={t.ytd} value={<Pct value={ytd.pct} sx={{ fontSize: { xs: '1.15rem', sm: 'inherit' } }} />} footer={<Money value={ytd.pnlThb} currency={ccy} sign colored dp={0} />} />
        </Grid>
      </Grid>

      {n && (
        <SectionCard title={t.thbViewTitle} subtitle={t.thbViewHelp} sx={{ mb: 2 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 2 }}>
            {thbItems.map(([label, value, help]) => (
              <Box key={label} sx={{ minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {label}
                </Typography>
                <Typography variant="subtitle1" component="div" sx={{ fontWeight: 700 }}>
                  {value}
                </Typography>
                {help && (
                  <Typography variant="caption" color="text.secondary" component="div" className="tnum">
                    {help}
                  </Typography>
                )}
              </Box>
            ))}
          </Box>
        </SectionCard>
      )}

      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, md: 8 }}>
          <ValueChart series={data.series} today={valuation.today} currency={data.seriesCurrency} />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Stack spacing={2} sx={{ height: '100%' }}>
            {/* one asset type only (a pure stock portfolio) → the names are the interesting split */}
            <AllocationCard
              view={allocation}
              title={t.allocation}
              currency={ccy}
              defaultMode={assetClasses > 1 ? 'assetClass' : 'holding'}
              direction={{ xs: 'column', sm: 'row', md: 'column' }}
            />
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
              <StatCard label={t.realized} value={<Money value={n ? n.realized : p.realizedThb} currency={ccy} sign colored dp={0} sx={{ fontSize: '1.05rem' }} />} />
              <StatCard
                label={t.dividendsReceived}
                value={<Money value={n ? n.dividendsNet + n.interestNet : p.dividendsNetThb + p.interestNetThb} currency={ccy} dp={0} sx={{ fontSize: '1.05rem' }} />}
                footer={
                  (n?.drawdownPct ?? p.drawdownPct) < 0 ? (
                    <Typography variant="caption" title={t.drawdownHelp}>
                      {t.drawdown} <Pct value={n?.drawdownPct ?? p.drawdownPct} dp={1} />
                    </Typography>
                  ) : undefined
                }
              />
            </Box>
          </Stack>
        </Grid>
      </Grid>

      {/* a bucket's portfolio has its goal on the bucket — no split card (GOAL-08) */}
      {data.bucketBacked ? (
        <Box sx={{ mb: 2 }}>
          <PolicySummaryCard portfolioId={p.id} />
        </Box>
      ) : (
        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid size={{ xs: 12, md: 7 }}>
            <PolicySummaryCard portfolioId={p.id} />
          </Grid>
          <Grid size={{ xs: 12, md: 5 }}>
            <PortfolioGoalsCard portfolioId={p.id} />
          </Grid>
        </Grid>
      )}

      <PortfolioTabs
        portfolio={p}
        transactions={txPage.rows}
        transactionTotal={txPage.total}
        pending={pending}
        income={income}
        portfolios={quick.portfolios}
        holdings={quick.holdings}
        today={valuation.today}
        aiActions={Object.fromEntries([...aiActions].map(([id, a]) => [id, { action: a.action, changed: a.changed }]))}
      />

      <Box sx={{ mt: 2 }}>
        <RelatedNotes entityType="PORTFOLIO" entityId={p.id} />
      </Box>
    </>
  )
}
