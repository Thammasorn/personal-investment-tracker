import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { ThresholdsForm } from '@/modules/settings/ThresholdsForm'
import { getSettings } from '@/server/core/settings'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'เกณฑ์เตือนเริ่มต้น' }

/** SET-04 */
export default async function ThresholdsPage() {
  const user = await requireUser()
  const [t, settings] = await Promise.all([getT(settingsMessages), getSettings(user.id)])
  return (
    <>
      <PageHeader title={t.sections.thresholds.title} subtitle={t.sections.thresholds.description} />
      <ThresholdsForm initial={settings.resolvedThresholds} />
    </>
  )
}
