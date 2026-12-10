/**
 * Live valuation of everything the user owns — the one service every module reads
 * (PORT-04/05, DASH-01/02, BR-01, BR-04, D-09, D-10).
 *
 * Math is done in Decimal; the returned views carry plain numbers (rounded) for display,
 * charts and ratio logic. Do not re-derive money totals from the numbers — ask this service.
 */
import { sql } from 'drizzle-orm'
import { cache } from 'react'
import { db } from '@/db'
import { addDays, diffDays, startOfYear, todayBkk, type ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market, PortfolioType } from '@/domain/enums'
import { D, Decimal, ZERO, pctOf, safeDiv, toNum } from '@/domain/money'
import { atNativeFx, buildLedger, drawdownPct, valuePosition, type LedgerWarning, type Lot } from '@/domain/positions'
import {
  aggregateSeries,
  bkkDayOfClose,
  dailyReturn,
  summarizeSeries,
  type PeriodChange,
  type SnapshotPoint,
} from '@/domain/snapshots'
import { loadLedger } from './ledger'
import { fxFor, getLatestPrices, getUsdThb } from './prices'
import { getSettings } from './settings'
import { buildNativeSeries, ensureSnapshotsFresh, getSnapshotSeries, getTwrPeaks } from './snapshots'

export type PeriodView = { pnlThb: number; pct: number; since: ISODate | null }
/** Same as PeriodView, P&L in the portfolio currency. */
export type NativePeriodView = { pnl: number; pct: number; since: ISODate | null }

/**
 * PORT-05: a foreign-currency (USD) portfolio measured in its own currency — the ledger folded
 * at FX 1, so price moves only; the exchange-rate effect lives in the THB fields.
 */
export type NativeView = {
  currency: Currency
  /** cash + holdings */
  value: number
  cost: number
  unrealized: number
  unrealizedPct: number
  realized: number
  dividendsNet: number
  interestNet: number
  fees: number
  day: NativePeriodView
  lastMove: NativePeriodView & { date: ISODate | null }
  mtd: NativePeriodView
  ytd: NativePeriodView
  /** ≤ 0, from the all-time TWR-index peak in the portfolio currency */
  drawdownPct: number
}

export type LotView = {
  txId: string
  date: ISODate
  originDate: ISODate
  originTxId: string
  quantity: number
  remaining: number
  unitCost: number
  fx: number
}

export type HoldingView = {
  portfolioId: string
  instrumentId: string
  symbol: string
  name: string
  market: Market
  currency: Currency
  assetClass: AssetClass
  sector: string | null
  fundType: string | null
  taxEligible: boolean
  quantity: number
  /** per unit, instrument currency */
  avgCost: number
  costNative: number
  costThb: number
  price: number
  /** date of the price used (MKT-07) — null when no market price exists (valued at cost) */
  priceDate: ISODate | null
  /**
   * Bangkok day the price used became known (a US close dated D → D+1), capped at today —
   * the same day convention as snapshots and `lastMove.date`. null when valued at cost.
   */
  dataAsOf: ISODate | null
  prevClose: number | null
  dayChangePct: number
  dayChangeThb: number
  dayChangeNative: number
  valueNative: number
  valueThb: number
  unrealizedNative: number
  /** % in the instrument currency (price effect only) */
  unrealizedNativePct: number
  unrealizedThb: number
  /** % in THB (price + FX) */
  unrealizedPct: number
  /** PORT-05 */
  priceEffectThb: number
  fxEffectThb: number
  realizedThb: number
  dividendsNative: number
  dividendsNetThb: number
  /** dividends received ÷ total ever bought, % */
  yieldOnCostPct: number
  /** % of the portfolio's value */
  weightPct: number
  /** % of the user's total value */
  weightOfTotalPct: number
  /** BR-04: ≤ 0, from the highest close since the first purchase */
  drawdownPct: number
  peakPrice: number | null
  firstBuyDate: ISODate | null
  lastTradeDate: ISODate | null
  /** price older than 5 days for a market-priced instrument */
  stale: boolean
  lots: LotView[]
}

