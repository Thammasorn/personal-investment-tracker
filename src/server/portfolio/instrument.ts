/** Read model of the instrument / holding page (PORT-04, PORT-05). */
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, portfolios, transactions } from '@/db/schema'
import { addDays, type ISODate } from '@/domain/dates'
import type { TransactionType } from '@/domain/enums'
import { D, sum, toNum } from '@/domain/money'
import { getLatestPrices, getPriceSeries } from '@/server/core/prices'
import { getValuation, type HoldingView, type LotView } from '@/server/core/valuation'

export type InstrumentRow = typeof instruments.$inferSelect

export type TradeMarker = { date: ISODate; side: 'BUY' | 'SELL'; price: number; quantity: number; type: TransactionType }

export type DividendRow = {
  id: string
  date: ISODate
  portfolioName: string
  /** gross, instrument currency */
  amount: number
  tax: number
  net: number
  netThb: number
}

export type InstrumentPageData = {
  instrument: InstrumentRow
  today: ISODate
  usdThb: number
  /** latest stored close (also for instruments that are not held) */
  price: number | null
  priceDate: ISODate | null
  prevClose: number | null
  dayChangePct: number | null
  /** daily closes, oldest first */
  series: { date: ISODate; close: number }[]
  markers: TradeMarker[]
  /** one entry per portfolio that holds it now */
  holdings: (HoldingView & { portfolioName: string })[]
  lots: (LotView & { portfolioId: string; portfolioName: string; valueNative: number; gainPct: number })[]
  dividends: DividendRow[]
  totals: {
    quantity: number
    valueNative: number
    valueThb: number
    costNative: number
    costThb: number
    unrealizedNative: number
    unrealizedThb: number
    unrealizedPct: number
    priceEffectThb: number
    fxEffectThb: number
    realizedThb: number
    dividendsNative: number
    dividendsNetThb: number
    /** dividends ÷ everything ever paid for it, % */
    yieldOnCostPct: number
    /** dividends received in the last 12 months ÷ current cost, % */
    trailingYieldOnCostPct: number
    avgCost: number
  } | null
  /** ids of the user's portfolios that ever traded it (for links / forms) */
  portfolioIds: string[]
  stale: boolean
}

const BUY_TYPES: TransactionType[] = ['BUY', 'SWITCH_IN']
const SELL_TYPES: TransactionType[] = ['SELL', 'SWITCH_OUT']

