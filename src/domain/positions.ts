/**
 * Ledger engine — folds CONFIRMED transactions into positions, cash and external flows.
 * Pure (no IO). Covers PORT-03, PORT-04, PORT-05, BR-01, BR-02, D-09.
 *
 * Meaning of each transaction type (all amounts in the transaction currency, which the
 * service layer guarantees equals the portfolio currency):
 *
 *  BUY, SWITCH_IN    +quantity at `price`; cost = quantity×price + fee + tax
 *  SELL, SWITCH_OUT  −quantity at `price`; proceeds = quantity×price − fee − tax
 *  DIVIDEND          `amount` gross, `tax` withheld; cash += amount − tax
 *  INTEREST          like DIVIDEND, instrument optional
 *  DEPOSIT/WITHDRAW  cash ± amount
 *  FEE, TAX_WITHHOLDING  cash −= amount
 *  FX_CONVERT        `amount` THB paid → `quantity` of portfolio currency received (cash += quantity)
 *  SPLIT             quantity ×= meta.splitRatio, unit cost ÷= ratio
 *  ADJUSTMENT        with instrument: quantity delta (±) at `price`, no cash effect (PORT-08)
 *                    without instrument: cash += amount (±)
 *
 * External flows (money crossing the portfolio boundary, THB, + in / − out) feed TWR/XIRR:
 *  trackCash = true   DEPOSIT (+), WITHDRAW (−), FX_CONVERT (+), cash ADJUSTMENT (±)
 *  trackCash = false  BUY/SWITCH_IN (+cost), SELL/SWITCH_OUT (−proceeds), DIVIDEND/INTEREST (−net),
 *                     FEE/TAX_WITHHOLDING (+amount: paid from outside, immediately lost)
 *  both               instrument ADJUSTMENT (± quantity×price)
 *
 * SWITCH_OUT → SWITCH_IN pairs sharing `linkGroupId` carry the original acquisition dates
 * (`originDate`) into the new lots, so tax holding periods survive a fund switch (TAX-04).
 */
import type { CostMethod, Currency, TransactionType } from './enums'
import type { ISODate } from './dates'
import { D, Decimal, ZERO, safeDiv } from './money'

export type LedgerTx = {
  id: string
  portfolioId: string
  instrumentId: string | null
  type: TransactionType
  tradeDate: ISODate
  quantity: Decimal | null
  price: Decimal | null
  amount: Decimal | null
  fee: Decimal
  tax: Decimal
  currency: Currency
  /** THB per 1 unit of `currency` on the trade date (1 for THB). */
  fxRate: Decimal
  linkGroupId?: string | null
  splitRatio?: number | null
  /** stable tiebreak within a day (creation order) */
  seq?: number
}

export type Lot = {
  txId: string
  /** date this lot entered the position */
  date: ISODate
  /** date that counts for holding-period rules (inherited through fund switches) */
  originDate: ISODate
  /** transaction id of the original purchase (inherited through switches) */
  originTxId: string
  quantity: Decimal
  remaining: Decimal
  /** cost per unit in instrument currency, fees included */
  unitCost: Decimal
  /** THB per unit of instrument currency when acquired */
  fx: Decimal
}

export type Position = {
  portfolioId: string
  instrumentId: string
  currency: Currency
  quantity: Decimal
  /** remaining cost basis, instrument currency */
  costNative: Decimal
  /** remaining cost basis in THB at historical FX */
  costThb: Decimal
  realizedNative: Decimal
  realizedThb: Decimal
  /** gross dividends, instrument currency */
  dividendsNative: Decimal
  dividendTaxNative: Decimal
  /** net dividends converted at each payment's FX */
  dividendsNetThb: Decimal
  feesNative: Decimal
  /** total ever bought (cost) — denominator for yield-on-cost */
  totalBoughtNative: Decimal
  firstBuyDate: ISODate | null
  lastTradeDate: ISODate | null
  lots: Lot[]
}

export type ExternalFlow = { portfolioId: string; date: ISODate; amountThb: Decimal; txId: string }

