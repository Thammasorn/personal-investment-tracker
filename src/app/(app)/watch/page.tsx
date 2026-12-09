import { getAiViewsFor, getLatestActions } from '@/server/ai'
import { getValuation } from '@/server/core/valuation'
import { getConcentration, getHealthReport, listFollows, listTheses, listWatchlist } from '@/server/watch'
import { requireUser } from '@/server/session'
import { WatchView } from '@/modules/watch/WatchView'

export const dynamic = 'force-dynamic'

/** Stock watch (WATCH-01…05): health · following · hygiene · thesis · watchlist · concentration (`?tab=`, `&pf=`). */
export default async function WatchPage({ searchParams }: { searchParams: Promise<{ pf?: string }> }) {
  const user = await requireUser()
  const { pf } = await searchParams
  const valuation = await getValuation(user.id)
  const [health, theses, watchlist, follows, concentration] = await Promise.all([
    getHealthReport(user.id, valuation),
    listTheses(user.id, valuation),
    listWatchlist(user.id, valuation),
    listFollows(user.id, valuation),
    getConcentration(user.id, pf ?? null, valuation),
  ])
  // WATCH-03: the rule only flags — show Claude's latest call next to each flagged holding
  const flagged = health.hygiene.flatMap((h) => h.flags.flatMap((f) => f.instrumentIds.map((instrumentId, i) => ({ instrumentId, symbol: f.symbols[i] ?? '' }))))
  const followed = follows.map((f) => ({ instrumentId: f.instrumentId, symbol: f.symbol }))
  const [views, actions] = await Promise.all([
    getAiViewsFor(user.id, [...new Map([...flagged, ...followed].map((x) => [x.instrumentId, x])).values()]),
    // health table: the same advice chip as the holdings table of a portfolio, one click from the research
    getLatestActions(user.id, [...new Set(health.rows.map((r) => r.instrumentId))]),
  ])
  const aiViews = Object.fromEntries(views)
  const aiActions = Object.fromEntries([...actions].map(([id, a]) => [id, a.action]))
  return <WatchView health={health} aiViews={aiViews} aiActions={aiActions} theses={theses} watchlist={watchlist} follows={follows} concentration={concentration} />
}
