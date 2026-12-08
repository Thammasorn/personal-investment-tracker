/**
 * Multi-level exposure (WATCH-04 extended, AI-15 proposed). Pure — no IO.
 *
 * One call computes one level (all portfolios together, or one portfolio): weights by asset class,
 * sector, country, currency and single company. ETFs / funds are looked through when their
 * composition is known (from Claude's weekly FULL analysis): NVDA held directly + inside QQQ +
 * inside a global-tech fund adds up to one number. Holdings without a known composition keep
 * their own sector / market and are listed in `unknownComposition`.
 *
 * Works on ratios for display (weights), so plain numbers are fine here.
 */
import type { Composition } from './ai-research'
import type { AssetClass, Currency, ExposureDimension } from './enums'

export type ExposureHolding = {
  instrumentId: string
  symbol: string
  name: string
  market: string
  currency: Currency | string
  assetClass: AssetClass
  sector: string | null
  valueThb: number
}

export type ExposureThresholds = {
  maxSingleNamePct: number
  maxSectorPct: number
  maxCountryPct: number
  /** one foreign currency (the base currency THB is never flagged) */
  maxCurrencyPct: number
}

export type ExposureSlice = {
  key: string
  valueThb: number
  weightPct: number
  /** part of the weight that comes through ETFs / funds */
  viaPct: number
}

export type LookThroughRow = {
  key: string
  directPct: number
  viaPct: number
  totalPct: number
  via: { symbol: string; pct: number }[]
}

export type ExposureFlag = { dimension: ExposureDimension; key: string; weightPct: number; limitPct: number }

export type ExposureLevel = {
  valueThb: number
  positions: number
  /** 1 ÷ Σ w² over positions — "as diversified as N equal holdings" */
  effectiveHoldings: number
  top1Pct: number
  top5Pct: number
  dimensions: Record<ExposureDimension, ExposureSlice[]>
  /** single companies seen through ETFs / funds (only rows with an indirect part), largest first */
  lookThrough: LookThroughRow[]
  flags: ExposureFlag[]
  unknownComposition: { instrumentId: string; symbol: string; weightPct: number }[]
}

export const UNKNOWN_KEY = 'ไม่ทราบ'
const OTHER_IN = (symbol: string) => `อื่น ๆ ใน ${symbol}`

const r2 = (n: number) => Math.round(n * 100) / 100

const MARKET_COUNTRY: Record<string, string> = { US: 'US', SET: 'TH', MAI: 'TH' }
const CURRENCY_COUNTRY: Record<string, string> = { THB: 'TH', USD: 'US' }
const LOOK_THROUGH: readonly AssetClass[] = ['ETF', 'FUND_EQUITY', 'FUND_MIXED', 'FUND_FIXED_INCOME', 'FUND_SHORT_BOND', 'OTHER']
const CASHLIKE: readonly AssetClass[] = ['CASH', 'DEPOSIT', 'MONEY_MARKET']

/** Weights as % that sum to ≤ 100 (accepts 0–1 fractions; scales down a list that adds up to > 100). */
export function normaliseWeights<T extends { weight_pct?: number }>(list: readonly T[] | undefined): { item: T; pct: number }[] {
  const rows = (list ?? []).filter((x) => x.weight_pct !== undefined && x.weight_pct > 0).map((item) => ({ item, pct: item.weight_pct! }))
  const sum = rows.reduce((a, r) => a + r.pct, 0)
  if (sum <= 0) return []
  const scale = rows.every((r) => r.pct <= 1) && sum <= 1.01 ? 100 : sum > 100.5 ? 100 / sum : 1
  return rows.map((r) => ({ item: r.item, pct: r.pct * scale }))
}

const hasComposition = (c: Composition | undefined) =>
  !!c && !!(c.top_holdings?.length || c.sectors?.length || c.countries?.length || c.currencies?.length)

type Acc = Map<string, { value: number; via: number; viaBy: Map<string, number> }>

function add(acc: Acc, key: string, value: number, via: string | null) {
  if (value <= 0) return
  const k = key.trim() || UNKNOWN_KEY
  const cur = acc.get(k) ?? { value: 0, via: 0, viaBy: new Map() }
  cur.value += value
  if (via) {
    cur.via += value
    cur.viaBy.set(via, (cur.viaBy.get(via) ?? 0) + value)
  }
  acc.set(k, cur)
}

/** Spreads `value` over a composition list; the uncovered remainder goes to `rest`. */
function spread(acc: Acc, value: number, list: { key: string; pct: number }[], rest: string, via: string) {
  let covered = 0
  for (const x of list) {
    add(acc, x.key, (value * x.pct) / 100, via)
    covered += x.pct
  }
  if (covered < 99.5) add(acc, rest, (value * (100 - covered)) / 100, via)
}

function slices(acc: Acc, total: number): ExposureSlice[] {
  return [...acc]
    .map(([key, v]) => ({ key, valueThb: r2(v.value), weightPct: total > 0 ? r2((v.value / total) * 100) : 0, viaPct: total > 0 ? r2((v.via / total) * 100) : 0 }))
    .sort((a, b) => b.valueThb - a.valueThb)
}

