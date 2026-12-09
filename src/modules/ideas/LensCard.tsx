import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { getInstrumentLenses } from '@/server/ideas/lenses'
import { requireUser } from '@/server/session'
import { SectionCard } from '@/ui/Cards'
import { LinkButton } from '@/ui/LinkButton'
import { LensCardBody } from './LensCardBody'
import { ideasMessages } from './messages'

/**
 * Slot (IDEA-03) shown on the instrument page: the stock or ETF through every lens that applies —
 * facts from prices and statements. Renders nothing for funds, indices and cash.
 */
export default async function LensCard({ instrumentId }: { instrumentId: string }) {
  const user = await requireUser()
  const [row, t] = await Promise.all([getInstrumentLenses(user.id, instrumentId), getT(ideasMessages)])
  if (!row || row.lenses.length === 0) return null
  return (
    <SectionCard
      title={t.lens.cardTitle}
      subtitle={t.lens.cardSubtitle}
      action={
        <LinkButton href={routes.ideas()} size="small">
          {t.title}
        </LinkButton>
      }
    >
      <LensCardBody row={row} />
    </SectionCard>
  )
}
