import { JournalView } from '@/modules/review/JournalView'
import { JOURNAL_KINDS, MOODS, listJournalView, type JournalFilters } from '@/server/review/journal'
import { journalInstruments, journalPortfolios } from '@/server/review/lookups'
import { requireUser } from '@/server/session'

type SP = { kind?: string | string[]; mood?: string | string[]; instrumentId?: string | string[]; show?: string | string[] }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** REV-04: decision journal timeline (filters via `?kind=&mood=&instrumentId=`; `?show=all` adds the app-written entries). */
export default async function JournalPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser()
  const sp = await searchParams
  const kind = one(sp.kind)
  const mood = one(sp.mood)
  const instrumentId = one(sp.instrumentId)
  const filters: JournalFilters = {
    kind: kind && (JOURNAL_KINDS as readonly string[]).includes(kind) ? kind : undefined,
    mood: mood && (MOODS as readonly string[]).includes(mood) ? mood : undefined,
    instrumentId: instrumentId && UUID.test(instrumentId) ? instrumentId : undefined,
    show: one(sp.show) === 'all' ? 'all' : undefined,
  }
  const [entries, instruments, portfolios] = await Promise.all([
    listJournalView(user.id, filters),
    journalInstruments(user.id),
    journalPortfolios(user.id),
  ])
  return <JournalView entries={entries} filters={filters} instruments={instruments} portfolios={portfolios} />
}
