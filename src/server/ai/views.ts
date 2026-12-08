/**
 * WATCH-03 / TAX-06 — "what does Claude say about this holding?" for pages that show rule flags
 * (hygiene tab, monthly review, tax-fund monitor). The rules only flag; the call to keep, merge,
 * cut or switch comes from Claude, so those pages show the newest of
 *   - the latest daily asset analysis (`ai_asset_analyses`), and
 *   - the latest recommendation that touches the instrument (`ai_recommendations`, last 45 days),
 * mapped to one action per instrument by `recActionFor`.
 */
import { and, desc, eq, gte } from 'drizzle-orm'
import { db } from '@/db'
import { aiRecommendations, aiReports } from '@/db/schema'
import { recActionFor, type AiViewAction } from '@/domain/ai-report'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import { routes } from '@/lib/routes'
import { getLatestAnalyses } from './research'

export type AiView = {
  action: AiViewAction
  /** the other side of a merge / switch (e.g. TRIM MSFT → into TSM) */
  counterpart: string | null
  asOf: ISODate
  href: string
}

const REC_LOOKBACK_DAYS = 45

export async function getAiViewsFor(userId: string, items: { instrumentId: string; symbol: string }[]): Promise<Map<string, AiView>> {
  const out = new Map<string, AiView>()
  if (items.length === 0) return out
  const since = addDays(todayBkk(), -REC_LOOKBACK_DAYS)
  const [analyses, recs] = await Promise.all([
    getLatestAnalyses(
      userId,
      items.map((i) => i.instrumentId),
    ),
    db
      .select({
        kind: aiRecommendations.kind,
        target: aiRecommendations.target,
        instrumentId: aiRecommendations.instrumentId,
        position: aiRecommendations.position,
        reportId: aiRecommendations.aiReportId,
        createdAt: aiRecommendations.createdAt,
      })
      .from(aiRecommendations)
      .innerJoin(aiReports, eq(aiReports.id, aiRecommendations.aiReportId))
      .where(and(eq(aiReports.userId, userId), gte(aiRecommendations.createdAt, new Date(`${since}T00:00:00+07:00`))))
      .orderBy(desc(aiRecommendations.createdAt), desc(aiRecommendations.position)),
  ])

  for (const item of items) {
    const a = analyses.get(item.instrumentId)
    let view: AiView | null = a ? { action: a.action, counterpart: null, asOf: a.asOf, href: routes.instrument(item.instrumentId) } : null
    for (const r of recs) {
      const hit = recActionFor(r, item.symbol, r.instrumentId === item.instrumentId)
      if (!hit) continue
      const asOf = todayBkk(r.createdAt)
      if (!view || asOf >= view.asOf) view = { ...hit, asOf, href: `${routes.aiReport(r.reportId)}#rec-${r.position + 1}` }
      break
    }
    if (view) out.set(item.instrumentId, view)
  }
  return out
}
