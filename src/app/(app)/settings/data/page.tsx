import { DataPanel } from '@/modules/settings/DataPanel'
import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'ข้อมูลของคุณ' }

/** RPT-04 (entry points), SET-03 */
export default async function DataPage() {
  const user = await requireUser()
  const t = await getT(settingsMessages)
  return (
    <>
      <PageHeader title={t.sections.data.title} subtitle={t.sections.data.description} />
      <DataPanel email={user.email} />
    </>
  )
}
