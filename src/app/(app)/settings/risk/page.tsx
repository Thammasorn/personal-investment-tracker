import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { RiskPanel } from '@/modules/settings/RiskPanel'
import type { RiskLevel } from '@/modules/settings/riskProfile'
import { getSettings } from '@/server/core/settings'
import { listRiskAssessments } from '@/server/settings'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'ระดับความเสี่ยง' }

/** ACC-03 */
export default async function RiskPage() {
  const user = await requireUser()
  const [t, history, settings] = await Promise.all([getT(settingsMessages), listRiskAssessments(user.id), getSettings(user.id)])
  const level = settings.riskLevel && settings.riskLevel >= 1 && settings.riskLevel <= 5 ? (settings.riskLevel as RiskLevel) : null
  return (
    <>
      <PageHeader title={t.sections.risk.title} subtitle={t.sections.risk.description} />
      <RiskPanel fallbackLevel={level} history={history.map((h) => ({ id: h.id, score: h.score, level: h.level, createdAt: h.createdAt.toISOString() }))} />
    </>
  )
}