export async function getInstrumentPageData(userId: string, instrumentId: string): Promise<InstrumentPageData | null> {
  const [instrument] = await db.select().from(instruments).where(eq(instruments.id, instrumentId))
  if (!instrument) return null

  const valuation = await getValuation(userId)
  const pfName = new Map(valuation.portfolios.map((p) => [p.id, p.name]))
  const holdings = valuation.portfolios.flatMap((p) =>
    p.holdings.filter((h) => h.instrumentId === instrumentId).map((h) => ({ ...h, portfolioName: p.name })),
  )

  const txRows = await db
    .select({ tx: transactions, portfolioName: portfolios.name })
    .from(transactions)
    .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.instrumentId, instrumentId),
        eq(transactions.status, 'CONFIRMED'),
        inArray(transactions.type, [...BUY_TYPES, ...SELL_TYPES, 'DIVIDEND', 'INTEREST', 'ADJUSTMENT']),
      ),
    )
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt))

  const firstTrade = txRows[0]?.tx.tradeDate
  // chart window: from ~3 months before the first trade (or the last 2 years when never traded)
  const from = firstTrade ? addDays(firstTrade, -90) : addDays(valuation.today, -730)
  const [seriesMap, latestMap] = await Promise.all([
    getPriceSeries([instrumentId], from, valuation.today),
    getLatestPrices([instrumentId]),
  ])
  const series = (seriesMap.get(instrumentId) ?? []).map((p) => ({ date: p.date, close: toNum(p.value, 6) }))
  const latest = latestMap.get(instrumentId)

  const markers: TradeMarker[] = []
  const dividends: DividendRow[] = []
  // everything ever paid for it (same definition as the ledger's totalBoughtNative)
  let bought = D(0)
  for (const { tx, portfolioName } of txRows) {
    if (BUY_TYPES.includes(tx.type) || SELL_TYPES.includes(tx.type) || tx.type === 'ADJUSTMENT') {
      const q = D(tx.quantity)
      if (q.isZero()) continue
      const side = tx.type === 'ADJUSTMENT' ? (q.gt(0) ? 'BUY' : 'SELL') : BUY_TYPES.includes(tx.type) ? 'BUY' : 'SELL'
      if (side === 'BUY') {
        bought = bought.plus(q.times(D(tx.price))).plus(tx.type === 'ADJUSTMENT' ? 0 : D(tx.fee).plus(D(tx.tax)))
      }
      markers.push({ date: tx.tradeDate, side, price: toNum(tx.price, 6), quantity: toNum(q.abs(), 8), type: tx.type })
    } else {
      const gross = D(tx.amount)
      const net = gross.minus(D(tx.tax))
      dividends.push({
        id: tx.id,
        date: tx.tradeDate,
        portfolioName,
        amount: toNum(gross, 2),
        tax: toNum(tx.tax, 2),
        net: toNum(net, 2),
        netThb: toNum(net.times(D(tx.fxRate)), 2),
      })
    }
  }
  dividends.reverse()

  const lots = holdings.flatMap((h) =>
    h.lots.map((l) => ({
      ...l,
      portfolioId: h.portfolioId,
      portfolioName: pfName.get(h.portfolioId) ?? '',
      valueNative: toNum(D(l.remaining).times(h.price), 2),
      gainPct: l.unitCost > 0 ? toNum(D(h.price).div(l.unitCost).minus(1).times(100), 2) : 0,
    })),
  )

  let totals: InstrumentPageData['totals'] = null
  if (holdings.length > 0) {
    const quantity = sum(holdings.map((h) => h.quantity))
    const costNative = sum(holdings.map((h) => h.costNative))
    const costThb = sum(holdings.map((h) => h.costThb))
    const valueThb = sum(holdings.map((h) => h.valueThb))
    const dividendsNative = sum(dividends.map((d) => d.amount))
    const yearAgo = addDays(valuation.today, -365)
    const trailing = sum(dividends.filter((d) => d.date > yearAgo).map((d) => d.amount))
    totals = {
      quantity: toNum(quantity, 8),
      valueNative: toNum(sum(holdings.map((h) => h.valueNative)), 2),
      valueThb: toNum(valueThb, 2),
      costNative: toNum(costNative, 2),
      costThb: toNum(costThb, 2),
      unrealizedNative: toNum(sum(holdings.map((h) => h.unrealizedNative)), 2),
      unrealizedThb: toNum(valueThb.minus(costThb), 2),
      unrealizedPct: costThb.gt(0) ? toNum(valueThb.minus(costThb).div(costThb).times(100), 2) : 0,
      priceEffectThb: toNum(sum(holdings.map((h) => h.priceEffectThb)), 2),
      fxEffectThb: toNum(sum(holdings.map((h) => h.fxEffectThb)), 2),
      realizedThb: toNum(sum(holdings.map((h) => h.realizedThb)), 2),
      dividendsNative: toNum(dividendsNative, 2),
      dividendsNetThb: toNum(sum(holdings.map((h) => h.dividendsNetThb)), 2),
      yieldOnCostPct: bought.gt(0) ? toNum(dividendsNative.div(bought).times(100), 2) : 0,
      trailingYieldOnCostPct: costNative.gt(0) ? toNum(trailing.div(costNative).times(100), 2) : 0,
      avgCost: quantity.gt(0) ? toNum(costNative.div(quantity), 6) : 0,
    }
  }

  const price = latest ? toNum(latest.close, 6) : null
  const prevClose = latest?.prevClose ? toNum(latest.prevClose, 6) : null
  return {
    instrument,
    today: valuation.today,
    usdThb: valuation.usdThb,
    price,
    priceDate: latest?.date ?? null,
    prevClose,
    dayChangePct: latest?.prevClose && latest.prevClose.gt(0) ? toNum(latest.close.div(latest.prevClose).minus(1).times(100), 2) : null,
    series,
    markers,
    holdings,
    lots,
    dividends,
    totals,
    portfolioIds: [...new Set(txRows.map((r) => r.tx.portfolioId))],
    stale: holdings.some((h) => h.stale),
  }
}
