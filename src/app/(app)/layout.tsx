import type { ReactNode } from 'react'
import { countOpenActions } from '@/server/core/inbox'
import { requireUser } from '@/server/session'
import { AppShell } from '@/shell/AppShell'

export const dynamic = 'force-dynamic'

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser()
  const { total } = await countOpenActions(user.id)
  return (
    <AppShell user={{ name: user.name, email: user.email }} openActions={total}>
      {children}
    </AppShell>
  )
}
