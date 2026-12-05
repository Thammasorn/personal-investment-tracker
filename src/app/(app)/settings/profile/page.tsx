import { todayBkk, yearOf } from '@/domain/dates'
import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { ProfileForm } from '@/modules/settings/ProfileForm'
import { getProfile } from '@/server/settings'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'โปรไฟล์ & การแสดงผล' }

/** ACC-05, SET-04, D-12, D-13, BR-02 */
export default async function ProfilePage() {
  const user = await requireUser()
  const [t, profile] = await Promise.all([getT(settingsMessages), getProfile(user.id)])
  return (
    <>
      <PageHeader title={t.sections.profile.title} subtitle={t.sections.profile.description} />
      <ProfileForm
        // remount when the saved values change so the form never shows stale state after a refresh
        key={`${profile.name}|${profile.birthYear}|${profile.locale}|${profile.costMethod}`}
        initial={{ name: profile.name, email: profile.email, locale: profile.locale, costMethod: profile.costMethod, birthYear: profile.birthYear }}
        currentYear={yearOf(todayBkk())}
      />
    </>
  )
}
