import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { RiskPanel } from '@/modules/settings/RiskPanel'
import { listRiskAssessments } from '@/server/settings'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'ระดับความเสี่ยง' }

/** ACC-03 */
export default async function RiskPage() {
  const user = await requireUser()
  const [t, history] = await Promise.all([getT(settingsMessages), listRiskAssessments(user.id)])
  return (
    <>
      <PageHeader title={t.sections.risk.title} subtitle={t.sections.risk.description} />
      <RiskPanel history={history.map((h) => ({ id: h.id, score: h.score, level: h.level, createdAt: h.createdAt.toISOString() }))} />
    </>
  )
}
