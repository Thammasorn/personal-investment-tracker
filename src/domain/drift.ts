/**
 * Drift & rebalance engine (GOAL-05, BR-03). Pure — no IO.
 *
 *   drift = actual weight − target weight (percentage points); |drift| > band → out of band.
 *
 * Targets come from the IPS (`investment_policies.targetAllocation`) and may address a single
 * instrument or a whole asset class. An instrument target always wins over a class target.
 * Whatever is not covered by any target (and cash, unless there is a CASH class target) is
 * reported as one extra item, "อื่น ๆ", whose target is the unallocated remainder (100 − Σ targets).
 *
 * The rebalance plan is deliberately small: only items outside the band are traded back to
 * their target; the other side of each trade is spread over the items that sit on the opposite
 * side of their target, pro-rata to their gap, so nothing ever crosses its target.
 * With `dcaFirst`, this month's new DCA money is placed on the underweights first and only what
 * is still above the band afterwards is sold.
 *
 * Two depths (`mode`): TARGET trades each out-of-band item all the way back to its target;
 * BAND ("กลับเข้ากรอบ") trades only what is needed to bring it back inside its band — to the band
 * edge less a small cushion, so the item does not fall out again on the next price tick.
 */
import type { AssetClass, Currency } from './enums'
import { D, Decimal, HUNDRED, ZERO, pctOf, safeDiv, sum, type Num } from './money'

export const OTHER_KEY = '__OTHER__'
export const OTHER_LABEL = { th: 'อื่น ๆ', en: 'Other' } as const

export type DriftTarget = {
  kind: 'INSTRUMENT' | 'ASSET_CLASS'
  /** instruments.id or an AssetClass */
  key: string
  label?: string
  targetPct: Num
}

export type DriftHolding = {
  instrumentId: string
  symbol: string
  assetClass: AssetClass
  valueThb: Num
  /** latest price per unit, instrument currency — needed to turn THB amounts into units */
  price?: Num | null
  /** THB per 1 unit of the instrument currency */
  fxRate?: Num | null
  currency?: Currency
}

export type DriftMember = { instrumentId: string; symbol: string; valueThb: Decimal }

export type DriftStatus = 'OVER' | 'UNDER' | 'OK'

export type DriftItem = {
  kind: 'INSTRUMENT' | 'ASSET_CLASS' | 'OTHER'
  key: string
  label: string
  targetPct: Decimal
  actualPct: Decimal
  /** BR-03: actual − target, percentage points */
  driftPct: Decimal
  valueThb: Decimal
  targetValueThb: Decimal
  /** THB to add (+) or remove (−) to sit exactly on target at the current total */
  gapThb: Decimal
  /** OVER / UNDER only when the drift is beyond the band */
  status: DriftStatus
  outOfBand: boolean
  members: DriftMember[]
  /** cash of the portfolio counted in this item */
  cashThb: Decimal
  /** INSTRUMENT items only */
  price: Decimal | null
  fxRate: Decimal | null
  currency: Currency | null
}

export type DriftReport = {
  totalThb: Decimal
  bandPct: Decimal
  /** Σ of the IPS targets (≤ 100) */
  targetSumPct: Decimal
  hasTargets: boolean
  /** targets in IPS order, then "อื่น ๆ" when it has a value or a target */
  items: DriftItem[]
  outOfBand: boolean
  maxAbsDriftPct: Decimal
  /** the item furthest from its target, null when nothing is out of band */
  worst: DriftItem | null
}

export type DriftInput = {
  targets: DriftTarget[]
  /** may contain zero-value entries for target instruments that are not held yet (for price → units) */
  holdings: DriftHolding[]
  /** uninvested cash of the portfolio (only when cash is tracked) */
  cashThb?: Num
  bandPct: Num
  otherLabel?: string
}

