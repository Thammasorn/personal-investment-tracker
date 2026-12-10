import { eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiAuditLogs } from '@/db/schema'
import { TokensPanel } from '@/modules/ai/TokensPanel'
import { listApiTokens, listAuditLog } from '@/server/ai/tokens'
import { requireUser } from '@/server/session'

export const metadata = { title: 'กุญแจเชื่อม AI' }
export const dynamic = 'force-dynamic'

/** History rows loaded for the "ดูประวัติ" disclosure (paged on the client). */
const AUDIT_ROWS = 200

/** SET-01: create (shown once) / list / revoke AI API tokens; NFR-04 recent calls. */
export default async function TokensPage() {
  const user = await requireUser()
  const [tokens, audit, [total]] = await Promise.all([
    listApiTokens(user.id),
    listAuditLog(user.id, AUDIT_ROWS),
    db.select({ n: sql<number>`count(*)::int` }).from(aiAuditLogs).where(eq(aiAuditLogs.userId, user.id)),
  ])
  return <TokensPanel tokens={tokens} audit={audit} auditTotal={total?.n ?? audit.length} />
}
