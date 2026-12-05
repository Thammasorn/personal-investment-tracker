/**
 * BR-05 portfolio traffic light:
 *   RED    an open CRITICAL action, or drawdown beyond the IPS limit
 *   YELLOW an open NORMAL action (drift beyond band is raised as a REBALANCE action by the GOAL rules)
 *   GREEN  otherwise
 */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { investmentPolicies } from '@/db/schema'
import type { PortfolioStatus } from '@/domain/enums'
import { openActionsByPortfolio } from './inbox'
import type { Valuation } from './valuation'

export type PortfolioStatusInfo = {
  status: PortfolioStatus
  openNormal: number
  openCritical: number
  drawdownBreached: boolean
  drawdownLimitPct: number | null
}

export async function getPortfolioStatuses(userId: string, valuation: Valuation): Promise<Map<string, PortfolioStatusInfo>> {
  const ids = valuation.portfolios.map((p) => p.id)
  const [actions, policies] = await Promise.all([
    openActionsByPortfolio(userId),
    ids.length
      ? db
          .select({ portfolioId: investmentPolicies.portfolioId, limit: investmentPolicies.drawdownLimitPct })
          .from(investmentPolicies)
          .where(and(inArray(investmentPolicies.portfolioId, ids), eq(investmentPolicies.isCurrent, true)))
      : Promise.resolve([]),
  ])
  const limits = new Map(policies.map((p) => [p.portfolioId, p.limit === null ? null : Number(p.limit)]))
  const out = new Map<string, PortfolioStatusInfo>()
  for (const p of valuation.portfolios) {
    const a = actions.get(p.id) ?? { normal: 0, critical: 0 }
    const limit = limits.get(p.id) ?? null
    const breached = limit !== null && limit > 0 && Math.abs(p.drawdownPct) >= limit
    const status: PortfolioStatus = a.critical > 0 || breached ? 'RED' : a.normal > 0 ? 'YELLOW' : 'GREEN'
    out.set(p.id, { status, openNormal: a.normal, openCritical: a.critical, drawdownBreached: breached, drawdownLimitPct: limit })
  }
  return out
}