/** BR-03: actual vs target per item, with out-of-band flags. */
export function computeDrift(input: DriftInput): DriftReport {
  const band = D(input.bandPct).abs()
  const cash = Decimal.max(D(input.cashThb), ZERO)

  type Acc = {
    kind: DriftItem['kind']
    key: string
    label: string
    targetPct: Decimal
    members: DriftMember[]
    cashThb: Decimal
    price: Decimal | null
    fxRate: Decimal | null
    currency: Currency | null
  }
  const accs: Acc[] = []
  const byInstrument = new Map<string, Acc>()
  const byClass = new Map<string, Acc>()
  for (const t of input.targets) {
    const pct = Decimal.max(D(t.targetPct), ZERO)
    const map = t.kind === 'INSTRUMENT' ? byInstrument : byClass
    const existing = map.get(t.key)
    if (existing) {
      existing.targetPct = existing.targetPct.plus(pct)
      continue
    }
    const acc: Acc = {
      kind: t.kind,
      key: t.key,
      label: t.label ?? t.key,
      targetPct: pct,
      members: [],
      cashThb: ZERO,
      price: null,
      fxRate: null,
      currency: null,
    }
    map.set(t.key, acc)
    accs.push(acc)
  }
  const targetSum = sum(accs.map((a) => a.targetPct))
  const other: Acc = {
    kind: 'OTHER',
    key: OTHER_KEY,
    label: input.otherLabel ?? OTHER_LABEL.th,
    targetPct: Decimal.max(HUNDRED.minus(targetSum), ZERO),
    members: [],
    cashThb: ZERO,
    price: null,
    fxRate: null,
    currency: null,
  }

  for (const h of input.holdings) {
    const value = Decimal.max(D(h.valueThb), ZERO)
    const direct = byInstrument.get(h.instrumentId)
    const acc = direct ?? byClass.get(h.assetClass) ?? other
    if (direct) {
      direct.price = h.price === null || h.price === undefined ? direct.price : D(h.price)
      direct.fxRate = h.fxRate === null || h.fxRate === undefined ? direct.fxRate : D(h.fxRate)
      direct.currency = h.currency ?? direct.currency
      if (!input.targets.find((t) => t.kind === 'INSTRUMENT' && t.key === h.instrumentId)?.label) direct.label = h.symbol
    }
    if (value.gt(0) || direct) acc.members.push({ instrumentId: h.instrumentId, symbol: h.symbol, valueThb: value })
  }
  if (cash.gt(0)) {
    const acc = byClass.get('CASH') ?? other
    acc.cashThb = acc.cashThb.plus(cash)
  }

  const hasTargets = accs.length > 0 && targetSum.gt(0)
  const valueOf = (a: Acc) => sum(a.members.map((m) => m.valueThb)).plus(a.cashThb)
  const total = sum(accs.map(valueOf)).plus(valueOf(other))

  const toItem = (a: Acc): DriftItem => {
    const value = valueOf(a)
    const actualPct = pctOf(value, total)
    const driftPct = actualPct.minus(a.targetPct)
    const targetValue = total.times(a.targetPct).div(HUNDRED)
    const outOfBand = hasTargets && total.gt(0) && driftPct.abs().gt(band)
    return {
      kind: a.kind,
      key: a.key,
      label: a.label,
      targetPct: a.targetPct,
      actualPct,
      driftPct,
      valueThb: value,
      targetValueThb: targetValue,
      gapThb: targetValue.minus(value),
      status: !outOfBand ? 'OK' : driftPct.gt(0) ? 'OVER' : 'UNDER',
      outOfBand,
      members: [...a.members].sort((x, y) => y.valueThb.cmp(x.valueThb)),
      cashThb: a.cashThb,
      price: a.price,
      fxRate: a.fxRate,
      currency: a.currency,
    }
  }

  const items = accs.map(toItem)
  const otherItem = toItem(other)
  if (otherItem.valueThb.gt(0) || otherItem.targetPct.gt(0)) items.push(otherItem)

  const flagged = items.filter((i) => i.outOfBand)
  const worst = flagged.reduce<DriftItem | null>((w, i) => (!w || i.driftPct.abs().gt(w.driftPct.abs()) ? i : w), null)
  return {
    totalThb: total,
    bandPct: band,
    targetSumPct: targetSum,
    hasTargets,
    items,
    outOfBand: flagged.length > 0,
    maxAbsDriftPct: items.reduce((m, i) => Decimal.max(m, i.driftPct.abs()), ZERO),
    worst,
  }
}

/* ───────────────────────────── rebalance plan ───────────────────────────── */

export type RebalanceOptions = {
  /** GOAL-05 option: place this month's DCA money on the underweights first, sell only what is still over */
  dcaFirst?: boolean
  /** new money per month, THB */
  monthlyDcaThb?: Num
  /** balancing legs smaller than this are folded into the other legs (0 = keep everything) */
  minTradeThb?: Num
  /** TARGET (default): back to target · BAND: only back inside the band (minimal trades) */
  mode?: RebalanceMode
}

export type RebalanceMode = 'TARGET' | 'BAND'

/** BAND mode aims this share of the band away from target (0.8 = 20 % inside the edge). */
export const BAND_CUSHION = '0.8'