export type PortfolioTotals = {
  cash: Decimal
  realizedThb: Decimal
  dividendsNetThb: Decimal
  interestNetThb: Decimal
  feesThb: Decimal
}

export type LedgerWarning = { txId: string; code: 'OVERSELL' | 'MISSING_FIELD' | 'UNSUPPORTED'; message: string }

export type LedgerOptions = {
  costMethod: CostMethod
  /** per-portfolio cash tracking flag (D-09) */
  trackCash: (portfolioId: string) => boolean
}

const TYPE_ORDER: Partial<Record<TransactionType, number>> = {
  DEPOSIT: 0,
  FX_CONVERT: 0,
  SPLIT: 1,
  SWITCH_OUT: 2,
}

/** Deterministic processing order: date, then type priority, then creation order. */
export function sortLedgerTxs<T extends LedgerTx>(txs: T[]): T[] {
  return [...txs].sort((a, b) => {
    if (a.tradeDate !== b.tradeDate) return a.tradeDate < b.tradeDate ? -1 : 1
    const pa = TYPE_ORDER[a.type] ?? 3
    const pb = TYPE_ORDER[b.type] ?? 3
    if (pa !== pb) return pa - pb
    return (a.seq ?? 0) - (b.seq ?? 0)
  })
}

export const positionKey = (portfolioId: string, instrumentId: string) => `${portfolioId}:${instrumentId}`

type SwitchSlice = { originDate: ISODate; originTxId: string; costShare: Decimal }

/**
 * Incremental ledger: call `apply` with transactions in `sortLedgerTxs` order. The snapshot
 * builder uses this to value the portfolio as of every day without re-folding from scratch.
 */
export class Ledger {
  readonly positions = new Map<string, Position>()
  readonly totals = new Map<string, PortfolioTotals>()
  readonly flows: ExternalFlow[] = []
  readonly warnings: LedgerWarning[] = []
  private readonly switchSlices = new Map<string, SwitchSlice[]>()

  constructor(private readonly opts: LedgerOptions) {}

  totalsOf(portfolioId: string): PortfolioTotals {
    let t = this.totals.get(portfolioId)
    if (!t) {
      t = { cash: ZERO, realizedThb: ZERO, dividendsNetThb: ZERO, interestNetThb: ZERO, feesThb: ZERO }
      this.totals.set(portfolioId, t)
    }
    return t
  }

  private positionOf(tx: LedgerTx): Position {
    const key = positionKey(tx.portfolioId, tx.instrumentId!)
    let p = this.positions.get(key)
    if (!p) {
      p = {
        portfolioId: tx.portfolioId,
        instrumentId: tx.instrumentId!,
        currency: tx.currency,
        quantity: ZERO,
        costNative: ZERO,
        costThb: ZERO,
        realizedNative: ZERO,
        realizedThb: ZERO,
        dividendsNative: ZERO,
        dividendTaxNative: ZERO,
        dividendsNetThb: ZERO,
        feesNative: ZERO,
        totalBoughtNative: ZERO,
        firstBuyDate: null,
        lastTradeDate: null,
        lots: [],
      }
      this.positions.set(key, p)
    }
    return p
  }

  private flow(tx: LedgerTx, amountThb: Decimal) {
    if (amountThb.isZero()) return
    this.flows.push({ portfolioId: tx.portfolioId, date: tx.tradeDate, amountThb, txId: tx.id })
  }

  private warn(tx: LedgerTx, code: LedgerWarning['code'], message: string) {
    this.warnings.push({ txId: tx.id, code, message })
  }

