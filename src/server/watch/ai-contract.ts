/**
 * Buy-plan ↔ AI research contract (AI-14, WATCH-10). Owned by the WATCH module; the AI module
 * calls these from the snapshot builder and the report ingest service.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, watchlistConditions, watchlistItems } from '@/db/schema'
import { ACTIVE_STATUSES, listBuyPlans, runBuyPlanRules } from './buy-plans'
import { listFollowedInstruments } from './follows'

export type AiWatchlistPlan = {
  symbol: string
  market: string
  name: string
  status: string
  match: 'ALL' | 'ANY'
  plannedAmountThb: number | null
  lastPrice: number | null
  priceDate: string | null
  reason: string | null
  conditions: {
    id: string
    type: string
    /** plain-language sentence, e.g. "RSI(14) ต่ำกว่า 30" / "P/E ต่ำกว่า 25" */
    text: string
    state: 'MET' | 'NOT_MET' | 'UNKNOWN'
    currentValue: string | null
  }[]
}

/** AI-15: instruments of active buy plans and followed instruments ("หุ้นที่ติดตาม") — the daily research queue covers them too. */
export async function getWatchlistInstrumentsForAi(
  userId: string,
): Promise<{ instrumentId: string; symbol: string; market: string; name: string; assetClass: string; status: string }[]> {
  const [plans, follows] = await Promise.all([listBuyPlans(userId), listFollowedInstruments(userId)])
  const out: { instrumentId: string; symbol: string; market: string; name: string; assetClass: string; status: string }[] = plans
    .filter((p) => ACTIVE_STATUSES.includes(p.status))
    .map((p) => ({ instrumentId: p.instrumentId, symbol: p.symbol, market: p.market, name: p.name, assetClass: p.assetClass, status: p.status }))
  for (const f of follows) if (!out.some((p) => p.instrumentId === f.instrumentId)) out.push({ ...f, status: 'FOLLOWING' })
  return out
}

/** Section of the AI snapshot: active plans (WATCHING / READY) with every condition; AI_CHECK ones are what Claude must evaluate. */
export async function getWatchlistForAi(userId: string): Promise<AiWatchlistPlan[]> {
  const plans = (await listBuyPlans(userId)).filter((p) => ACTIVE_STATUSES.includes(p.status))
  return plans.map((p) => ({
    symbol: p.symbol,
    market: p.market,
    name: p.name,
    status: p.status,
    match: p.matchMode,
    plannedAmountThb: p.plannedAmount ?? p.estAmountThb,
    lastPrice: p.price,
    priceDate: p.priceDate,
    reason: p.note,
    conditions: p.conditions
      .filter((c) => c.enabled)
      .map((c) => ({ id: c.id, type: c.type, text: c.sentence.th, state: c.state, currentValue: c.currentValue })),
  }))
}

export type AiWatchlistSignal = {
  symbol: string
  market?: string
  condition_id?: string | null
  met: boolean | null
  value?: string | null
  note?: string | null
  sources?: string[]
}

/**
 * Applies `watchlist_signals` from an ingested report: updates AI_CHECK conditions (matched by
 * condition_id, else by symbol when the plan has exactly one AI_CHECK), then re-evaluates the
 * affected plans (may raise WATCHLIST_HIT). Unknown symbols / ids are ignored and reported back.
 */
export async function applyAiWatchlistSignals(
  userId: string,
  aiReportId: string,
  signals: AiWatchlistSignal[],
): Promise<{ applied: number; ignored: { symbol: string; reason: string }[] }> {
  const ignored: { symbol: string; reason: string }[] = []
  if (signals.length === 0) return { applied: 0, ignored }
  const rows = await db
    .select({ cond: watchlistConditions, symbol: instruments.symbol, market: instruments.market })
    .from(watchlistConditions)
    .innerJoin(watchlistItems, eq(watchlistItems.id, watchlistConditions.watchlistItemId))
    .innerJoin(instruments, eq(instruments.id, watchlistItems.instrumentId))
    .where(and(eq(watchlistItems.userId, userId), eq(watchlistConditions.type, 'AI_CHECK'), inArray(watchlistItems.status, ['WATCHING', 'READY', 'PAUSED'])))
  const now = new Date()
  let applied = 0
  for (const s of signals) {
    const symbol = (s.symbol ?? '').trim()
    let target = s.condition_id ? rows.find((r) => r.cond.id === s.condition_id) : undefined
    if (s.condition_id && !target) {
      ignored.push({ symbol, reason: `ไม่พบเงื่อนไข AI_CHECK id ${s.condition_id}` })
      continue
    }
    if (!target) {
      const same = rows.filter((r) => r.symbol.toUpperCase() === symbol.toUpperCase() && (!s.market || r.market === s.market))
      if (same.length === 0) {
        ignored.push({ symbol, reason: 'ไม่มีแผนซื้อที่มีเงื่อนไข AI_CHECK ของหุ้นนี้' })
        continue
      }
      if (same.length > 1) {
        ignored.push({ symbol, reason: 'แผนนี้มีเงื่อนไข AI_CHECK หลายข้อ — ต้องระบุ condition_id' })
        continue
      }
      target = same[0]
    }
    await db
      .update(watchlistConditions)
      .set({
        state: s.met === true ? 'MET' : s.met === false ? 'NOT_MET' : 'UNKNOWN',
        currentValue: s.value?.slice(0, 200) ?? null,
        note: s.note?.slice(0, 2000) ?? null,
        sources: (s.sources ?? []).slice(0, 20),
        aiReportId,
        evaluatedAt: now,
      })
      .where(eq(watchlistConditions.id, target!.cond.id))
    applied++
  }
  if (applied > 0) await runBuyPlanRules(userId)
  return { applied, ignored }
}
