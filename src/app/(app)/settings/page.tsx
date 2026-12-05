import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { SettingsHub } from '@/modules/settings/SettingsHub'
import { getProfile } from '@/server/settings'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'ตั้งค่า' }

export default async function SettingsPage() {
  const user = await requireUser()
  const [t, profile] = await Promise.all([getT(settingsMessages), getProfile(user.id)])
  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <SettingsHub
        summary={{ name: profile.name, email: profile.email, locale: profile.locale, costMethod: profile.costMethod, riskLevel: profile.riskLevel }}
      />
    </>
  )
}