export type RebalanceTrade = {
  kind: DriftItem['kind']
  key: string
  label: string
  action: 'BUY' | 'SELL'
  amountThb: Decimal
  /** part of a BUY that is paid with the new DCA money */
  fromDcaThb: Decimal
  /** units to trade — only for instrument items with a known price */
  units: Decimal | null
  /** amount in the instrument currency — only when the price / FX are known */
  amountNative: Decimal | null
  currency: Currency | null
  targetPct: Decimal
  beforePct: Decimal
  afterPct: Decimal
  /** the trade brings an out-of-band item back to its target (false = balancing leg) */
  toTarget: boolean
  members: string[]
}

export type RebalancePlan = {
  mode: RebalanceMode
  /** something is outside the band right now */
  needed: boolean
  dcaFirst: boolean
  /** new money used by the plan */
  dcaThb: Decimal
  /** sells first (largest first), then buys (largest first) */
  trades: RebalanceTrade[]
  totalSellThb: Decimal
  totalBuyThb: Decimal
  /** the DCA money alone is enough — nothing has to be sold */
  dcaOnly: boolean
  totalAfterThb: Decimal
}

/**
 * Splits `amount` over `capacities` pro-rata, never exceeding a capacity. Legs below `minLeg`
 * are dropped (smallest first) while the remaining capacity can still absorb the amount.
 */
export function allocateProRata(amount: Num, capacities: Map<string, Decimal>, minLeg: Num = 0): Map<string, Decimal> {
  const out = new Map<string, Decimal>()
  const min = D(minLeg)
  let active = [...capacities].filter(([, c]) => c.gt(0))
  const want = D(amount)
  if (want.lte(0)) return out
  for (;;) {
    const total = sum(active.map(([, c]) => c))
    if (total.lte(0)) return out
    const amt = Decimal.min(want, total)
    const legs = active.map(([k, c]) => [k, amt.times(c).div(total)] as const)
    const smallest = legs.reduce((s, l) => (l[1].lt(s[1]) ? l : s), legs[0]!)
    const capOfSmallest = capacities.get(smallest[0]) ?? ZERO
    if (active.length > 1 && smallest[1].lt(min) && total.minus(capOfSmallest).gte(want)) {
      active = active.filter(([k]) => k !== smallest[0])
      continue
    }
    for (const [k, v] of legs) out.set(k, v)
    return out
  }
}

