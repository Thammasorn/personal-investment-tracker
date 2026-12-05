/**
 * Performance statistics from stored price history (MKT-04) and peer look-up (TAX-05).
 * Consumers: TAX fund monitor (TAX-05/06), WATCH health score, reports.
 * The maths is pure and lives in `@/domain/performance`; this file only loads the series.
 */
import { and, eq, ne } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { addDays, addYears, todayBkk, type ISODate } from '@/domain/dates'
import { computePerformance } from '@/domain/performance'
import { getPriceSeries } from '@/server/core/prices'
import type { InstrumentCandidate, InstrumentRow } from './index'
import { MAX_PARALLEL, errorMessage, mapLimit, marketDataMode } from './providers'
import { candidateFromFund, fetchFundDetail, getFundCatalogue } from './providers/finnomena'
import { deriveFundType } from './providers/fund-classify'
import { mockFundPeers } from './providers/mock'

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

/**
 * Statistics for each requested instrument as of `asOf` (default: today). Every id gets an
 * entry — one without stored history has nulls and an empty `monthly`.
 */
export async function getPerformanceStats(instrumentIds: string[], asOf?: ISODate): Promise<Map<string, PerfStats>> {
  const out = new Map<string, PerfStats>()
  const ids = [...new Set(instrumentIds)]
  if (ids.length === 0) return out
  const to = asOf ?? todayBkk()
  // 3 years for the longest window + slack for the close it is measured from
  const series = await getPriceSeries(ids, addDays(addYears(to, -3), -45), to)
  for (const id of ids) {
    const points = (series.get(id) ?? []).map((p) => ({ date: p.date, close: p.value }))
    out.set(id, { instrumentId: id, ...computePerformance(points, to) })
  }
  return out
}

const sameText = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()

function candidateFromRow(r: InstrumentRow): InstrumentCandidate {
  return {
    id: r.id,
    symbol: r.symbol,
    market: r.market,
    name: r.name,
    currency: r.currency,
    assetClass: r.assetClass,
    sector: r.sector,
    amc: r.amc,
    category: r.category,
    fundType: r.fundType,
    taxEligible: r.taxEligible,
    riskLevel: r.riskLevel,
    providerRef: r.providerRef,
    source: 'local',
  }
}

/** How many not-yet-stored funds we are willing to look up one by one to learn their AMC. */
const MAX_AMC_LOOKUPS = 60

/** Same-category, same-tax-type funds from the provider's fund list (never includes `self`). */
async function providerPeers(self: InstrumentRow): Promise<{ peers: InstrumentCandidate[]; selfAmc: string | null }> {
  if (marketDataMode() === 'mock') return { peers: mockFundPeers(self.symbol), selfAmc: self.amc }
  const catalogue = await getFundCatalogue()
  const code = (self.providerRef.finnomenaCode ?? self.symbol).toUpperCase()
  const own =
    (self.providerRef.finnomenaId ? catalogue.byId.get(self.providerRef.finnomenaId) : undefined) ?? catalogue.byCode.get(code)
  // the stored category is the AIMC English name; fall back to it when the fund is not listed
  const categoryId =
    own?.categoryId ?? [...catalogue.categories.values()].find((c) => sameText(c.nameEn, self.category))?.id ?? null
  if (!categoryId) return { peers: [], selfAmc: self.amc }
  const fundType = self.fundType ?? null
  const peers = catalogue.funds
    .filter((f) => f.categoryId === categoryId && f.id !== own?.id && f.code.toUpperCase() !== code)
    .filter((f) => deriveFundType(f.code, f.nameTh) === fundType)
    .map((f) => candidateFromFund(f, catalogue.categories))
  let selfAmc = self.amc
  if (!selfAmc && own) selfAmc = (await fetchFundDetail(own.id).catch(() => null))?.amc ?? null
  return { peers, selfAmc }
}

/**
 * Funds comparable to `instrumentId`: same tax fund type and same category (AIMC), optionally
 * the same asset manager only. Not yet stored instruments come back without `id`.
 *
 * Stored funds come first. A provider outage degrades to the stored peers only — it never
 * throws. With `sameAmcOnly` the AMC of not-yet-stored funds has to be looked up one fund at
 * a time (the fund list does not carry it), so at most 60 candidates are checked.
 */
export async function findPeerCandidates(
  instrumentId: string,
  opts: { sameAmcOnly?: boolean; limit?: number } = {},
): Promise<InstrumentCandidate[]> {
  const limit = opts.limit ?? 12
  const [self] = await db.select().from(instruments).where(eq(instruments.id, instrumentId))
  if (!self || self.market !== 'TH_FUND') return []

  const storedFunds = await db
    .select()
    .from(instruments)
    .where(and(eq(instruments.market, 'TH_FUND'), ne(instruments.id, self.id)))
  const keyOf = (symbol: string) => symbol.trim().toLowerCase()
  const storedByKey = new Map(storedFunds.map((r) => [keyOf(r.symbol), r]))

  let remote: InstrumentCandidate[] = []
  let selfAmc = self.amc
  try {
    const r = await providerPeers(self)
    remote = r.peers
    selfAmc = r.selfAmc
  } catch (err) {
    console.warn(`[market] peers of ${self.symbol}: ${errorMessage(err)}`)
  }

  const out = new Map<string, InstrumentCandidate>()
  // 1. stored funds that match on our own columns
  for (const r of storedFunds) {
    if ((r.fundType ?? null) !== (self.fundType ?? null) || !sameText(r.category, self.category)) continue
    if (opts.sameAmcOnly && !sameText(r.amc, selfAmc)) continue
    out.set(keyOf(r.symbol), candidateFromRow(r))
  }
  // 2. the provider's list — a listed fund we already store carries its id
  const unknown: InstrumentCandidate[] = []
  for (const c of remote) {
    const key = keyOf(c.symbol)
    if (out.has(key)) continue
    const row = storedByKey.get(key)
    if (row) {
      if (opts.sameAmcOnly && !sameText(row.amc, selfAmc)) continue
      out.set(key, candidateFromRow(row))
    } else unknown.push(c)
  }
  if (!opts.sameAmcOnly) {
    for (const c of unknown) out.set(keyOf(c.symbol), c)
    return [...out.values()].slice(0, limit)
  }
  if (!selfAmc || out.size >= limit) return [...out.values()].slice(0, limit)

  // 3. same AMC only: learn the AMC of the remaining candidates (mock candidates already carry it)
  const toCheck = unknown.slice(0, MAX_AMC_LOOKUPS)
  const withAmc = await mapLimit(toCheck, MAX_PARALLEL, async (c) => {
    if (c.amc !== undefined) return c
    const ref = c.providerRef?.finnomenaId ?? c.providerRef?.finnomenaCode ?? c.symbol
    const detail = await fetchFundDetail(ref).catch(() => null)
    return detail ? { ...c, amc: detail.amc ?? null, riskLevel: detail.riskLevel ?? null } : null
  })
  for (const c of withAmc) {
    if (c && sameText(c.amc, selfAmc)) out.set(keyOf(c.symbol), c)
  }
  return [...out.values()].slice(0, limit)
}
