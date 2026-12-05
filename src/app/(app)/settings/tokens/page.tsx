import { TokensPanel } from '@/modules/ai/TokensPanel'
import { listApiTokens, listAuditLog } from '@/server/ai/tokens'
import { requireUser } from '@/server/session'

export const metadata = { title: 'API token' }
export const dynamic = 'force-dynamic'

/** SET-01: create (shown once) / list / revoke AI API tokens; NFR-04 recent calls. */
export default async function TokensPage() {
  const user = await requireUser()
  const [tokens, audit] = await Promise.all([listApiTokens(user.id), listAuditLog(user.id, 20)])
  return <TokensPanel tokens={tokens} audit={audit} />
}