/** GOAL-05: THB amount and units to buy / sell per item to return to target. */
export function buildRebalancePlan(report: DriftReport, opts: RebalanceOptions = {}): RebalancePlan {
  const dcaFirst = !!opts.dcaFirst
  const mode: RebalanceMode = opts.mode ?? 'TARGET'
  const dca = dcaFirst ? Decimal.max(D(opts.monthlyDcaThb), ZERO) : ZERO
  const minLeg = D(opts.minTradeThb)
  const totalAfter = report.totalThb.plus(dca)
  const empty: RebalancePlan = {
    mode,
    needed: report.outOfBand,
    dcaFirst,
    dcaThb: dca,
    trades: [],
    totalSellThb: ZERO,
    totalBuyThb: ZERO,
    dcaOnly: false,
    totalAfterThb: totalAfter,
  }
  if (!report.hasTargets || totalAfter.lte(0)) return empty

  const items = report.items
  const targetValue = (i: DriftItem) => totalAfter.times(i.targetPct).div(HUNDRED)
  const value = new Map(items.map((i) => [i.key, i.valueThb]))
  const dcaBuy = new Map<string, Decimal>()
  const buy = new Map<string, Decimal>()
  const sell = new Map<string, Decimal>()
  const toTarget = new Set<string>()
  const add = (m: Map<string, Decimal>, k: string, v: Decimal) => m.set(k, (m.get(k) ?? ZERO).plus(v))
  const deficits = (skip: Set<string>) =>
    new Map(items.filter((i) => !skip.has(i.key)).map((i) => [i.key, Decimal.max(targetValue(i).minus(value.get(i.key)!), ZERO)]))
  const excesses = (skip: Set<string>) =>
    new Map(items.filter((i) => !skip.has(i.key)).map((i) => [i.key, Decimal.max(value.get(i.key)!.minus(targetValue(i)), ZERO)]))

  // step 1 — new money goes to the underweights
  if (dca.gt(0)) {
    for (const [k, v] of allocateProRata(dca, deficits(new Set()), minLeg)) {
      dcaBuy.set(k, v)
      add(value, k, v)
    }
  }

  // step 2 — whatever is still outside the band goes back to target (TARGET) or just inside the band (BAND)
  const edgePct = mode === 'BAND' ? report.bandPct.times(BAND_CUSHION) : ZERO
  const edgeValue = totalAfter.times(edgePct).div(HUNDRED)
  const over = new Set<string>()
  const under = new Set<string>()
  let sellSum = ZERO
  let buySum = ZERO
  for (const i of items) {
    const drift = pctOf(value.get(i.key)!, totalAfter).minus(i.targetPct)
    if (drift.gt(report.bandPct)) {
      const x = value.get(i.key)!.minus(targetValue(i).plus(edgeValue))
      over.add(i.key)
      sell.set(i.key, x)
      sellSum = sellSum.plus(x)
      toTarget.add(i.key)
    } else if (drift.lt(report.bandPct.neg())) {
      const x = targetValue(i).minus(edgeValue).minus(value.get(i.key)!)
      under.add(i.key)
      buy.set(i.key, x)
      buySum = buySum.plus(x)
      toTarget.add(i.key)
    }
  }
  if (sellSum.gt(buySum)) {
    // sale proceeds beyond the out-of-band buys top up the other underweights
    for (const [k, v] of allocateProRata(sellSum.minus(buySum), deficits(new Set([...under, ...over])), minLeg)) add(buy, k, v)
  } else if (buySum.gt(sellSum)) {
    // out-of-band buys beyond the sale proceeds are funded by trimming the other overweights
    for (const [k, v] of allocateProRata(buySum.minus(sellSum), excesses(new Set([...under, ...over])), minLeg)) add(sell, k, v)
  }

  const trades: RebalanceTrade[] = []
  for (const i of items) {
    const fromDca = dcaBuy.get(i.key) ?? ZERO
    const net = fromDca.plus(buy.get(i.key) ?? ZERO).minus(sell.get(i.key) ?? ZERO)
    if (net.abs().lt('0.005')) continue
    const unitThb = i.price && i.fxRate ? i.price.times(i.fxRate) : null
    const amount = net.abs()
    trades.push({
      kind: i.kind,
      key: i.key,
      label: i.label,
      action: net.gt(0) ? 'BUY' : 'SELL',
      amountThb: amount,
      fromDcaThb: net.gt(0) ? Decimal.min(fromDca, amount) : ZERO,
      units: unitThb && unitThb.gt(0) ? amount.div(unitThb).toDecimalPlaces(4, Decimal.ROUND_HALF_UP) : null,
      amountNative: i.fxRate && i.fxRate.gt(0) && i.kind === 'INSTRUMENT' ? safeDiv(amount, i.fxRate) : null,
      currency: i.currency,
      targetPct: i.targetPct,
      beforePct: i.actualPct,
      afterPct: pctOf(i.valueThb.plus(net), totalAfter),
      toTarget: toTarget.has(i.key),
      members: i.members.map((m) => m.symbol),
    })
  }
  const rank = (t: RebalanceTrade) => (t.action === 'SELL' ? 0 : 1)
  trades.sort((a, b) => rank(a) - rank(b) || b.amountThb.cmp(a.amountThb))
  const totalSell = sum(trades.filter((t) => t.action === 'SELL').map((t) => t.amountThb))
  const totalBuy = sum(trades.filter((t) => t.action === 'BUY').map((t) => t.amountThb))
  return {
    mode,
    needed: report.outOfBand,
    dcaFirst,
    dcaThb: dca,
    trades,
    totalSellThb: totalSell,
    totalBuyThb: totalBuy,
    dcaOnly: dca.gt(0) && totalSell.isZero(),
    totalAfterThb: totalAfter,
  }
}

/** Convenience for forms: Σ target % of an allocation (must be ≤ 100 — GOAL-03). */
export function targetSumPct(targets: Pick<DriftTarget, 'targetPct'>[]): Decimal {
  return sum(targets.map((t) => D(t.targetPct)))
}

export type AllocationIssue = 'NEGATIVE' | 'OVER_100' | 'DUPLICATE' | 'EMPTY_KEY'

/** GOAL-03 validation of a target allocation: no negatives, no duplicates, Σ ≤ 100. */
export function validateAllocation(targets: DriftTarget[]): AllocationIssue[] {
  const issues = new Set<AllocationIssue>()
  const seen = new Set<string>()
  for (const t of targets) {
    if (!t.key) issues.add('EMPTY_KEY')
    if (D(t.targetPct).lt(0)) issues.add('NEGATIVE')
    const k = `${t.kind}:${t.key}`
    if (seen.has(k)) issues.add('DUPLICATE')
    seen.add(k)
  }
  if (targetSumPct(targets).gt(HUNDRED)) issues.add('OVER_100')
  return [...issues]
}
