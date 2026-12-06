import { headers } from 'next/headers'
import { PromptLibrary } from '@/modules/ai/PromptLibrary'
import { lastReceivedByType } from '@/server/ai/reports'
import { getAiSchedule } from '@/server/ai/schedule'
import { requireUser } from '@/server/session'

export const metadata = { title: 'Prompt Library' }
export const dynamic = 'force-dynamic'

/** AI-07 Prompt Library + setup guide (cloud routine / AI-13 local cron) + expected schedule (AI-10). */
export default async function AiPromptsPage() {
  const user = await requireUser()
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host')
  const proto = h.get('x-forwarded-proto') ?? 'http'
  const defaultAppUrl = process.env['NEXT_PUBLIC_APP_URL'] || (host ? `${proto}://${host}` : 'http://localhost:3210')
  const [schedule, last] = await Promise.all([getAiSchedule(user.id), lastReceivedByType(user.id)])
  return <PromptLibrary defaultAppUrl={defaultAppUrl} schedule={schedule} last={last} />
}