export type PortfolioView = {
  id: string
  name: string
  type: PortfolioType
  currency: Currency
  trackCash: boolean
  institution: string | null
  color: string | null
  benchmarkSymbol: string | null
  /** portfolio currency; 0 when cash is not tracked */
  cash: number
  cashThb: number
  valueThb: number
  costThb: number
  unrealizedThb: number
  unrealizedPct: number
  realizedThb: number
  dividendsNetThb: number
  interestNetThb: number
  feesThb: number
  holdings: HoldingView[]
  day: PeriodView
  lastMove: PeriodView & { date: ISODate | null }
  mtd: PeriodView
  ytd: PeriodView
  /** D-10: ≤ 0, from the all-time TWR-index peak */
  drawdownPct: number
  /** % of the user's total value */
  weightOfTotalPct: number
  /**
   * "ข้อมูล ณ วันที่" for this portfolio (MKT-07): the latest Bangkok day among the prices of its
   * market-priced holdings (see `HoldingView.dataAsOf`). Same day convention as the snapshot
   * series and `lastMove.date`, so the label, the last move and the chart agree. null when no
   * holding has a market price (cash-only / manual). Staleness is flagged per holding (`stale`).
   */
  dataAsOf: ISODate | null
  /** oldest raw close date among market-priced holdings — prefer `dataAsOf` for labels */
  priceAsOf: ISODate | null
  hasTransactions: boolean
  /** null for THB portfolios */
  native: NativeView | null
}

export type Valuation = {
  today: ISODate
  usdThb: number
  usdThbDate: ISODate | null
  portfolios: PortfolioView[]
  total: {
    valueThb: number
    costThb: number
    unrealizedThb: number
    unrealizedPct: number
    realizedThb: number
    dividendsNetThb: number
    day: PeriodView
    lastMove: PeriodView & { date: ISODate | null }
    mtd: PeriodView
    ytd: PeriodView
  }
  /**
   * The one "ข้อมูล ณ วันที่" for account-wide screens (MKT-07): the latest `dataAsOf` across
   * portfolios (= across all held, market-priced instruments, in Bangkok days). Pair it with
   * `staleHoldings` for the warning state.
   */
  dataAsOf: ISODate | null
  /** oldest raw close date across all market-priced holdings — prefer `dataAsOf` for labels */
  priceAsOf: ISODate | null
  staleHoldings: { instrumentId: string; symbol: string; priceDate: ISODate | null }[]
  warnings: LedgerWarning[]
}

const STALE_DAYS = 5

const minDate = (a: ISODate, b: ISODate): ISODate => (a < b ? a : b)

const periodView = (p: PeriodChange): PeriodView => ({
  pnlThb: toNum(p.pnlThb, 2),
  pct: toNum(p.pct, 4),
  since: p.since,
})
// the native series reuses SnapshotPoint, so its `pnlThb` is in the portfolio currency
const nativePeriodView = (p: PeriodChange): NativePeriodView => ({
  pnl: toNum(p.pnlThb, 2),
  pct: toNum(p.pct, 4),
  since: p.since,
})

const lotView = (l: Lot): LotView => ({
  txId: l.txId,
  date: l.date,
  originDate: l.originDate,
  originTxId: l.originTxId,
  quantity: toNum(l.quantity, 8),
  remaining: toNum(l.remaining, 8),
  unitCost: toNum(l.unitCost, 6),
  fx: toNum(l.fx, 6),
})

async function peakClosesSince(pairs: { instrumentId: string; since: ISODate }[]): Promise<Map<string, Decimal>> {
  const out = new Map<string, Decimal>()
  if (pairs.length === 0) return out
  const values = sql.join(
    pairs.map((p) => sql`(${p.instrumentId}::uuid, ${p.since}::date)`),
    sql`, `,
  )
  const rows = await db.execute<{ instrument_id: string; since: string; peak: string }>(sql`
    SELECT x.id AS instrument_id, x.since::text AS since, max(ph.close)::text AS peak
    FROM (VALUES ${values}) AS x(id, since)
    JOIN price_history ph ON ph.instrument_id = x.id AND ph.date >= x.since
    GROUP BY x.id, x.since`)
  for (const r of rows as unknown as { instrument_id: string; since: string; peak: string }[]) {
    out.set(`${r.instrument_id}:${r.since}`, D(r.peak))
  }
  return out
}

export type ValuationOptions = {
  portfolioIds?: string[]
  today?: ISODate
  /** skip the snapshot freshness check (jobs that just rebuilt them) */
  skipFreshnessCheck?: boolean
}

