import { headers } from 'next/headers'
import { PromptLibrary } from '@/modules/ai/PromptLibrary'
import { lastReceivedByType } from '@/server/ai/reports'
import { getResearchSettings } from '@/server/ai/research'
import { getAiSchedule } from '@/server/ai/schedule'
import { getAiStatus } from '@/server/ai/status'
import { requireUser } from '@/server/session'

export const metadata = { title: 'เชื่อมต่อ AI' }
export const dynamic = 'force-dynamic'

/** AI-07 Prompt Library + setup guide (cloud routine / AI-13 local cron) + AI-15 research frameworks + expected schedule (AI-10). */
export default async function AiPromptsPage() {
  const user = await requireUser()
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host')
  const proto = h.get('x-forwarded-proto') ?? 'http'
  const defaultAppUrl = process.env['NEXT_PUBLIC_APP_URL'] || (host ? `${proto}://${host}` : 'http://localhost:3210')
  const [schedule, last, research, status] = await Promise.all([getAiSchedule(user.id), lastReceivedByType(user.id), getResearchSettings(user.id), getAiStatus(user.id)])
  return <PromptLibrary defaultAppUrl={defaultAppUrl} schedule={schedule} last={last} research={research} status={status} />
}
