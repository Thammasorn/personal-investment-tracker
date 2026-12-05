/**
 * TAX-05 fund monitor + the data behind the TAX-06 rule-based switch signal.
 * Performance numbers come from the market module's stored price history; when it has none
 * (new fund, provider down) the monitor still lists the funds and simply shows no returns.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { fundPeers, instruments } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import { evaluateSwitchSignal, type SwitchSignal } from '@/domain/tax'
import type { Settings } from '@/server/core/settings'
import type { Valuation } from '@/server/core/valuation'
import { invalid } from '@/server/errors'
import { findPeerCandidates, getPerformanceStats, type PerfStats } from '@/server/market/stats'

export type PerfView = {
  asOf: ISODate | null
  ret1m: number | null
  ret3m: number | null
  ret6m: number | null
  ret1y: number | null
  /** current fall from the highest close of the last year, % (≤ 0) */
  drawdown1y: number | null
}

export type MonitorPeer = {
  instrumentId: string
  symbol: string
  name: string
  amc: string | null
  sameAmc: boolean
  /** same tax fund type as the held fund — only these can be switched into without a breach */
  sameType: boolean
  /** AUTO = same category, found by the system · USER = added by the user */
  source: 'AUTO' | 'USER'
  perf: PerfView | null
}

export type MonitorFund = {
  instrumentId: string
  symbol: string
  name: string
  amc: string | null
  category: string | null
  fundType: string
  portfolioIds: string[]
  valueThb: number
  costThb: number
  unrealizedPct: number
  /** BR-04: fall from the highest NAV since the first purchase, % (≤ 0) */
  drawdownPct: number
  priceDate: ISODate | null
  perf: PerfView | null
  peers: MonitorPeer[]
  signal: SwitchSignal
}

export type FundMonitor = {
  funds: MonitorFund[]
  sameAmcOnly: boolean
  thresholds: { drawdownPct: number; underperformMonths: number }
  /** oldest price date among the held tax funds (MKT-07) */
  priceAsOf: ISODate | null
}

const perfView = (s: PerfStats | undefined): PerfView | null =>
  s && s.asOf
    ? { asOf: s.asOf, ret1m: s.ret1m, ret3m: s.ret3m, ret6m: s.ret6m, ret1y: s.ret1y, drawdown1y: s.drawdownFromPeak1y }
    : null

const AUTO_PEER_LIMIT = 5