export async function computeValuation(userId: string, opts: ValuationOptions = {}): Promise<Valuation> {
  const today = opts.today ?? todayBkk()
  if (!opts.skipFreshnessCheck) await ensureSnapshotsFresh(userId, today)

  const [settings, loaded, usd] = await Promise.all([
    getSettings(userId),
    loadLedger(userId, { portfolioIds: opts.portfolioIds }),
    getUsdThb(),
  ])
  const ledger = buildLedger(loaded.txs, {
    costMethod: settings.costMethod,
    trackCash: (pid) => loaded.portfolios.find((p) => p.id === pid)?.trackCash ?? false,
  })

  const open = ledger.openPositions()
  const instrumentIds = [...new Set(open.map((p) => p.instrumentId))]
  const portfolioIds = loaded.portfolios.map((p) => p.id)
  const [latest, peaks, stored, twrPeaks] = await Promise.all([
    getLatestPrices(instrumentIds),
    peakClosesSince(
      open.filter((p) => p.firstBuyDate).map((p) => ({ instrumentId: p.instrumentId, since: p.firstBuyDate! })),
    ),
    getSnapshotSeries(portfolioIds, addDays(startOfYear(today), -8)),
    getTwrPeaks(portfolioIds),
  ])

  const staleHoldings: Valuation['staleHoldings'] = []
  const liveSeries: SnapshotPoint[][] = []
  const views: PortfolioView[] = []

  for (const pf of loaded.portfolios) {
    const totals = ledger.totalsOf(pf.id)
    const pfFx = fxFor(pf.currency, usd.rate)
    const cash = pf.trackCash ? totals.cash : ZERO
    const cashThb = cash.times(pfFx)

    let value = cashThb
    let cost = cashThb
    let valueNative = cash
    let costNative = cash
    let priceAsOf: ISODate | null = null
    let dataAsOf: ISODate | null = null
    const partial: (Omit<HoldingView, 'weightPct' | 'weightOfTotalPct'> & { _value: Decimal })[] = []

    for (const p of ledger.openPositions(pf.id)) {
      const inst = loaded.instruments.get(p.instrumentId)
      if (!inst) continue
      const quote = latest.get(p.instrumentId)
      const avgCost = safeDiv(p.costNative, p.quantity)
      const price = quote?.close ?? avgCost
      const fx = fxFor(inst.currency, usd.rate)
      const v = valuePosition(p, price, fx)
      const prevClose = quote?.prevClose ?? null
      const dayPct = prevClose && prevClose.gt(0) ? price.div(prevClose).minus(1).times(100) : ZERO
      const dayNative = prevClose ? p.quantity.times(price.minus(prevClose)) : ZERO
      const dayThb = dayNative.times(fx)
      const peak = p.firstBuyDate ? (peaks.get(`${p.instrumentId}:${p.firstBuyDate}`) ?? null) : null
      const marketPriced = !inst.manualPrice && inst.market !== 'CASH'
      const stale = marketPriced && (!quote || diffDays(quote.date, today) > STALE_DAYS)
      if (stale) staleHoldings.push({ instrumentId: inst.id, symbol: inst.symbol, priceDate: quote?.date ?? null })
      if (marketPriced && quote && (!priceAsOf || quote.date < priceAsOf)) priceAsOf = quote.date
      const knownOn = quote ? minDate(bkkDayOfClose(quote.date, inst.market), today) : null
      if (marketPriced && knownOn && (!dataAsOf || knownOn > dataAsOf)) dataAsOf = knownOn

      value = value.plus(v.valueThb)
      cost = cost.plus(p.costThb)
      valueNative = valueNative.plus(v.valueNative)
      costNative = costNative.plus(p.costNative)
      partial.push({
        _value: v.valueThb,
        portfolioId: pf.id,
        instrumentId: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        market: inst.market,
        currency: inst.currency,
        assetClass: inst.assetClass,
        sector: inst.sector,
        fundType: inst.fundType,
        taxEligible: inst.taxEligible,
        quantity: toNum(p.quantity, 8),
        avgCost: toNum(v.avgCost, 6),
        costNative: toNum(p.costNative),
        costThb: toNum(p.costThb),
        price: toNum(price, 6),
        priceDate: quote?.date ?? null,
        dataAsOf: knownOn,
        prevClose: prevClose ? toNum(prevClose, 6) : null,
        dayChangePct: toNum(dayPct),
        dayChangeThb: toNum(dayThb, 2),
        dayChangeNative: toNum(dayNative, 2),
        valueNative: toNum(v.valueNative),
        valueThb: toNum(v.valueThb),
        unrealizedNative: toNum(v.unrealizedNative),
        unrealizedNativePct: toNum(pctOf(v.unrealizedNative, p.costNative)),
        unrealizedThb: toNum(v.unrealizedThb),
        unrealizedPct: toNum(v.unrealizedPct),
        priceEffectThb: toNum(v.priceEffectThb),
        fxEffectThb: toNum(v.fxEffectThb),
        realizedThb: toNum(p.realizedThb),
        dividendsNative: toNum(p.dividendsNative),
        dividendsNetThb: toNum(p.dividendsNetThb),
        yieldOnCostPct: toNum(pctOf(p.dividendsNative, p.totalBoughtNative)),
        drawdownPct: peak ? toNum(drawdownPct(price, peak)) : 0,
        peakPrice: peak ? toNum(peak, 6) : null,
        firstBuyDate: p.firstBuyDate,
        lastTradeDate: p.lastTradeDate,
        stale,
        lots: p.lots.filter((l) => l.remaining.gt(0)).map(lotView),
      })
    }

    // period changes: stored history through yesterday + a live point for today
    const history = (stored.get(pf.id) ?? []).filter((s) => s.date < today)
    const prev = history[history.length - 1]
    const flowToday = ledger.flows
      .filter((f) => f.portfolioId === pf.id && f.date === today)
      .reduce((acc, f) => acc.plus(f.amountThb), ZERO)
    const hasTx = loaded.txs.some((t) => t.portfolioId === pf.id)
    let series: SnapshotPoint[] = history
    if (hasTx) {
      const prevValue = prev ? prev.valueThb : ZERO
      const prevIndex = prev ? prev.twrIndex : D(100)
      series = [
        ...history,
        {
          date: today,
          valueThb: value,
          costThb: cost,
          netFlowThb: flowToday,
          twrIndex: prevIndex.times(dailyReturn(prevValue, value, flowToday).plus(1)),
        },
      ]
    }
    liveSeries.push(series)
    const summary = summarizeSeries(series)
    const liveIndex = series[series.length - 1]?.twrIndex ?? D(100)
    const storedPeak = twrPeaks.get(pf.id)
    const peakIndex = storedPeak ? Decimal.max(D(storedPeak.peak), liveIndex) : liveIndex
    const pfDrawdown = drawdownPct(liveIndex, peakIndex)

    let native: NativeView | null = null
    if (pf.currency !== 'THB' && hasTx) {
      const pfTxs = loaded.txs.filter((t) => t.portfolioId === pf.id)
      const nLedger = buildLedger(atNativeFx(pfTxs), { costMethod: settings.costMethod, trackCash: () => pf.trackCash })
      const nTotals = nLedger.totalsOf(pf.id)
      const nHistory = await buildNativeSeries({
        portfolio: { id: pf.id, currency: pf.currency, trackCash: pf.trackCash },
        txs: pfTxs,
        instruments: loaded.instruments,
        costMethod: settings.costMethod,
        to: addDays(today, -1),
      })
      const nPrev = nHistory[nHistory.length - 1]
      const nFlowToday = nLedger.flows.filter((f) => f.date === today).reduce((acc, f) => acc.plus(f.amountThb), ZERO)
      const nSeries: SnapshotPoint[] = [
        ...nHistory,
        {
          date: today,
          valueThb: valueNative,
          costThb: costNative,
          netFlowThb: nFlowToday,
          twrIndex: (nPrev?.twrIndex ?? D(100)).times(dailyReturn(nPrev?.valueThb ?? ZERO, valueNative, nFlowToday).plus(1)),
        },
      ]
      const n = summarizeSeries(nSeries)
      native = {
        currency: pf.currency,
        value: toNum(valueNative),
        cost: toNum(costNative),
        unrealized: toNum(valueNative.minus(costNative)),
        unrealizedPct: toNum(pctOf(valueNative.minus(costNative), costNative)),
        realized: toNum(nTotals.realizedThb),
        dividendsNet: toNum(nTotals.dividendsNetThb),
        interestNet: toNum(nTotals.interestNetThb),
        fees: toNum(nTotals.feesThb),
        day: nativePeriodView(n.day),
        lastMove: { ...nativePeriodView(n.lastMove), date: n.lastMove.date },
        mtd: nativePeriodView(n.mtd),
        ytd: nativePeriodView(n.ytd),
        drawdownPct: toNum(n.drawdownPct),
      }
    }

    views.push({
      id: pf.id,
      name: pf.name,
      type: pf.type,
      currency: pf.currency,
      trackCash: pf.trackCash,
      institution: pf.institution,
      color: pf.color,
      benchmarkSymbol: pf.benchmarkSymbol,
      cash: toNum(cash),
      cashThb: toNum(cashThb),
      valueThb: toNum(value),
      costThb: toNum(cost),
      unrealizedThb: toNum(value.minus(cost)),
      unrealizedPct: toNum(pctOf(value.minus(cost), cost)),
      realizedThb: toNum(totals.realizedThb),
      dividendsNetThb: toNum(totals.dividendsNetThb),
      interestNetThb: toNum(totals.interestNetThb),
      feesThb: toNum(totals.feesThb),
      holdings: partial
        .sort((a, b) => b._value.cmp(a._value))
        .map(({ _value, ...h }) => ({
          ...h,
          weightPct: toNum(pctOf(_value, value)),
          weightOfTotalPct: 0,
        })),
      day: periodView(summary.day),
      lastMove: { ...periodView(summary.lastMove), date: summary.lastMove.date },
      mtd: periodView(summary.mtd),
      ytd: periodView(summary.ytd),
      drawdownPct: toNum(pfDrawdown),
      weightOfTotalPct: 0,
      dataAsOf,
      priceAsOf,
      hasTransactions: hasTx,
      native,
    })
  }

  const totalValue = views.reduce((acc, v) => acc.plus(v.valueThb), ZERO)
  const totalCost = views.reduce((acc, v) => acc.plus(v.costThb), ZERO)
  for (const v of views) {
    v.weightOfTotalPct = toNum(pctOf(v.valueThb, totalValue))
    for (const h of v.holdings) h.weightOfTotalPct = toNum(pctOf(h.valueThb, totalValue))
  }
  const totalSummary = summarizeSeries(aggregateSeries(liveSeries))
  const allAsOf = views.map((v) => v.priceAsOf).filter((d): d is string => !!d)
  const allDataAsOf = views.map((v) => v.dataAsOf).filter((d): d is string => !!d)

  return {
    today,
    usdThb: toNum(usd.rate, 6),
    usdThbDate: usd.date,
    portfolios: views,
    total: {
      valueThb: toNum(totalValue),
      costThb: toNum(totalCost),
      unrealizedThb: toNum(totalValue.minus(totalCost)),
      unrealizedPct: toNum(pctOf(totalValue.minus(totalCost), totalCost)),
      realizedThb: toNum(views.reduce((acc, v) => acc.plus(v.realizedThb), ZERO)),
      dividendsNetThb: toNum(views.reduce((acc, v) => acc.plus(v.dividendsNetThb), ZERO)),
      day: periodView(totalSummary.day),
      lastMove: { ...periodView(totalSummary.lastMove), date: totalSummary.lastMove.date },
      mtd: periodView(totalSummary.mtd),
      ytd: periodView(totalSummary.ytd),
    },
    dataAsOf: allDataAsOf.length ? allDataAsOf.reduce((a, b) => (a > b ? a : b)) : null,
    priceAsOf: allAsOf.length ? allAsOf.reduce((a, b) => (a < b ? a : b)) : null,
    staleHoldings,
    warnings: ledger.warnings,
  }
}

/**
 * Request-memoised valuation of all active portfolios — use this from pages/layouts so the
 * dashboard, cards and tabs on one request share a single computation.
 */
export const getValuation = cache((userId: string): Promise<Valuation> => computeValuation(userId))

/** Convenience: one portfolio (still computes weights against the whole account). */
export async function getPortfolioView(userId: string, portfolioId: string): Promise<PortfolioView | null> {
  const v = await getValuation(userId)
  return v.portfolios.find((p) => p.id === portfolioId) ?? null
}

/** All holdings of one instrument across portfolios. */
export async function getHoldingsOfInstrument(userId: string, instrumentId: string): Promise<HoldingView[]> {
  const v = await getValuation(userId)
  return v.portfolios.flatMap((p) => p.holdings.filter((h) => h.instrumentId === instrumentId))
}
