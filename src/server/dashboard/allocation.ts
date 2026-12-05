/**
 * DASH-06 total allocation and DASH-04 top movers — pure helpers over the valuation views.
 * Sums are done in Decimal; the returned numbers are for display only.
 */
import type { AssetClass, Currency, Market } from '@/domain/enums'
import { D, Decimal, ZERO, pctOf, toNum } from '@/domain/money'

export type AllocationMode = 'assetClass' | 'market' | 'currency'

/** The slice of the valuation these helpers need (structurally compatible with `Valuation`). */
export type AllocationSource = {
  portfolios: {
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

export type AllocationSlice = {
  /** AssetClass | country key | Currency — the UI maps it to a label */
  key: string
  valueThb: number
  pct: number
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

/**
 * Groups everything the user owns (holdings + tracked cash) by the chosen dimension, largest
 * first. Slices under `minPct` are folded into one `OTHER` slice so the donut stays readable.
 */
export function groupAllocation(v: AllocationSource, mode: AllocationMode, opts: { maxSlices?: number } = {}): AllocationSlice[] {
  const sums = new Map<string, Decimal>()
  const add = (key: string, value: number) => {
    if (value <= 0) return
    sums.set(key, (sums.get(key) ?? ZERO).plus(value))
  }
  for (const p of v.portfolios) {
    for (const h of p.holdings) {
      add(mode === 'assetClass' ? h.assetClass : mode === 'market' ? countryOf(h.market) : h.currency, h.valueThb)
    }
    add(mode === 'currency' ? p.currency : 'CASH', p.cashThb)
  }
  const total = [...sums.values()].reduce((a, b) => a.plus(b), ZERO)
  if (total.lte(0)) return []

  let entries = [...sums.entries()].sort((a, b) => b[1].cmp(a[1]) || a[0].localeCompare(b[0]))
  const max = opts.maxSlices ?? 7
  if (entries.length > max) {
    const head = entries.slice(0, max - 1).filter(([k]) => k !== 'OTHER')
    const headKeys = new Set(head.map(([k]) => k))
    const rest = entries.filter(([k]) => !headKeys.has(k)).reduce((a, [, x]) => a.plus(x), ZERO)
    entries = [...head, ['OTHER', rest]]
  }
  return entries.map(([key, value]) => ({ key, valueThb: toNum(value), pct: toNum(pctOf(value, total)) }))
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
