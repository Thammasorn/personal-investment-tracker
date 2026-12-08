'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import { useSearchParams } from 'next/navigation'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { ConcentrationView, HealthReport } from '@/server/watch/health'
import type { ThesisView } from '@/server/watch/thesis'
import type { WatchItemView } from '@/server/watch/watchlist'
import { pastel } from '@/theme/tokens'
import { PageHeader } from '@/ui/Cards'
import { DataAsOf } from '@/ui/Notices'
import { ConcentrationTab } from './ConcentrationTab'
import { HealthTab } from './HealthTab'
import type { AiViewData } from '@/modules/ai/ResearchChips'
import { HygieneTab } from './HygieneTab'
import { watchMessages } from './messages'
import { ThesisTab } from './ThesisTab'
import { WatchlistTab } from './WatchlistTab'

export const WATCH_TABS = ['health', 'hygiene', 'thesis', 'watchlist', 'concentration'] as const
export type WatchTab = (typeof WATCH_TABS)[number]

function Badge({ n, tone }: { n: number; tone: 'coral' | 'butter' | 'mint' }) {
  if (n <= 0) return null
  return (
    <Box
      component="span"
      className="tnum"
      sx={{ minWidth: 20, px: 0.75, borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, lineHeight: '20px', textAlign: 'center', bgcolor: pastel[tone].bg, color: pastel[tone].fg }}
    >
      {n}
    </Box>
  )
}

/** /watch — WATCH-01…05 in tabs (`?tab=`); switching tabs stays on the client. */
export function WatchView({
  health,
  aiViews,
  theses,
  watchlist,
  concentration,
}: {
  health: HealthReport
  /** WATCH-03: Claude's latest view per flagged instrument id */
  aiViews: Record<string, AiViewData>
  theses: ThesisView[]
  watchlist: WatchItemView[]
  concentration: ConcentrationView
}) {
  const t = useT(watchMessages)
  const locale = useLocale()
  const params = useSearchParams()
  const raw = params.get('tab')
  const tab: WatchTab = WATCH_TABS.includes(raw as WatchTab) ? (raw as WatchTab) : 'health'
  const badges: Record<WatchTab, React.ReactNode> = {
    health: <Badge n={health.counts.WEAK} tone="coral" />,
    hygiene: <Badge n={health.flagCount} tone="butter" />,
    thesis: <Badge n={theses.filter((v) => v.reviewDue || !v.thesis).length} tone="butter" />,
    watchlist: <Badge n={watchlist.filter((w) => w.hit).length} tone="mint" />,
    concentration: null,
  }
  const asOf = tab === 'concentration' ? concentration.priceAsOf : health.priceAsOf

  return (
    <Box data-testid="watch">
      <PageHeader title={t.title} subtitle={t.subtitle} actions={<DataAsOf date={asOf} locale={locale} />} />
      <Tabs
        value={tab}
        onChange={(_e, v: WatchTab) => {
          const pf = v === 'concentration' ? (concentration.scope.portfolioId ?? undefined) : undefined
          window.history.replaceState(null, '', routes.watchTab(v, pf))
        }}
        variant="scrollable"
        scrollButtons={false}
        sx={{ mb: 2.5, borderBottom: '1px solid var(--pt-border)' }}
      >
        {WATCH_TABS.map((k) => (
          <Tab
            key={k}
            value={k}
            data-testid={`watch-tab-${k}`}
            label={
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <span>{t.tabs[k]}</span>
                {badges[k]}
              </Stack>
            }
          />
        ))}
      </Tabs>
      {tab === 'health' && <HealthTab report={health} />}
      {tab === 'hygiene' && <HygieneTab report={health} aiViews={aiViews} />}
      {tab === 'thesis' && <ThesisTab theses={theses} />}
      {tab === 'watchlist' && <WatchlistTab items={watchlist} />}
      {tab === 'concentration' && <ConcentrationTab data={concentration} />}
    </Box>
  )
}
