/**
 * The series behind the market-regime gauge (IDEA-04 proposed): one per region plus the US fear
 * gauge. They are ordinary instruments (an index, or for Thailand the SET50 ETF), created and
 * back-filled on first use and refreshed with the daily prices — a regime series is never part of
 * a portfolio, a valuation or the research queue unless the owner also holds or follows it.
 */
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { DEFAULT_REGIME_INDICES } from '@/domain/defaults'
import { ensureInstrument, refreshPrices, type InstrumentCandidate, type InstrumentRow, type RefreshStats } from './index'
import { errorMessage } from './providers'

export type RegimeIndexKey = keyof typeof DEFAULT_REGIME_INDICES

/** How each series is stored. A `.BK` ticker is a Thai listing (here an ETF), `^…` an index. */
function candidateOf(yahoo: string): InstrumentCandidate {
  if (yahoo.startsWith('^')) {
    return { symbol: yahoo, market: 'INDEX', name: yahoo, currency: yahoo.endsWith('.BK') ? 'THB' : 'USD', assetClass: 'OTHER', providerRef: { yahoo }, source: 'regime' }
  }
  const thai = yahoo.endsWith('.BK')
  const symbol = thai ? yahoo.slice(0, -3) : yahoo
  return { symbol, market: thai ? 'SET' : 'US', name: symbol, currency: thai ? 'THB' : 'USD', assetClass: 'ETF', sector: 'ETF', providerRef: { yahoo }, source: 'regime' }
}

export const REGIME_INDEX_SYMBOLS: readonly string[] = Object.values(DEFAULT_REGIME_INDICES)

async function find(yahoo: string): Promise<InstrumentRow | null> {
  const c = candidateOf(yahoo)
  const [row] = await db
    .select()
    .from(instruments)
    .where(and(eq(sql`upper(${instruments.symbol})`, c.symbol.toUpperCase()), eq(instruments.market, c.market)))
  return row ?? null
}

/** The stored rows (null = not created yet — the daily job creates them). Read-only. */
export async function getRegimeIndexRows(): Promise<Record<RegimeIndexKey, InstrumentRow | null>> {
  const [US, TH, VIX] = await Promise.all([find(DEFAULT_REGIME_INDICES.US), find(DEFAULT_REGIME_INDICES.TH), find(DEFAULT_REGIME_INDICES.VIX)])
  return { US, TH, VIX }
}

/** Creates the missing series (first call back-fills ~5 years each) and refreshes their closes. */
export async function refreshRegimeIndices(): Promise<RefreshStats> {
  const ids: string[] = []
  const failed: RefreshStats['failed'] = []
  for (const yahoo of REGIME_INDEX_SYMBOLS) {
    try {
      ids.push(((await find(yahoo)) ?? (await ensureInstrument(candidateOf(yahoo)))).id)
    } catch (err) {
      failed.push({ instrumentId: `index:${yahoo}`, symbol: yahoo, error: errorMessage(err) })
    }
  }
  if (ids.length === 0) return { instruments: 0, pricesWritten: 0, failed }
  const stats = await refreshPrices({ instrumentIds: ids })
  return { ...stats, failed: [...failed, ...stats.failed] }
}