export function computeExposure(
  holdings: readonly ExposureHolding[],
  compositions: ReadonlyMap<string, Composition>,
  thresholds: ExposureThresholds,
  opts: { flagDimensions?: readonly ExposureDimension[]; baseCurrency?: string } = {},
): ExposureLevel {
  const base = opts.baseCurrency ?? 'THB'
  const flagDims = opts.flagDimensions ?? ['SINGLE_NAME', 'SECTOR', 'COUNTRY', 'CURRENCY']
  const live = holdings.filter((h) => h.valueThb > 0)
  const total = live.reduce((a, h) => a + h.valueThb, 0)

  // merge the same instrument held in several portfolios
  const byIns = new Map<string, ExposureHolding>()
  for (const h of live) {
    const cur = byIns.get(h.instrumentId)
    byIns.set(h.instrumentId, cur ? { ...cur, valueThb: cur.valueThb + h.valueThb } : { ...h })
  }
  const positions = [...byIns.values()].sort((a, b) => b.valueThb - a.valueThb)

  const assetClass: Acc = new Map()
  const sector: Acc = new Map()
  const country: Acc = new Map()
  const currency: Acc = new Map()
  const name: Acc = new Map()
  const unknownComposition: ExposureLevel['unknownComposition'] = []

  for (const h of positions) {
    const v = h.valueThb
    add(assetClass, h.assetClass, v, null)
    const comp = compositions.get(h.instrumentId)
    // money-market funds are cash-like: nothing to look through
    const lookThrough = !CASHLIKE.includes(h.assetClass) && (LOOK_THROUGH.includes(h.assetClass) || h.market === 'TH_FUND')
    const ownCountry = MARKET_COUNTRY[h.market] ?? (CASHLIKE.includes(h.assetClass) ? CURRENCY_COUNTRY[h.currency] : undefined) ?? UNKNOWN_KEY

    if (lookThrough && hasComposition(comp)) {
      const via = h.symbol
      const names = normaliseWeights(comp!.top_holdings).map((x) => ({ key: (x.item.symbol || x.item.name || '').toUpperCase(), pct: x.pct })).filter((x) => x.key)
      for (const x of names) add(name, x.key, (v * x.pct) / 100, via)
      const sec = normaliseWeights(comp!.sectors).map((x) => ({ key: x.item.key, pct: x.pct }))
      if (sec.length) spread(sector, v, sec, OTHER_IN(h.symbol), via)
      else add(sector, h.sector ?? UNKNOWN_KEY, v, null)
      const ctry = normaliseWeights(comp!.countries).map((x) => ({ key: x.item.key.toUpperCase(), pct: x.pct }))
      if (ctry.length) spread(country, v, ctry, UNKNOWN_KEY, via)
      else add(country, ownCountry, v, null)
      const cur = normaliseWeights(comp!.currencies).map((x) => ({ key: x.item.key.toUpperCase(), pct: x.pct }))
      if (cur.length) spread(currency, v, cur, h.currency, via)
      else add(currency, h.currency, v, null)
    } else {
      if (lookThrough) unknownComposition.push({ instrumentId: h.instrumentId, symbol: h.symbol, weightPct: total > 0 ? r2((v / total) * 100) : 0 })
      if (h.assetClass === 'EQUITY' && h.market !== 'TH_FUND') add(name, h.symbol.toUpperCase(), v, null)
      add(sector, CASHLIKE.includes(h.assetClass) ? 'เงินสด/ตลาดเงิน' : (h.sector ?? UNKNOWN_KEY), v, null)
      add(country, ownCountry, v, null)
      add(currency, h.currency, v, null)
    }
  }

  const dimensions: Record<ExposureDimension, ExposureSlice[]> = {
    ASSET_CLASS: slices(assetClass, total),
    SECTOR: slices(sector, total),
    COUNTRY: slices(country, total),
    CURRENCY: slices(currency, total),
    SINGLE_NAME: slices(name, total),
  }

  const lookThroughRows: LookThroughRow[] = [...name]
    .filter(([, x]) => x.via > 0)
    .map(([key, x]) => ({
      key,
      directPct: total > 0 ? r2(((x.value - x.via) / total) * 100) : 0,
      viaPct: total > 0 ? r2((x.via / total) * 100) : 0,
      totalPct: total > 0 ? r2((x.value / total) * 100) : 0,
      via: [...x.viaBy].map(([symbol, val]) => ({ symbol, pct: total > 0 ? r2((val / total) * 100) : 0 })).sort((a, b) => b.pct - a.pct),
    }))
    .sort((a, b) => b.totalPct - a.totalPct)

  const limits: Record<ExposureDimension, number | null> = {
    SINGLE_NAME: thresholds.maxSingleNamePct,
    SECTOR: thresholds.maxSectorPct,
    COUNTRY: thresholds.maxCountryPct,
    CURRENCY: thresholds.maxCurrencyPct,
    ASSET_CLASS: null,
  }
  const flags: ExposureFlag[] = []
  for (const dim of flagDims) {
    const limit = limits[dim]
    if (limit === null || limit <= 0) continue
    for (const s of dimensions[dim]) {
      if (s.key === UNKNOWN_KEY || s.key.startsWith('อื่น ๆ ใน') || s.key === 'เงินสด/ตลาดเงิน') continue
      if (dim === 'CURRENCY' && s.key === base) continue
      if (s.weightPct > limit) flags.push({ dimension: dim, key: s.key, weightPct: s.weightPct, limitPct: limit })
    }
  }

  const weights = positions.map((p) => (total > 0 ? p.valueThb / total : 0))
  const hhi = weights.reduce((a, w) => a + w * w, 0)
  const top = (n: number) => r2(weights.slice(0, n).reduce((a, w) => a + w * 100, 0))
  return {
    valueThb: r2(total),
    positions: positions.length,
    effectiveHoldings: hhi > 0 ? r2(1 / hhi) : 0,
    top1Pct: top(1),
    top5Pct: top(5),
    dimensions,
    lookThrough: lookThroughRows,
    flags,
    unknownComposition: unknownComposition.sort((a, b) => b.weightPct - a.weightPct),
  }
}
