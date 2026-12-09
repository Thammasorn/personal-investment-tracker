/**
 * The indices behind the market-regime gauge (IDEA-04 proposed): one per region plus the US fear
 * gauge. They are ordinary INDEX instruments, created and back-filled on first use and refreshed
 * with the daily prices — never part of a portfolio, a valuation or the research queue.
 */
import { inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { DEFAULT_REGIME_INDICES } from '@/domain/defaults'
import { ensureBenchmarkInstrument, refreshPrices, type InstrumentRow, type RefreshStats } from './index'
import { errorMessage } from './providers'

export type RegimeIndexKey = keyof typeof DEFAULT_REGIME_INDICES
export const REGIME_INDEX_SYMBOLS: readonly string[] = Object.values(DEFAULT_REGIME_INDICES)

/** The stored index rows (null = not created yet — the daily job creates them). Read-only. */
export async function getRegimeIndexRows(): Promise<Record<RegimeIndexKey, InstrumentRow | null>> {
  const rows = await db.select().from(instruments).where(inArray(instruments.symbol, [...REGIME_INDEX_SYMBOLS]))
  const bySymbol = new Map(rows.filter((r) => r.market === 'INDEX').map((r) => [r.symbol, r]))
  return {
    US: bySymbol.get(DEFAULT_REGIME_INDICES.US) ?? null,
    TH: bySymbol.get(DEFAULT_REGIME_INDICES.TH) ?? null,
    VIX: bySymbol.get(DEFAULT_REGIME_INDICES.VIX) ?? null,
  }
}

/** Creates the missing indices (first call back-fills ~5 years each) and refreshes their closes. */
export async function refreshRegimeIndices(): Promise<RefreshStats> {
  const ids: string[] = []
  const failed: RefreshStats['failed'] = []
  for (const symbol of REGIME_INDEX_SYMBOLS) {
    try {
      ids.push((await ensureBenchmarkInstrument(symbol)).id)
    } catch (err) {
      failed.push({ instrumentId: `index:${symbol}`, symbol, error: errorMessage(err) })
    }
  }
  if (ids.length === 0) return { instruments: 0, pricesWritten: 0, failed }
  const stats = await refreshPrices({ instrumentIds: ids })
  return { ...stats, failed: [...failed, ...stats.failed] }
}
