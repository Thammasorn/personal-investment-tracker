import { addDays, todayBkk } from '@/domain/dates'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { settingsMessages } from '@/modules/settings/messages'
import { SettingsHub, type HubAttention } from '@/modules/settings/SettingsHub'
import { listApiTokens } from '@/server/ai/tokens'
import { isEmailConfigured } from '@/server/alerts/email'
import { isPushConfigured } from '@/server/alerts/push'
import { getPriceFreshness } from '@/server/market/status'
import { getProfile } from '@/server/settings'
import { requireUser } from '@/server/session'
import { PageHeader } from '@/ui'

export const metadata = { title: 'ตั้งค่า' }
export const dynamic = 'force-dynamic'

/** A token that runs out within this many days is worth a heads-up. */
const TOKEN_WARN_DAYS = 14

/** The settings that need a look right now — shown on the hub ("ต้องดู"). Read-only checks. */
async function attentionFor(userId: string, riskLevel: number | null): Promise<HubAttention[]> {
  const today = todayBkk()
  const [tokens, freshness] = await Promise.all([listApiTokens(userId), getPriceFreshness(today).catch(() => [])])
  const out: HubAttention[] = []
  if (!riskLevel) out.push({ key: 'risk', href: routes.settingsRisk() })
  const soon = tokens
    .filter((tok) => tok.status === 'ACTIVE' && tok.expiresAt && todayBkk(new Date(tok.expiresAt)) <= addDays(today, TOKEN_WARN_DAYS))
    .sort((a, b) => (a.expiresAt ?? '').localeCompare(b.expiresAt ?? ''))
  if (soon[0]) out.push({ key: 'tokenExpiring', href: routes.settingsTokens(), name: soon[0].name, date: soon[0].expiresAt! })
  const stale = freshness.filter((f) => f.stale).length
  if (stale > 0) out.push({ key: 'pricesStale', href: routes.settingsSystem(), count: stale })
  if (!isPushConfigured()) out.push({ key: 'pushOff', href: routes.alertChannels() })
  if (!isEmailConfigured()) out.push({ key: 'emailOff', href: routes.alertChannels() })
  return out
}

export default async function SettingsPage() {
  const user = await requireUser()
  const [t, profile] = await Promise.all([getT(settingsMessages), getProfile(user.id)])
  const attention = await attentionFor(user.id, profile.riskLevel)
  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <SettingsHub
        summary={{ name: profile.name, email: profile.email, locale: profile.locale, costMethod: profile.costMethod, riskLevel: profile.riskLevel }}
        attention={attention}
      />
    </>
  )
}