  apply(tx: LedgerTx): void {
    const tracked = this.opts.trackCash(tx.portfolioId)
    const totals = this.totalsOf(tx.portfolioId)
    const fx = tx.fxRate.isZero() ? D(1) : tx.fxRate

    switch (tx.type) {
      case 'BUY':
      case 'SWITCH_IN': {
        if (!tx.instrumentId || !tx.quantity || !tx.price) {
          return this.warn(tx, 'MISSING_FIELD', `${tx.type} needs instrument, quantity and price`)
        }
        const cost = tx.quantity.times(tx.price).plus(tx.fee).plus(tx.tax)
        this.acquire(tx, tx.quantity, cost, fx)
        totals.cash = totals.cash.minus(cost)
        totals.feesThb = totals.feesThb.plus(tx.fee.plus(tx.tax).times(fx))
        if (!tracked) this.flow(tx, cost.times(fx))
        return
      }
      case 'SELL':
      case 'SWITCH_OUT': {
        if (!tx.instrumentId || !tx.quantity || !tx.price) {
          return this.warn(tx, 'MISSING_FIELD', `${tx.type} needs instrument, quantity and price`)
        }
        const sold = this.dispose(tx, tx.quantity, tx.price, tx.fee.plus(tx.tax), fx)
        const proceeds = sold.times(tx.price).minus(tx.fee).minus(tx.tax)
        totals.cash = totals.cash.plus(proceeds)
        totals.feesThb = totals.feesThb.plus(tx.fee.plus(tx.tax).times(fx))
        if (!tracked) this.flow(tx, proceeds.times(fx).neg())
        return
      }
      case 'DIVIDEND':
      case 'INTEREST': {
        const gross = D(tx.amount)
        const net = gross.minus(tx.tax)
        const netThb = net.times(fx)
        if (tx.instrumentId) {
          const p = this.positionOf(tx)
          p.dividendsNative = p.dividendsNative.plus(gross)
          p.dividendTaxNative = p.dividendTaxNative.plus(tx.tax)
          p.dividendsNetThb = p.dividendsNetThb.plus(netThb)
        }
        if (tx.type === 'DIVIDEND') totals.dividendsNetThb = totals.dividendsNetThb.plus(netThb)
        else totals.interestNetThb = totals.interestNetThb.plus(netThb)
        totals.cash = totals.cash.plus(net)
        if (!tracked) this.flow(tx, netThb.neg())
        return
      }
      case 'DEPOSIT': {
        const amt = D(tx.amount)
        totals.cash = totals.cash.plus(amt)
        if (tracked) this.flow(tx, amt.times(fx))
        return
      }
      case 'WITHDRAW': {
        const amt = D(tx.amount)
        totals.cash = totals.cash.minus(amt)
        if (tracked) this.flow(tx, amt.times(fx).neg())
        return
      }
      case 'FEE':
      case 'TAX_WITHHOLDING': {
        const amt = D(tx.amount)
        totals.cash = totals.cash.minus(amt)
        totals.feesThb = totals.feesThb.plus(amt.times(fx))
        if (tx.instrumentId) {
          const p = this.positionOf(tx)
          p.feesNative = p.feesNative.plus(amt)
        }
        if (!tracked) this.flow(tx, amt.times(fx))
        return
      }
      case 'FX_CONVERT': {
        // amount = THB paid, quantity = portfolio currency received
        const received = D(tx.quantity)
        const paidThb = D(tx.amount)
        totals.cash = totals.cash.plus(received)
        if (tracked) this.flow(tx, paidThb.isZero() ? received.times(fx) : paidThb)
        return
      }
      case 'SPLIT': {
        if (!tx.instrumentId || !tx.splitRatio || tx.splitRatio <= 0) {
          return this.warn(tx, 'MISSING_FIELD', 'SPLIT needs instrument and a positive splitRatio')
        }
        const p = this.positionOf(tx)
        const r = D(tx.splitRatio)
        p.quantity = p.quantity.times(r)
        for (const lot of p.lots) {
          lot.quantity = lot.quantity.times(r)
          lot.remaining = lot.remaining.times(r)
          lot.unitCost = lot.unitCost.div(r)
        }
        return
      }
      case 'ADJUSTMENT': {
        if (!tx.instrumentId) {
          const amt = D(tx.amount)
          totals.cash = totals.cash.plus(amt)
          if (tracked) this.flow(tx, amt.times(fx))
          return
        }
        const delta = D(tx.quantity)
        const price = D(tx.price)
        if (delta.gt(0)) {
          this.acquire(tx, delta, delta.times(price), fx)
          this.flow(tx, delta.times(price).times(fx))
        } else if (delta.lt(0)) {
          const sold = this.dispose(tx, delta.abs(), price, ZERO, fx)
          this.flow(tx, sold.times(price).times(fx).neg())
        }
        return
      }
      default:
        this.warn(tx, 'UNSUPPORTED', `Unsupported transaction type ${String(tx.type)}`)
    }
  }

