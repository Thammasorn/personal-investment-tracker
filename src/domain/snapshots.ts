/**
 * Daily valuation series + time-weighted return index. Pure (no IO).
 * Feeds DASH-01 (today / MTD / YTD), portfolio drawdown (D-10) and RPT-01 (TWR).
 */
import type { CostMethod, Currency } from './enums'
import { addDays, eachDay, startOfMonth, startOfYear, type ISODate } from './dates'
import { D, Decimal, ZERO, safeDiv } from './money'
import { Ledger, sortLedgerTxs, type LedgerTx } from './positions'

export type SnapshotPoint = {
  date: ISODate
  valueThb: Decimal
  costThb: Decimal
  /** external flow on this date, + in / − out */
  netFlowThb: Decimal
  /** starts at 100 */
  twrIndex: Decimal
}

/**
 * Looks up the last known value on or before a date from an ascending series, moving a
 * cursor forward — O(1) amortised when queried with non-decreasing dates.
 */
export class ForwardFill {
  private i = -1
  constructor(private readonly points: { date: ISODate; value: Decimal }[]) {}
  at(date: ISODate): Decimal | null {
    while (this.i + 1 < this.points.length && this.points[this.i + 1]!.date <= date) this.i++
    return this.i >= 0 ? this.points[this.i]!.value : null
  }
  reset() {
    this.i = -1
  }
}

/**
 * Daily return with intraday flow timing that keeps the index sane:
 *  inflow  (F ≥ 0) is assumed invested at the start of the day → r = (V − V₀ − F) / (V₀ + F)
 *  outflow (F < 0) is assumed taken at the end of the day      → r = (V − V₀ − F) / V₀
 */
export function dailyReturn(prevValue: Decimal, value: Decimal, flow: Decimal): Decimal {
  const base = flow.gte(0) ? prevValue.plus(flow) : prevValue
  if (base.lte(0)) return ZERO
  return value.minus(prevValue).minus(flow).div(base)
}

export type SeriesInput = {
  portfolio: { id: string; currency: Currency; trackCash: boolean }
  /** all CONFIRMED transactions of this portfolio (any order) */
  txs: LedgerTx[]
  costMethod: CostMethod
  from: ISODate
  to: ISODate
  /** last known close on or before `date`; called with non-decreasing dates per instrument */
  priceOn: (instrumentId: string, date: ISODate) => Decimal | null
  /** THB per unit of `currency` on or before `date` */
  fxOn: (currency: Currency, date: ISODate) => Decimal
}

/** Builds one point per calendar day in [from, to]. */
export function buildSnapshotSeries(input: SeriesInput): SnapshotPoint[] {
  const { portfolio, costMethod, from, to, priceOn, fxOn } = input
  const txs = sortLedgerTxs(input.txs.filter((t) => t.portfolioId === portfolio.id))
  const ledger = new Ledger({ costMethod, trackCash: () => portfolio.trackCash })

  const out: SnapshotPoint[] = []
  let cursor = 0
  let flowCursor = 0
  let prevValue = ZERO
  let index = D(100)

  for (const date of eachDay(from, to)) {
    while (cursor < txs.length && txs[cursor]!.tradeDate <= date) ledger.apply(txs[cursor++]!)

    let flow = ZERO
    while (flowCursor < ledger.flows.length) {
      const f = ledger.flows[flowCursor]!
      if (f.date > date) break
      // flows dated before `from` belong to history we are not charting
      if (f.date >= from) flow = flow.plus(f.amountThb)
      flowCursor++
    }

    let value = ZERO
    let cost = ZERO
    for (const p of ledger.openPositions()) {
      const price = priceOn(p.instrumentId, date) ?? safeDiv(p.costNative, p.quantity)
      value = value.plus(p.quantity.times(price).times(fxOn(p.currency, date)))
      cost = cost.plus(p.costThb)
    }
    if (portfolio.trackCash) {
      const cashThb = ledger.totalsOf(portfolio.id).cash.times(fxOn(portfolio.currency, date))
      value = value.plus(cashThb)
      cost = cost.plus(cashThb)
    }

    if (out.length > 0) index = index.times(dailyReturn(prevValue, value, flow).plus(1))
    else if (flow.gt(0)) index = index.times(dailyReturn(ZERO, value, flow).plus(1))
    out.push({ date, valueThb: value, costThb: cost, netFlowThb: flow, twrIndex: index })
    prevValue = value
  }
  return out
}

