/**
 * Performance statistics from stored price history (MKT-04) — STUB, owned by the MKT module.
 * Consumers: TAX fund monitor (TAX-05/06), WATCH health score, reports.
 */
import type { ISODate } from '@/domain/dates'
import type { InstrumentCandidate } from './index'

export type PerfStats = {
  instrumentId: string
  /** date of the last close used */
  asOf: ISODate | null
  last: number | null
  /** simple price returns in % over trailing windows; null when history is too short */
  ret1m: number | null
  ret3m: number | null
  ret6m: number | null
  ret1y: number | null
  ret3y: number | null
  retYtd: number | null
  /** worst peak-to-trough fall within the last year, % (≤ 0) */
  maxDrawdown1y: number | null
  /** current fall from the highest close of the last year, % (≤ 0) */
  drawdownFromPeak1y: number | null
  /** annualised volatility of daily returns over the last year, % */
  vol1y: number | null
  /** month-end returns for the last 12 complete months, oldest first: { month: 'YYYY-MM', ret: % } */
  monthly: { month: string; ret: number }[]
}

export async function getPerformanceStats(_instrumentIds: string[], _asOf?: ISODate): Promise<Map<string, PerfStats>> {
  return new Map()
}

/**
 * Funds comparable to `instrumentId`: same tax fund type and same category (AIMC), optionally
 * the same asset manager only. Not yet stored instruments come back without `id`.
 */
export async function findPeerCandidates(
  _instrumentId: string,
  _opts: { sameAmcOnly?: boolean; limit?: number } = {},
): Promise<InstrumentCandidate[]> {
  return []
}
