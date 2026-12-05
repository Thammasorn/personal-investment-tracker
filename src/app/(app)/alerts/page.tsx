import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { portfolios } from '@/db/schema'
import { AlertsView } from '@/modules/alerts/AlertsView'
import { getDeliverySettings, listAlertRules, listNotifications } from '@/server/alerts/service'
import { requireUser } from '@/server/session'

export const dynamic = 'force-dynamic'

/** Alerts (ALERT-01…06): notification history · alert rules · channels & timing (`?tab=`). */
export default async function AlertsPage() {
  const user = await requireUser()
  const [notifications, rules, settings, pfs] = await Promise.all([
    listNotifications(user.id, { limit: 100 }),
    listAlertRules(user.id),
    getDeliverySettings(user.id),
    db
      .select({ id: portfolios.id, name: portfolios.name })
      .from(portfolios)
      .where(and(eq(portfolios.userId, user.id), isNull(portfolios.archivedAt)))
      .orderBy(portfolios.position),
  ])
  return <AlertsView notifications={notifications} rules={rules} portfolios={pfs} settings={settings} />
}
