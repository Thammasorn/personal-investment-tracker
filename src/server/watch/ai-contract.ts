/**
 * Buy-plan ↔ AI research contract (AI-14, WATCH-10). Owned by the WATCH module; the AI module
 * calls these from the snapshot builder and the report ingest service.
 * STUB bodies until the buy-plan work lands — keep names and signatures stable.
 */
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

/** Section of the AI snapshot: active plans (WATCHING / READY) with every condition; AI_CHECK ones are what Claude must evaluate. */
export async function getWatchlistForAi(_userId: string): Promise<AiWatchlistPlan[]> {
  return []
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
  _userId: string,
  _aiReportId: string,
  _signals: AiWatchlistSignal[],
): Promise<{ applied: number; ignored: { symbol: string; reason: string }[] }> {
  return { applied: 0, ignored: [] }
}
