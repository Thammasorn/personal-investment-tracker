import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { Suspense, type ReactNode } from 'react'
import { getLocale, getT } from '@/i18n/server'
import { formatDate, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import AiCard from '@/modules/ai/DashboardCard'
import BucketsCard from '@/modules/buckets/DashboardCard'
import { AllocationCard } from '@/modules/dashboard/AllocationCard'
import { EmptyDashboard } from '@/modules/dashboard/EmptyDashboard'
import { GettingStartedCard } from '@/modules/dashboard/GettingStartedCard'
import { HeroCard } from '@/modules/dashboard/HeroCard'
import { dashboardMessages } from '@/modules/dashboard/messages'
import { MoversCard, PortfolioGrid, TodoCard, UpcomingCard } from '@/modules/dashboard/Sections'
import { SlotBoundary } from '@/modules/dashboard/SlotBoundary'
import { START_HIDDEN_COOKIE } from '@/modules/dashboard/start-cookie'
import GoalsCard from '@/modules/goals/DashboardCard'
import NotesCard from '@/modules/notes/DashboardCard'
import { InstallHint } from '@/modules/settings/InstallHint'
import TaxCard from '@/modules/tax/DashboardCard'
import BuyPlansCard from '@/modules/watch/DashboardCard'
import { hhmmBkk } from '@/server/alerts/prefs'
import { getSettings } from '@/server/core/settings'
import { UPCOMING_DAYS, getDashboard } from '@/server/dashboard'
import { getStartChecklist } from '@/server/dashboard/start'
import { requireUser } from '@/server/session'
import { PastelChip } from '@/ui/Chips'
import { DataAsOf } from '@/ui/Notices'
import { Glyph } from '@/ui/Glyph'

export const dynamic = 'force-dynamic'

function Slot({ name, children }: { name: string; children: ReactNode }) {
  return (
    <SlotBoundary name={name}>
      <Suspense fallback={null}>{children}</Suspense>
    </SlotBoundary>
  )
}

/** Daily dashboard (Flow A): how much do I have, what changed, is every portfolio OK, what must I do today. */
export default async function DashboardPage() {
  const user = await requireUser()
  const settings = await getSettings(user.id)
  if (!settings.onboardingDone) redirect(routes.onboarding())

  const [data, t, locale, start, jar] = await Promise.all([getDashboard(user.id), getT(dashboardMessages), getLocale(), getStartChecklist(user.id), cookies()])
  const showStart = !start.complete && !jar.get(START_HIDDEN_COOKIE)

  const hour = Number(hhmmBkk(new Date()).slice(0, 2))
  const greet = hour < 5 ? t.greeting.night : hour < 12 ? t.greeting.morning : hour < 17 ? t.greeting.afternoon : hour < 22 ? t.greeting.evening : t.greeting.night
  const stale = data.staleSymbols.length

  return (
    <Stack spacing={{ xs: 2, md: 2.5 }} data-testid="dashboard">
      {/* 1 — greeting, date, data freshness (MKT-07) */}
      <Box>
        <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.5rem', md: '1.875rem' }, lineHeight: 1.25 }}>
          {t.hello(greet, user.name)}
        </Typography>
        <Stack direction="row" sx={{ mt: 0.75, alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5 }}>
          <Typography variant="body1" color="text.secondary">
            {formatDate(data.today, locale, 'long')}
          </Typography>
          {data.hasHoldings && <DataAsOf date={data.priceAsOf} locale={locale} stale={stale > 0} />}
          {stale > 0 && (
            <Tooltip title={t.stalePricesHint(data.staleSymbols.slice(0, 6).join(', '))} enterTouchDelay={0}>
              <span>
                <PastelChip tone="butter"><Glyph icon="⏱️" /> {t.stalePrices(stale)}</PastelChip>
              </span>
            </Tooltip>
          )}
          {data.hasHoldings && (
            <Typography variant="caption" color="text.secondary" className="tnum" sx={{ display: { xs: 'none', sm: 'inline' } }}>
              {t.usdThb(formatNumber(data.usdThb, 2))}
            </Typography>
          )}
        </Stack>
      </Box>

      {/* iPhone Safari only: how to add the app to the Home Screen (D-02) */}
      <InstallHint />

      {!data.hasPortfolios ? (
        <EmptyDashboard />
      ) : (
        <>
          {/* first weeks only: what is still worth setting up */}
          {showStart && <GettingStartedCard checklist={start} />}

          {/* 2 + 3 — net worth (DASH-01) and today's to-dos (DASH-03) */}
          <Grid container spacing={{ xs: 2, md: 2.5 }}>
            <Grid size={{ xs: 12, md: 7, lg: 8 }}>
              <HeroCard total={data.total} chart={data.chart} today={data.today} />
            </Grid>
            <Grid size={{ xs: 12, md: 5, lg: 4 }}>
              <TodoCard actions={data.actions} />
            </Grid>
          </Grid>

          {/* 4 — one card per portfolio with its traffic light (DASH-02, BR-05) */}
          <PortfolioGrid portfolios={data.portfolios} />

          {/* 5 · 6 · 7 — movers, upcoming, allocation */}
          <Grid container spacing={{ xs: 2, md: 2.5 }}>
            <Grid size={{ xs: 12, md: 6, lg: 4 }}>
              <MoversCard movers={data.movers} />
            </Grid>
            <Grid size={{ xs: 12, md: 6, lg: 4 }}>
              <UpcomingCard events={data.upcoming} days={UPCOMING_DAYS} />
            </Grid>
            <Grid size={{ xs: 12, md: 12, lg: 4 }}>
              <AllocationCard allocation={data.allocation} totalThb={data.total.valueThb} />
            </Grid>
          </Grid>

          {/* 8 — summary cards owned by the other modules (render nothing until they have something to say) */}
          <Box
            data-testid="dashboard-slots"
            sx={{
              display: 'grid',
              gap: { xs: 2, md: 2.5 },
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' },
              '&:empty': { display: 'none' },
            }}
          >
            <Slot name="buckets">
              <BucketsCard userId={user.id} />
            </Slot>
            <Slot name="tax">
              <TaxCard userId={user.id} />
            </Slot>
            <Slot name="goals">
              <GoalsCard userId={user.id} />
            </Slot>
            <Slot name="buy-plans">
              <BuyPlansCard userId={user.id} />
            </Slot>
            <Slot name="ai">
              <AiCard userId={user.id} />
            </Slot>
            <Slot name="notes">
              <NotesCard userId={user.id} />
            </Slot>
          </Box>
        </>
      )}
    </Stack>
  )
}