  private acquire(tx: LedgerTx, quantity: Decimal, cost: Decimal, fx: Decimal) {
    const p = this.positionOf(tx)
    const unitCost = safeDiv(cost, quantity)
    p.quantity = p.quantity.plus(quantity)
    p.costNative = p.costNative.plus(cost)
    p.costThb = p.costThb.plus(cost.times(fx))
    p.totalBoughtNative = p.totalBoughtNative.plus(cost)
    p.feesNative = p.feesNative.plus(tx.fee).plus(tx.tax)
    p.firstBuyDate ??= tx.tradeDate
    p.lastTradeDate = tx.tradeDate

    // Inherit acquisition dates through a linked fund switch.
    const slices = tx.type === 'SWITCH_IN' && tx.linkGroupId ? this.switchSlices.get(tx.linkGroupId) : undefined
    if (slices && slices.length > 0) {
      const totalShare = slices.reduce((acc, s) => acc.plus(s.costShare), ZERO)
      let assigned = ZERO
      slices.forEach((s, i) => {
        const isLast = i === slices.length - 1
        const q = isLast
          ? quantity.minus(assigned)
          : quantity.times(safeDiv(s.costShare, totalShare, 0))
        assigned = assigned.plus(q)
        if (q.lte(0)) return
        p.lots.push({
          txId: tx.id,
          date: tx.tradeDate,
          originDate: s.originDate,
          originTxId: s.originTxId,
          quantity: q,
          remaining: q,
          unitCost,
          fx,
        })
      })
      this.switchSlices.delete(tx.linkGroupId!)
    } else {
      p.lots.push({
        txId: tx.id,
        date: tx.tradeDate,
        originDate: tx.tradeDate,
        originTxId: tx.id,
        quantity,
        remaining: quantity,
        unitCost,
        fx,
      })
    }
  }

  /** Returns the quantity actually removed (clamped to what is held). */
  private dispose(tx: LedgerTx, quantity: Decimal, price: Decimal, costs: Decimal, fx: Decimal): Decimal {
    const p = this.positionOf(tx)
    let qty = quantity
    if (qty.gt(p.quantity)) {
      this.warn(
        tx,
        'OVERSELL',
        `Sold ${qty.toFixed()} but only ${p.quantity.toFixed()} held — clamped`,
      )
      qty = p.quantity
    }
    if (qty.lte(0)) return ZERO

    // Lots are always consumed first-in-first-out (also how Thai tax funds are redeemed).
    let left = qty
    let fifoCostNative = ZERO
    let fifoCostThb = ZERO
    const slices: SwitchSlice[] = []
    for (const lot of p.lots) {
      if (left.lte(0)) break
      if (lot.remaining.lte(0)) continue
      const take = Decimal.min(lot.remaining, left)
      lot.remaining = lot.remaining.minus(take)
      left = left.minus(take)
      const c = take.times(lot.unitCost)
      fifoCostNative = fifoCostNative.plus(c)
      fifoCostThb = fifoCostThb.plus(c.times(lot.fx))
      slices.push({ originDate: lot.originDate, originTxId: lot.originTxId, costShare: take })
    }
    if (tx.type === 'SWITCH_OUT' && tx.linkGroupId) {
      this.switchSlices.set(tx.linkGroupId, [...(this.switchSlices.get(tx.linkGroupId) ?? []), ...slices])
    }

    let costRemovedNative: Decimal
    let costRemovedThb: Decimal
    if (this.opts.costMethod === 'FIFO') {
      costRemovedNative = fifoCostNative
      costRemovedThb = fifoCostThb
    } else {
      const ratio = safeDiv(qty, p.quantity)
      costRemovedNative = p.costNative.times(ratio)
      costRemovedThb = p.costThb.times(ratio)
    }

    const proceeds = qty.times(price).minus(costs)
    const realizedNative = proceeds.minus(costRemovedNative)
    const realizedThb = proceeds.times(fx).minus(costRemovedThb)

    p.quantity = p.quantity.minus(qty)
    p.costNative = p.costNative.minus(costRemovedNative)
    p.costThb = p.costThb.minus(costRemovedThb)
    p.realizedNative = p.realizedNative.plus(realizedNative)
    p.realizedThb = p.realizedThb.plus(realizedThb)
    p.feesNative = p.feesNative.plus(costs)
    p.lastTradeDate = tx.tradeDate
    if (p.quantity.isZero()) {
      // fully closed: clear rounding dust, and restart the holding period on the next buy
      p.costNative = ZERO
      p.costThb = ZERO
      p.firstBuyDate = null
      p.lots = p.lots.filter((l) => l.remaining.gt(0))
    }
    this.totalsOf(tx.portfolioId).realizedThb = this.totalsOf(tx.portfolioId).realizedThb.plus(realizedThb)
    return qty
  }

