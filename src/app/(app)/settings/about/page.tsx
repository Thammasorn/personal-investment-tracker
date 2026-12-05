import { AboutContent } from '@/modules/settings/AboutContent'
import { getT } from '@/i18n/server'
import { settingsMessages } from '@/modules/settings/messages'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'เกี่ยวกับ & ติดตั้งแอป' }

export default async function AboutPage() {
  await requireUser()
  const t = await getT(settingsMessages)
  return (
    <>
      <PageHeader title={t.sections.about.title} subtitle={t.sections.about.description} />
      <AboutContent />
    </>
  )
}
