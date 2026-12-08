import type { ReactNode } from 'react'
import { AiSectionNav } from '@/modules/ai/AiSectionNav'
import { getAiStatus } from '@/server/ai/status'
import { requireUser } from '@/server/session'

/** Every AI page starts with the section tabs and the connection status (AI-10). */
export default async function AiLayout({ children }: { children: ReactNode }) {
  const user = await requireUser()
  const status = await getAiStatus(user.id)
  return (
    <>
      <AiSectionNav status={status} />
      {children}
    </>
  )
}