/** Sums several portfolios' series (aligned by date) and recomputes a combined TWR index. */
export function aggregateSeries(seriesList: SnapshotPoint[][]): SnapshotPoint[] {
  const byDate = new Map<ISODate, { value: Decimal; cost: Decimal; flow: Decimal }>()
  for (const series of seriesList) {
    for (const p of series) {
      const cur = byDate.get(p.date) ?? { value: ZERO, cost: ZERO, flow: ZERO }
      cur.value = cur.value.plus(p.valueThb)
      cur.cost = cur.cost.plus(p.costThb)
      cur.flow = cur.flow.plus(p.netFlowThb)
      byDate.set(p.date, cur)
    }
  }
  const dates = [...byDate.keys()].sort()
  const out: SnapshotPoint[] = []
  let prev = ZERO
  let index = D(100)
  for (const date of dates) {
    const d = byDate.get(date)!
    index = index.times(dailyReturn(prev, d.value, d.flow).plus(1))
    out.push({ date, valueThb: d.value, costThb: d.cost, netFlowThb: d.flow, twrIndex: index })
    prev = d.value
  }
  return out
}

export type PeriodChange = {
  /** date the comparison starts from (exclusive) — null when there is no earlier point */
  since: ISODate | null
  /** P&L in THB over the period, net of external flows */
  pnlThb: Decimal
  /** time-weighted % return over the period */
  pct: Decimal
}

/** Change between the last point on/before `since` and the last point of the series. */
export function changeSince(series: SnapshotPoint[], since: ISODate): PeriodChange {
  const last = series[series.length - 1]
  if (!last) return { since: null, pnlThb: ZERO, pct: ZERO }
  let baseIdx = -1
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i]!.date <= since) {
      baseIdx = i
      break
    }
  }
  const base = baseIdx >= 0 ? series[baseIdx]! : null
  let flows = ZERO
  for (let i = baseIdx + 1; i < series.length; i++) flows = flows.plus(series[i]!.netFlowThb)
  const baseValue = base ? base.valueThb : ZERO
  const baseIndex = base ? base.twrIndex : D(100)
  return {
    since: base ? base.date : null,
    pnlThb: last.valueThb.minus(baseValue).minus(flows),
    pct: safeDiv(last.twrIndex, baseIndex, 1).minus(1).times(100),
  }
}

export type PeriodSummary = {
  asOf: ISODate | null
  valueThb: Decimal
  costThb: Decimal
  /** DASH-01: change on the latest calendar day */
  day: PeriodChange
  /**
   * Most recent day (within a week) on which the value actually moved — what to show on a
   * Sunday or before the market opens, when `day` is flat.
   */
  lastMove: PeriodChange & { date: ISODate | null }
  mtd: PeriodChange
  ytd: PeriodChange
  /** D-10: % below the TWR-index peak (≤ 0) */
  drawdownPct: Decimal
  peakDate: ISODate | null
}

export function summarizeSeries(series: SnapshotPoint[]): PeriodSummary {
  const last = series[series.length - 1]
  const empty: PeriodChange = { since: null, pnlThb: ZERO, pct: ZERO }
  if (!last) {
    return {
      asOf: null,
      valueThb: ZERO,
      costThb: ZERO,
      day: empty,
      lastMove: { ...empty, date: null },
      mtd: empty,
      ytd: empty,
      drawdownPct: ZERO,
      peakDate: null,
    }
  }
  const day = changeSince(series, addDays(last.date, -1))

  let lastMove: PeriodSummary['lastMove'] = { ...day, date: last.date }
  for (let back = 0; back < 7 && series.length - 1 - back >= 1; back++) {
    const i = series.length - 1 - back
    const cur = series[i]!
    const prev = series[i - 1]!
    const pnl = cur.valueThb.minus(prev.valueThb).minus(cur.netFlowThb)
    if (pnl.abs().gt('0.005')) {
      lastMove = {
        since: prev.date,
        date: cur.date,
        pnlThb: pnl,
        pct: safeDiv(cur.twrIndex, prev.twrIndex, 1).minus(1).times(100),
      }
      break
    }
  }

  let peak = ZERO
  let peakDate: ISODate | null = null
  for (const p of series) {
    if (p.twrIndex.gte(peak)) {
      peak = p.twrIndex
      peakDate = p.date
    }
  }
  const drawdown = peak.gt(0) && last.twrIndex.lt(peak) ? last.twrIndex.minus(peak).div(peak).times(100) : ZERO

  return {
    asOf: last.date,
    valueThb: last.valueThb,
    costThb: last.costThb,
    day,
    lastMove,
    mtd: changeSince(series, addDays(startOfMonth(last.date), -1)),
    ytd: changeSince(series, addDays(startOfYear(last.date), -1)),
    drawdownPct: drawdown,
    peakDate,
  }
}
