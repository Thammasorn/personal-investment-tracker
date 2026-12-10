import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import { notFound } from 'next/navigation'
import { getLocale, getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { AiAnalysisCard } from '@/modules/ai/AiAnalysisCard'
import AskAiCard from '@/modules/ai/AskAiCard'
import RelatedNotes from '@/modules/notes/RelatedNotes'
import { CompanyCalendarCard } from '@/modules/portfolio/CompanyCalendarCard'
import { FundFactsCard } from '@/modules/portfolio/FundFactsCard'
import { InstrumentActions, InstrumentBody } from '@/modules/portfolio/InstrumentDetail'
import { portfolioMessages } from '@/modules/portfolio/messages'
import BuyPlanCard from '@/modules/watch/BuyPlanCard'
import { FollowButton } from '@/modules/watch/FollowButton'
import LensCard from '@/modules/ideas/LensCard'
import ThesisCard from '@/modules/watch/ThesisCard'
import { getInstrumentAnalysis } from '@/server/ai/research'
import { getInstrumentPageData } from '@/server/portfolio/instrument'
import { getQuickAddData } from '@/server/portfolio/transactions'
import { requireUser } from '@/server/session'
import { getFollow } from '@/server/watch'
import { DataAsOf, PageHeader, PastelChip, PastelIcon, LinkButton } from '@/ui'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return { title: 'หลักทรัพย์' }
  const user = await requireUser()
  const data = await getInstrumentPageData(user.id, id)
  return { title: data?.instrument.symbol ?? 'หลักทรัพย์' }
}

/** Instrument / holding page: price + trades, positions across portfolios, open lots, dividends, AI analysis (AI-15), thesis, notes. */
export default async function InstrumentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const [data, quick, t, locale, analysis, follow] = await Promise.all([
    getInstrumentPageData(user.id, id),
    getQuickAddData(user.id),
    getT(portfolioMessages),
    getLocale(),
    getInstrumentAnalysis(user.id, id),
    getFollow(user.id, id),
  ])
  if (!data) notFound()
  const ins = data.instrument
  const back = data.holdings[0] ? routes.portfolio(data.holdings[0].portfolioId) : routes.portfolios()

  return (
    <>
      <LinkButton
        href={back}
        size="small"
        color="inherit"
        startIcon={<ArrowBackOutlinedIcon sx={{ fontSize: 16 }} />}
        sx={{ mb: 1, ml: -1, color: 'text.secondary', fontWeight: 500 }}
      >
        {data.holdings[0]?.portfolioName ?? t.listTitle}
      </LinkButton>
      <PageHeader
        icon={
          <PastelIcon tone="sky" size={44}>
            {ins.symbol.slice(0, 2)}
          </PastelIcon>
        }
        title={ins.symbol}
        subtitle={
          <Stack direction="row" spacing={0.75} component="span" sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5, mt: 0.25 }}>
            <PastelChip tone="sky">{t.insMarket[ins.market]}</PastelChip>
            {ins.fundType && <PastelChip tone="lilac">{ins.fundType}</PastelChip>}
            {ins.taxEligible && <PastelChip tone="mint">{t.insTaxEligible}</PastelChip>}
            {ins.manualPrice && <PastelChip tone="butter">{t.insManualBadge}</PastelChip>}
            <span>{ins.name}</span>
          </Stack>
        }
        actions={
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1, alignItems: 'center' }}>
            <FollowButton instrumentId={ins.id} symbol={ins.symbol} following={!!follow} />
            <InstrumentActions data={data} portfolios={quick.portfolios} holdings={quick.holdings} />
          </Stack>
        }
      />
      <Box sx={{ mb: 2, mt: -1 }}>
        <DataAsOf date={data.priceDate} locale={locale} stale={data.stale} />
      </Box>

      <InstrumentBody data={data} />

      <Grid container spacing={2}>
        <Grid size={{ xs: 12 }}>
          <AiAnalysisCard instrumentId={ins.id} symbol={ins.symbol} data={analysis} />
        </Grid>
        <Grid size={{ xs: 12 }}>
          <AskAiCard scope="INSTRUMENT" scopeId={ins.id} />
        </Grid>
        <Grid size={{ xs: 12 }}>
          <ThesisCard instrumentId={ins.id} />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Stack spacing={2}>
            <BuyPlanCard instrumentId={ins.id} />
            <LensCard instrumentId={ins.id} />
          </Stack>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Stack spacing={2}>
            <CompanyCalendarCard instrument={ins} />
            <FundFactsCard instrument={ins} />
            <RelatedNotes entityType="INSTRUMENT" entityId={ins.id} />
          </Stack>
        </Grid>
      </Grid>
    </>
  )
}
