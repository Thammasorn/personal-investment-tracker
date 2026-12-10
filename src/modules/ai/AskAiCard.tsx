import type { AiQuestionScope } from '@/domain/enums'
import { getT } from '@/i18n/server'
import { getAskPanel } from '@/server/ai/questions'
import { requireUser } from '@/server/session'
import { SectionCard } from '@/ui'
import { AskAiPanel } from './AskAiPanel'
import { askMessages } from './ask-messages'

/**
 * AI-18 (proposed) slot — server component: "ถาม AI เรื่องนี้" for one place. Put it on any page that
 * shows AI output; `scope` (+ `scopeId` for a single instrument / portfolio / goal / bucket / report)
 * decides which facts Claude gets with the question. Notifications link to `#ask-ai`.
 */
export default async function AskAiCard({
  scope,
  scopeId = null,
  title,
  subtitle,
  disclaimer = true,
}: {
  scope: AiQuestionScope
  scopeId?: string | null
  title?: string
  subtitle?: string
  /** false where the page already shows its one `<AiDisclaimer />` */
  disclaimer?: boolean
}) {
  const user = await requireUser()
  const [t, data] = await Promise.all([getT(askMessages), getAskPanel(user.id, { type: scope, id: scopeId })])
  return (
    <SectionCard id="ask-ai" title={title ?? t.title} subtitle={subtitle ?? t.subtitle} sx={{ scrollMarginTop: 80 }}>
      <AskAiPanel initial={data} disclaimer={disclaimer} />
    </SectionCard>
  )
}