  openPositions(portfolioId?: string): Position[] {
    return [...this.positions.values()].filter(
      (p) => p.quantity.gt(0) && (!portfolioId || p.portfolioId === portfolioId),
    )
  }
}

/**
 * The same transactions at FX 1, so a fold yields every "THB" amount (cost, realized, dividends,
 * flows, cash) in the portfolio's own currency — the native view of a USD portfolio. FX_CONVERT's
 * THB leg is dropped, so its flow becomes the foreign amount received.
 */
export function atNativeFx<T extends LedgerTx>(txs: T[]): T[] {
  return txs.map((t) => ({ ...t, fxRate: D(1), amount: t.type === 'FX_CONVERT' ? ZERO : t.amount }))
}

/** One-shot fold of a whole ledger. */
export function buildLedger(txs: LedgerTx[], opts: LedgerOptions): Ledger {
  const ledger = new Ledger(opts)
  for (const tx of sortLedgerTxs(txs)) ledger.apply(tx)
  return ledger
}

/* ───────────────────────────── valuation of one position ───────────────────────────── */

export type PositionValue = {
  valueNative: Decimal
  valueThb: Decimal
  avgCost: Decimal
  /** THB per unit of instrument currency, cost-weighted */
  avgFx: Decimal
  unrealizedNative: Decimal
  unrealizedThb: Decimal
  unrealizedPct: Decimal
  /** PORT-05: THB P&L caused by the price move … */
  priceEffectThb: Decimal
  /** … and by the exchange-rate move. priceEffect + fxEffect = unrealizedThb */
  fxEffectThb: Decimal
}

/** BR-01: value THB = price × quantity × FX of the same day. */
export function valuePosition(p: Position, price: Decimal, fxNow: Decimal): PositionValue {
  const valueNative = p.quantity.times(price)
  const valueThb = valueNative.times(fxNow)
  const unrealizedNative = valueNative.minus(p.costNative)
  return {
    valueNative,
    valueThb,
    avgCost: safeDiv(p.costNative, p.quantity),
    avgFx: safeDiv(p.costThb, p.costNative, fxNow),
    unrealizedNative,
    unrealizedThb: valueThb.minus(p.costThb),
    unrealizedPct: safeDiv(valueThb.minus(p.costThb), p.costThb).times(100),
    priceEffectThb: unrealizedNative.times(fxNow),
    fxEffectThb: p.costNative.times(fxNow).minus(p.costThb),
  }
}

/** BR-04 / D-10: drawdown (≤ 0, %) of `current` from `peak`. */
export function drawdownPct(current: Decimal, peak: Decimal): Decimal {
  if (peak.lte(0) || current.gte(peak)) return ZERO
  return current.minus(peak).div(peak).times(100)
}
