/**
 * DASH-06 total allocation and DASH-04 top movers — pure helpers over the valuation views.
 * Sums are done in Decimal; the returned numbers are for display only.
 */
import { SAFE_ASSET_CLASSES, type AssetClass, type Currency, type Market } from '@/domain/enums'
import { D, Decimal, ZERO, pctOf, toNum } from '@/domain/money'

export type AllocationMode = 'assetClass' | 'market' | 'currency'
/** `holding` = one slice per instrument — what a single portfolio is made of. */
export type AllocationDimension = AllocationMode | 'holding'

/** The slice of the valuation these helpers need (structurally compatible with `Valuation`). */
export type AllocationSource = {
  portfolios: {
    /** id / name tell the cash of one portfolio from another in a slice's members */
    id?: string
    name?: string
    currency: Currency
    cashThb: number
    holdings: {
      instrumentId: string
      symbol: string
      name: string
      assetClass: AssetClass
      market: Market
      currency: Currency
      valueThb: number
      price: number
      prevClose: number | null
      dayChangePct: number
      dayChangeThb: number
      stale: boolean
    }[]
  }[]
}

/** One thing inside a slice: an instrument (summed over the portfolios holding it) or a portfolio's cash. */
export type AllocationMember = {
  kind: 'INSTRUMENT' | 'CASH'
  /** instrument id, or the portfolio id for cash */
  id: string
  /** symbol, or the portfolio name for cash */
  label: string
  valueThb: number
  /** % of everything counted, like the slice's own `pct` */
  pct: number
}

export type AllocationSlice = {
  /** AssetClass | country key | Currency | instrument id — the UI maps it to a label */
  key: string
  valueThb: number
  pct: number
  /** the symbol, in `holding` mode (other keys are named by the UI) */
  label?: string
  /** what the slice is made of, largest first — only with `opts.members` */
  members?: AllocationMember[]
}

/** Where the money is, by "country": listing market of the instrument. */
export type CountryKey = 'TH' | 'US' | 'TH_FUND' | 'CASH' | 'OTHER'

export function countryOf(market: Market): CountryKey {
  switch (market) {
    case 'SET':
    case 'MAI':
      return 'TH'
    case 'US':
      return 'US'
    case 'TH_FUND':
      return 'TH_FUND'
    case 'CASH':
      return 'CASH'
    default:
      return 'OTHER'
  }
}

type Bucket = { value: Decimal; label?: string; members: Map<string, { kind: AllocationMember['kind']; id: string; label: string; value: Decimal }> }

/**
 * Groups everything the user owns (holdings + tracked cash) by the chosen dimension, largest
 * first. Beyond `maxSlices` the tail is folded into one `OTHER` slice so the donut stays readable.
 * `cash: false` leaves cash out (tracked cash and holdings of class CASH) to show the invested mix.
 */
export function groupAllocation(
  v: AllocationSource,
  mode: AllocationDimension,
  opts: { maxSlices?: number; cash?: boolean; members?: boolean } = {},
): AllocationSlice[] {
  const withCash = opts.cash ?? true
  const buckets = new Map<string, Bucket>()
  const add = (key: string, value: number, member: { kind: AllocationMember['kind']; id: string; label: string }, label?: string) => {
    if (value <= 0) return
    let b = buckets.get(key)
    if (!b) buckets.set(key, (b = { value: ZERO, label, members: new Map() }))
    b.value = b.value.plus(value)
    const memberKey = `${member.kind}:${member.id}`
    const m = b.members.get(memberKey)
    if (m) m.value = m.value.plus(value)
    else b.members.set(memberKey, { ...member, value: D(value) })
  }
  for (const p of v.portfolios) {
    for (const h of p.holdings) {
      if (!withCash && h.assetClass === 'CASH') continue
      const key = mode === 'holding' ? h.instrumentId : mode === 'assetClass' ? h.assetClass : mode === 'market' ? countryOf(h.market) : h.currency
      add(key, h.valueThb, { kind: 'INSTRUMENT', id: h.instrumentId, label: h.symbol }, mode === 'holding' ? h.symbol : undefined)
    }
    if (withCash) add(mode === 'currency' ? p.currency : 'CASH', p.cashThb, { kind: 'CASH', id: p.id ?? '', label: p.name ?? '' })
  }
  const total = [...buckets.values()].reduce((a, b) => a.plus(b.value), ZERO)
  if (total.lte(0)) return []

  let entries = [...buckets.entries()].sort((a, b) => b[1].value.cmp(a[1].value) || a[0].localeCompare(b[0]))
  const max = opts.maxSlices ?? 7
  if (entries.length > max) {
    const head = entries.slice(0, max - 1).filter(([k]) => k !== 'OTHER')
    const headKeys = new Set(head.map(([k]) => k))
    const other: Bucket = { value: ZERO, members: new Map() }
    for (const [k, b] of entries) {
      if (headKeys.has(k)) continue
      other.value = other.value.plus(b.value)
      for (const [mk, m] of b.members) {
        const cur = other.members.get(mk)
        if (cur) cur.value = cur.value.plus(m.value)
        else other.members.set(mk, { ...m })
      }
    }
    entries = [...head, ['OTHER', other]]
  }
  return entries.map(([key, b]) => {
    const slice: AllocationSlice = { key, valueThb: toNum(b.value), pct: toNum(pctOf(b.value, total)) }
    if (b.label) slice.label = b.label
    // a slice that is one instrument has nothing to break down
    if (opts.members && (mode !== 'holding' || key === 'OTHER')) {
      slice.members = [...b.members.values()]
        .sort((x, y) => y.value.cmp(x.value) || x.label.localeCompare(y.label))
        .map((m) => ({ kind: m.kind, id: m.id, label: m.label, valueThb: toNum(m.value), pct: toNum(pctOf(m.value, total)) }))
    }
    return slice
  })
}

