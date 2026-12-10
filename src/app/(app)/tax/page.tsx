import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import Alert from '@mui/material/Alert'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { todayBkk } from '@/domain/dates'
import { getLocale, getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import AskAiCard from '@/modules/ai/AskAiCard'
import { ChecklistCard } from '@/modules/tax/ChecklistCard'
import { NoConfigCard, UnverifiedBanner } from '@/modules/tax/ConfigNotices'
import { FundMonitorCard } from '@/modules/tax/FundMonitorCard'
import { parseTaxYear } from '@/modules/tax/labels'
import { LotsCard } from '@/modules/tax/LotsCard'
import { taxMessages } from '@/modules/tax/messages'
import { PlanCard } from '@/modules/tax/PlanCard'
import { ProfileCard } from '@/modules/tax/ProfileCard'
import { RoomCards } from '@/modules/tax/RoomCards'
import { SummaryStats } from '@/modules/tax/SummaryStats'
import { YearSwitcher } from '@/modules/tax/YearSwitcher'
import { getAiViewsFor } from '@/server/ai'
import { getSettings } from '@/server/core/settings'
import { getValuation } from '@/server/core/valuation'
import { requireUser } from '@/server/session'
import { buildTaxPlanner } from '@/server/tax/planner'
import { getTaxFacts } from '@/server/tax/facts'
import { buildFundMonitor } from '@/server/tax/monitor'
import { DataAsOf, LinkButton, PageHeader } from '@/ui'

/** TAX-02…07 + ACC-04: the tax-saving planner for one tax year (`?year=`). */
export default async function TaxPage({ searchParams }: { searchParams: Promise<{ year?: string | string[] }> }) {
  const user = await requireUser()
  const currentYear = Number(todayBkk().slice(0, 4))
  const year = parseTaxYear((await searchParams).year, currentYear)
  const [t, locale, valuation, facts, settings] = await Promise.all([
    getT(taxMessages),
    getLocale(),
    getValuation(user.id),
    getTaxFacts(user.id),
    getSettings(user.id),
  ])
  const [view, monitor] = await Promise.all([
    buildTaxPlanner(user.id, year, { valuation, facts }),
    buildFundMonitor(user.id, valuation, settings),
  ])
  // TAX-06: the rule only flags a fund — show Claude's latest call on it (switch / hold …)
  const aiViews = Object.fromEntries(
    await getAiViewsFor(
      user.id,
      monitor.funds.filter((f) => f.signal.triggered).map((f) => ({ instrumentId: f.instrumentId, symbol: f.symbol })),
    ),
  )
  const pos = view.position
  const hasPurchases = view.purchases.some((p) => p.taxYear === year)

  const checklist = view.checklist && (
    <Grid size={12}>
      <ChecklistCard taxYear={year} season={view.season} items={view.checklist.items} hasPurchases={hasPurchases} />
    </Grid>
  )

  return (
    <>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle(year)}
        actions={
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <YearSwitcher year={year} years={view.years} currentYear={currentYear} />
            <LinkButton href={routes.taxConfig(year)} variant="outlined" startIcon={<TuneOutlinedIcon />} sx={{ whiteSpace: "nowrap", flexShrink: 0 }}>
              {t.openConfig}
            </LinkButton>
          </Stack>
        }
      />

      {view.hasConfig && !view.verified && <UnverifiedBanner year={year} />}

      <Grid container spacing={2}>
        {!view.hasConfig ? (
          <Grid size={12}>
            <NoConfigCard year={year} stay="planner" />
          </Grid>
        ) : (
          <>
            {pos && (
              <Grid size={12}>
                <SummaryStats position={pos} plan={view.plan} />
              </Grid>
            )}
            {pos && pos.unrecognisedPurchases.length > 0 && (
              <Grid size={12}>
                <Alert severity="info">{t.unrecognised(pos.unrecognisedPurchases.map((u) => u.fundType).join(', '))}</Alert>
              </Grid>
            )}
            {view.season === 'YEAR_END' && checklist}
            <Grid size={12}>
              <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                {t.roomsTitle}
              </Typography>
              <RoomCards rooms={view.rooms} />
            </Grid>
            <Grid size={{ xs: 12, md: 5 }}>
              <ProfileCard taxYear={year} profile={view.profile} position={pos} groupCapKeys={view.groupCapKeys} />
            </Grid>
            <Grid size={{ xs: 12, md: 7 }}>
              {view.plan && <PlanCard taxYear={year} plan={view.plan} rooms={view.rooms} canEdit={view.season !== 'CLOSED'} />}
            </Grid>
            {view.season !== 'YEAR_END' && checklist}
          </>
        )}
        <Grid size={12}>
          <LotsCard lots={view.lots} summary={view.lotsSummary} />
        </Grid>
        <Grid size={12}>
          <FundMonitorCard monitor={monitor} aiViews={aiViews} />
        </Grid>
        <Grid size={12}>
          <AskAiCard scope="TAX" />
        </Grid>
      </Grid>

      <Stack spacing={0.5} sx={{ mt: 2 }}>
        <DataAsOf date={valuation.priceAsOf} locale={locale} />
        <Typography variant="caption" color="text.secondary">
          {t.estimateNote}
        </Typography>
      </Stack>
    </>
  )
}
