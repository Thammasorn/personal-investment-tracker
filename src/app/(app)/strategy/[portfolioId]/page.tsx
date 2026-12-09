import { notFound } from 'next/navigation'
import { getLocale, getT } from '@/i18n/server'
import { goalsMessages } from '@/modules/goals/messages'
import { StrategyView } from '@/modules/goals/StrategyView'
import { getSettings } from '@/server/core/settings'
import { getValuation } from '@/server/core/valuation'
import { getDriftReport, getPolicy, listPolicyVersions } from '@/server/goals'
import { requireUser } from '@/server/session'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** GOAL-03…06: the portfolio's Investment Policy, live drift vs target and the rebalance plan. */
export default async function StrategyPage({ params }: { params: Promise<{ portfolioId: string }> }) {
  const user = await requireUser()
  const { portfolioId } = await params
  if (!UUID.test(portfolioId)) notFound()
  const valuation = await getValuation(user.id)
  const portfolio = valuation.portfolios.find((p) => p.id === portfolioId)
  if (!portfolio) notFound()
  const [t, locale, policy, versions, drift, settings] = await Promise.all([
    getT(goalsMessages),
    getLocale(),
    getPolicy(user.id, portfolioId),
    listPolicyVersions(user.id, portfolioId),
    getDriftReport(user.id, portfolioId, valuation),
    getSettings(user.id),
  ])
  const holdings = portfolio.holdings
    .filter((h) => h.quantity > 0)
    .map((h) => ({ instrumentId: h.instrumentId, symbol: h.symbol, name: h.name, assetClass: h.assetClass, weightPct: h.weightPct }))
  return <StrategyView portfolio={portfolio} policy={policy} versions={versions} drift={drift} holdings={holdings} defaultBandPct={settings.resolvedThresholds.defaultRebalanceBandPct} t={t} locale={locale} />
}