export type AllocationView = {
  /** everything counted, cash included */
  totalThb: number
  /** tracked cash + holdings of class CASH — 0 means there is nothing to switch off */
  cashThb: number
  /** one entry per dimension the card offers, in display order; `noCash` is the invested mix */
  modes: { mode: AllocationDimension; all: AllocationSlice[]; noCash: AllocationSlice[] }[]
  /** how much sits in single names (cash, deposits and money-market funds are not "names") */
  concentration: {
    /** the biggest instrument and its share of the total */
    top: { symbol: string; pct: number } | null
    /** share of the five biggest instruments together */
    top5Pct: number
    /** instruments counted */
    count: number
  }
}

/** `holding` mode shows more slices than the category modes: 7 names + "other", like a holdings donut. */
const HOLDING_SLICES = 8

/** Everything the allocation card needs: each dimension with and without cash, plus the concentration line. */
export function buildAllocationView(v: AllocationSource, modes: AllocationDimension[]): AllocationView {
  let total = ZERO
  let cash = ZERO
  const names = new Map<string, { symbol: string; value: Decimal }>()
  for (const p of v.portfolios) {
    if (p.cashThb > 0) {
      total = total.plus(p.cashThb)
      cash = cash.plus(p.cashThb)
    }
    for (const h of p.holdings) {
      if (h.valueThb <= 0) continue
      total = total.plus(h.valueThb)
      if (h.assetClass === 'CASH') cash = cash.plus(h.valueThb)
      if (SAFE_ASSET_CLASSES.includes(h.assetClass)) continue
      const cur = names.get(h.instrumentId)
      if (cur) cur.value = cur.value.plus(h.valueThb)
      else names.set(h.instrumentId, { symbol: h.symbol, value: D(h.valueThb) })
    }
  }
  const ranked = [...names.values()].sort((a, b) => b.value.cmp(a.value) || a.symbol.localeCompare(b.symbol))
  const top = ranked[0]
  const top5 = ranked.slice(0, 5).reduce((a, n) => a.plus(n.value), ZERO)

  return {
    totalThb: toNum(total),
    cashThb: toNum(cash),
    modes: modes.map((mode) => {
      const opts = { members: true, maxSlices: mode === 'holding' ? HOLDING_SLICES : undefined }
      return { mode, all: groupAllocation(v, mode, opts), noCash: groupAllocation(v, mode, { ...opts, cash: false }) }
    }),
    concentration: {
      top: top && total.gt(0) ? { symbol: top.symbol, pct: toNum(pctOf(top.value, total)) } : null,
      top5Pct: total.gt(0) ? toNum(pctOf(top5, total)) : 0,
      count: ranked.length,
    },
  }
}

export type Mover = {
  instrumentId: string
  symbol: string
  name: string
  currency: Currency
  price: number
  dayChangePct: number
  dayChangeThb: number
}

/**
 * Biggest daily winners and losers among the holdings (one row per instrument even when it
 * sits in several portfolios). Holdings without a previous close, or with stale prices, are
 * left out — a "move" needs two recent prices.
 */
export function topMovers(v: AllocationSource, n = 3): { up: Mover[]; down: Mover[] } {
  const byInstrument = new Map<string, Mover & { _thb: Decimal }>()
  for (const p of v.portfolios) {
    for (const h of p.holdings) {
      if (h.prevClose === null || h.stale || h.valueThb <= 0) continue
      const cur = byInstrument.get(h.instrumentId)
      if (cur) cur._thb = cur._thb.plus(h.dayChangeThb)
      else
        byInstrument.set(h.instrumentId, {
          instrumentId: h.instrumentId,
          symbol: h.symbol,
          name: h.name,
          currency: h.currency,
          price: h.price,
          dayChangePct: h.dayChangePct,
          dayChangeThb: 0,
          _thb: D(h.dayChangeThb),
        })
    }
  }
  const all = [...byInstrument.values()].map(({ _thb, ...m }) => ({ ...m, dayChangeThb: toNum(_thb) }))
  const up = all
    .filter((m) => m.dayChangePct >= 0.005)
    .sort((a, b) => b.dayChangePct - a.dayChangePct || a.symbol.localeCompare(b.symbol))
    .slice(0, n)
  const down = all
    .filter((m) => m.dayChangePct <= -0.005)
    .sort((a, b) => a.dayChangePct - b.dayChangePct || a.symbol.localeCompare(b.symbol))
    .slice(0, n)
  return { up, down }
}
