import { getValuation } from '@/server/core/valuation'
import { getConcentration, getHealthReport, listTheses, listWatchlist } from '@/server/watch'
import { requireUser } from '@/server/session'
import { WatchView } from '@/modules/watch/WatchView'

export const dynamic = 'force-dynamic'

/** Stock watch (WATCH-01…05): health · hygiene · thesis · watchlist · concentration (`?tab=`, `&pf=`). */
export default async function WatchPage({ searchParams }: { searchParams: Promise<{ pf?: string }> }) {
  const user = await requireUser()
  const { pf } = await searchParams
  const valuation = await getValuation(user.id)
  const [health, theses, watchlist, concentration] = await Promise.all([
    getHealthReport(user.id, valuation),
    listTheses(user.id, valuation),
    listWatchlist(user.id, valuation),
    getConcentration(user.id, pf ?? null, valuation),
  ])
  return <WatchView health={health} theses={theses} watchlist={watchlist} concentration={concentration} />
}
