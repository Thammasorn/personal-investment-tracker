import { headers } from 'next/headers'
import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { SecurityPanel } from '@/modules/settings/SecurityPanel'
import { auth } from '@/server/auth'
import { listSessionsForUser } from '@/server/settings'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'ความปลอดภัย' }

/** D-17, SET-02 */
export default async function SecurityPage() {
  const user = await requireUser()
  const current = await auth.api.getSession({ headers: await headers() })
  const [t, sessions] = await Promise.all([getT(settingsMessages), listSessionsForUser(user.id, current?.session.id ?? null)])
  return (
    <>
      <PageHeader title={t.sections.security.title} subtitle={t.sections.security.description} />
      <SecurityPanel sessions={sessions} />
    </>
  )
}