export async function buildFundMonitor(userId: string, valuation: Valuation, settings: Settings): Promise<FundMonitor> {
  const thresholds = {
    drawdownPct: settings.resolvedThresholds.fundDrawdownPct,
    underperformMonths: settings.resolvedThresholds.fundUnderperformMonths,
  }
  const sameAmcOnly = settings.taxPeerSameAmcOnly

  // held tax funds, merged across portfolios
  type Held = Omit<MonitorFund, 'amc' | 'category' | 'perf' | 'peers' | 'signal' | 'unrealizedPct'>
  const held = new Map<string, Held>()
  for (const pf of valuation.portfolios) {
    for (const h of pf.holdings) {
      if (!h.fundType || !h.taxEligible) continue
      const cur = held.get(h.instrumentId)
      if (!cur) {
        held.set(h.instrumentId, {
          instrumentId: h.instrumentId,
          symbol: h.symbol,
          name: h.name,
          fundType: h.fundType,
          portfolioIds: [pf.id],
          valueThb: h.valueThb,
          costThb: h.costThb,
          drawdownPct: h.drawdownPct,
          priceDate: h.priceDate,
        })
      } else {
        cur.portfolioIds.push(pf.id)
        cur.valueThb += h.valueThb
        cur.costThb += h.costThb
        cur.drawdownPct = Math.min(cur.drawdownPct, h.drawdownPct)
      }
    }
  }
  const heldIds = [...held.keys()]
  if (heldIds.length === 0) return { funds: [], sameAmcOnly, thresholds, priceAsOf: null }

  const [userPeerRows, autoLists] = await Promise.all([
    db
      .select({ instrumentId: fundPeers.instrumentId, peerInstrumentId: fundPeers.peerInstrumentId })
      .from(fundPeers)
      .where(and(eq(fundPeers.userId, userId), inArray(fundPeers.instrumentId, heldIds))),
    Promise.all(
      heldIds.map((id) =>
        findPeerCandidates(id, { sameAmcOnly, limit: AUTO_PEER_LIMIT }).catch(() => []),
      ),
    ),
  ])
  const autoByFund = new Map(heldIds.map((id, i) => [id, autoLists[i]!.flatMap((c) => (c.id ? [c.id] : []))]))
  const userByFund = new Map<string, string[]>()
  for (const r of userPeerRows) userByFund.set(r.instrumentId, [...(userByFund.get(r.instrumentId) ?? []), r.peerInstrumentId])

  const allIds = [...new Set([...heldIds, ...userPeerRows.map((r) => r.peerInstrumentId), ...[...autoByFund.values()].flat()])]
  const [instRows, stats] = await Promise.all([
    db.select().from(instruments).where(inArray(instruments.id, allIds)),
    getPerformanceStats(allIds, valuation.today).catch(() => new Map<string, PerfStats>()),
  ])
  const inst = new Map(instRows.map((i) => [i.id, i]))

  const funds: MonitorFund[] = []
  for (const h of held.values()) {
    const self = inst.get(h.instrumentId)
    const userIds = userByFund.get(h.instrumentId) ?? []
    const autoIds = (autoByFund.get(h.instrumentId) ?? []).filter((id) => !userIds.includes(id))
    const peers: MonitorPeer[] = []
    for (const [ids, source] of [
      [userIds, 'USER'],
      [autoIds, 'AUTO'],
    ] as const) {
      const sorted = [...ids].sort((x, y) => (inst.get(x)?.symbol ?? '').localeCompare(inst.get(y)?.symbol ?? ''))
      for (const id of sorted) {
        const p = inst.get(id)
        if (!p || id === h.instrumentId) continue
        // a fund already held shows up in the list anyway; a different fund type can never be an automatic peer
        if (source === 'AUTO' && p.fundType !== h.fundType) continue
        peers.push({
          instrumentId: id,
          symbol: p.symbol,
          name: p.name,
          amc: p.amc,
          sameAmc: !!self?.amc && p.amc === self.amc,
          sameType: p.fundType === h.fundType,
          source,
          perf: perfView(stats.get(id)),
        })
      }
    }
    const own = stats.get(h.instrumentId)
    const signal = evaluateSwitchSignal({
      fund: { id: h.instrumentId, monthly: own?.monthly ?? [], drawdownPct: h.drawdownPct },
      // TAX-06: a switch must stay inside the same fund type
      peers: peers.filter((p) => p.sameType).map((p) => ({ id: p.instrumentId, monthly: stats.get(p.instrumentId)?.monthly ?? [] })),
      thresholds,
    })
    funds.push({
      ...h,
      amc: self?.amc ?? null,
      category: self?.category ?? null,
      unrealizedPct: h.costThb > 0 ? ((h.valueThb - h.costThb) / h.costThb) * 100 : 0,
      perf: perfView(own),
      peers,
      signal,
    })
  }
  funds.sort((a, b) => Number(b.signal.triggered) - Number(a.signal.triggered) || b.valueThb - a.valueThb)
  const dates = funds.map((f) => f.priceDate).filter((d): d is string => !!d)
  return { funds, sameAmcOnly, thresholds, priceAsOf: dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null }
}

/* ───────────────────────────── user-managed peers ───────────────────────────── */

export async function addFundPeer(userId: string, instrumentId: string, peerInstrumentId: string): Promise<void> {
  if (instrumentId === peerInstrumentId) throw invalid('เลือกกองอื่นที่ไม่ใช่กองเดียวกัน')
  const rows = await db.select({ id: instruments.id }).from(instruments).where(inArray(instruments.id, [instrumentId, peerInstrumentId]))
  if (rows.length !== 2) throw invalid('ไม่พบกองทุนที่เลือก')
  await db.insert(fundPeers).values({ userId, instrumentId, peerInstrumentId }).onConflictDoNothing()
}

export async function removeFundPeer(userId: string, instrumentId: string, peerInstrumentId: string): Promise<void> {
  await db
    .delete(fundPeers)
    .where(and(eq(fundPeers.userId, userId), eq(fundPeers.instrumentId, instrumentId), eq(fundPeers.peerInstrumentId, peerInstrumentId)))
}
