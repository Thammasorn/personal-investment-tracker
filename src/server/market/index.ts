/**
 * MARKET DATA — public contract of the MKT module (MKT-01…07, D-05).
 * STUB: the MKT module replaces the bodies; keep these exported names and signatures stable
 * because PORT / WATCH / TAX / SINK / jobs import them.
 */
import type { instruments } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market } from '@/domain/enums'

export type InstrumentRow = typeof instruments.$inferSelect

export type InstrumentCandidate = {
  /** set when the instrument already exists in our table */
  id?: string
  symbol: string
  market: Market
  name: string
  currency: Currency
  assetClass: AssetClass
  sector?: string | null
  amc?: string | null
  category?: string | null
  fundType?: string | null
  taxEligible?: boolean
  riskLevel?: number | null
  providerRef?: { yahoo?: string; finnomenaId?: string; finnomenaCode?: string }
  /** where the candidate came from: 'local' | 'yahoo' | 'finnomena' | 'mock' */
  source: string
}

export type RefreshStats = {
  instruments: number
  pricesWritten: number
  failed: { instrumentId: string; symbol: string; error: string }[]
}

/** Type-ahead search across our instruments table and the live providers. */
export async function searchInstruments(
  _query: string,
  _opts: { market?: Market; limit?: number } = {},
): Promise<InstrumentCandidate[]> {
  return []
}

/**
 * Returns the instrument row for a candidate, creating it (and back-filling ~5 years of
 * prices + dividends, best effort) when it does not exist yet.
 */
export async function ensureInstrument(_candidate: InstrumentCandidate): Promise<InstrumentRow> {
  throw new Error('market module not implemented')
}

/** Creates a manual instrument (user-entered prices) such as a deposit or an unlisted fund. */
export async function createManualInstrument(_input: {
  symbol: string
  name: string
  market: Market
  currency: Currency
  assetClass: AssetClass
  initialPrice?: number
}): Promise<InstrumentRow> {
  throw new Error('market module not implemented')
}

/**
 * Fetches the latest closes for every tracked instrument (held, watch-listed, peers,
 * benchmarks) — or just `instrumentIds`. Never throws for a provider failure: failures are
 * reported in `failed` and the previous price stays in use (MKT-07).
 */
export async function refreshPrices(_opts: { instrumentIds?: string[]; backfillDays?: number } = {}): Promise<RefreshStats> {
  return { instruments: 0, pricesWritten: 0, failed: [] }
}

/** USD/THB daily rates (MKT-02). */
export async function refreshFx(_opts: { backfillDays?: number } = {}): Promise<{ written: number; error?: string }> {
  return { written: 0 }
}

/** XD / pay dates and amounts (MKT-03). */
export async function refreshDividends(_opts: { instrumentIds?: string[] } = {}): Promise<{ written: number }> {
  return { written: 0 }
}

/** Close of `symbol` on or before `date` straight from the provider — used to prefill forms. */
export async function quoteOn(_instrumentId: string, _date: ISODate): Promise<{ close: number; date: ISODate } | null> {
  return null
}
