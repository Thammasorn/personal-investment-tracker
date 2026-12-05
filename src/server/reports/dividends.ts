/**
 * RPT-02 — dividend report: monthly bars for a year, yearly totals, per-holding table with
 * withholding tax and yield on cost. Source: CONFIRMED DIVIDEND transactions (ledger), valued
 * in THB at each payment's own FX rate.
 */
import type { ISODate } from '@/domain/dates'
import type { Currency } from '@/domain/enums'
import { D, sum, toNum } from '@/domain/money'
import {
  dividendsByHolding,
  dividendsByMonth,
  dividendsByYear,
  totalDividends,
  trailingTwelveMonths,
  yieldOnCost,
  type DividendRecord,
} from '@/domain/returns'
import { loadLedger } from '@/server/core/ledger'
import { getValuation } from '@/server/core/valuation'

export type DividendMonth = { month: string; gross: number; tax: number; net: number; count: number }

export type DividendHoldingRow = {
  key: string
  portfolioId: string
  portfolioName: string
  instrumentId: string | null
  symbol: string
  name: string
  currency: Currency
  count: number
  grossThb: number
  taxThb: number
  netThb: number
  /** withholding tax ÷ gross, % */
  taxRatePct: number
  /** cost of the current position, THB (0 when sold) */
  costThb: number
  /** this year's net dividends ÷ current cost, % */
  yieldOnCostPct: number | null
  stillHeld: boolean
  lastPaid: ISODate
}

export type DividendReport = {
  year: number
  years: number[]
  today: ISODate
  totals: { gross: number; tax: number; net: number; count: number }
  /** same months of the previous year, for the "vs last year" line */
  previousYearNet: number
  months: DividendMonth[]
  byYear: { year: number; gross: number; tax: number; net: number }[]
  holdings: DividendHoldingRow[]
  /** this year's net ÷ cost of the dividend-paying holdings still held, % */
  yieldOnCostPct: number | null
  /** trailing twelve months, net THB */
  ttmNet: number
}

export async function getDividendReport(userId: string, year: number): Promise<DividendReport> {
  const [ledger, valuation] = await Promise.all([loadLedger(userId), getValuation(userId)])
  const today = valuation.today
  const pfName = new Map(ledger.portfolios.map((p) => [p.id, p.name]))

  const records: (DividendRecord & { portfolioId: string; instrumentId: string | null; currency: Currency })[] = []
  for (const r of ledger.txs) {
    if (r.type !== 'DIVIDEND') continue
    const fx = r.fxRate
    records.push({
      date: r.tradeDate,
      holdingKey: `${r.portfolioId}:${r.instrumentId ?? '-'}`,
      grossThb: D(r.amount).times(fx),
      taxThb: r.tax.times(fx),
      portfolioId: r.portfolioId,
      instrumentId: r.instrumentId,
      currency: r.currency,
    })
  }

  const holdingBy = new Map<string, (typeof valuation.portfolios)[number]['holdings'][number]>(
    valuation.portfolios.flatMap((p) => p.holdings.map((h) => [`${p.id}:${h.instrumentId}`, h] as [string, typeof h])),
  )
  const meta = new Map(records.map((r) => [r.holdingKey, r]))
  const lastPaid = new Map<string, ISODate>()
  for (const r of records) if (r.date.startsWith(String(year)) && (lastPaid.get(r.holdingKey) ?? '') < r.date) lastPaid.set(r.holdingKey, r.date)

  const holdings: DividendHoldingRow[] = dividendsByHolding(records, year).map((h) => {
    const m = meta.get(h.holdingKey)!
    const held = holdingBy.get(h.holdingKey)
    const inst = m.instrumentId ? ledger.instruments.get(m.instrumentId) : undefined
    const costThb = held?.costThb ?? 0
    const yoc = yieldOnCost(h.net, costThb)
    return {
      key: h.holdingKey,
      portfolioId: m.portfolioId,
      portfolioName: pfName.get(m.portfolioId) ?? '',
      instrumentId: m.instrumentId,
      symbol: inst?.symbol ?? held?.symbol ?? '—',
      name: inst?.name ?? held?.name ?? '',
      currency: m.currency,
      count: h.count,
      grossThb: toNum(h.gross, 2),
      taxThb: toNum(h.tax, 2),
      netThb: toNum(h.net, 2),
      taxRatePct: h.gross.gt(0) ? toNum(h.tax.div(h.gross).times(100), 2) : 0,
      costThb,
      yieldOnCostPct: yoc === null ? null : toNum(yoc, 2),
      stillHeld: !!held && held.quantity > 0,
      lastPaid: lastPaid.get(h.holdingKey) ?? `${year}-01-01`,
    }
  })

  const total = totalDividends(records.filter((r) => r.date.startsWith(String(year))))
  const prevCutoff = `${year - 1}${today.slice(4)}`
  const prev = totalDividends(records.filter((r) => r.date.startsWith(String(year - 1)) && (year < Number(today.slice(0, 4)) || r.date <= prevCutoff)))
  const paying = holdings.filter((h) => h.stillHeld)
  const payingCost = sum(paying.map((h) => h.costThb))
  const payingNet = sum(paying.map((h) => h.netThb))
  const yoc = yieldOnCost(payingNet, payingCost)

  const years = [...new Set([...records.map((r) => Number(r.date.slice(0, 4))), Number(today.slice(0, 4)), year])].sort((a, b) => b - a)

  return {
    year,
    years,
    today,
    totals: { gross: toNum(total.gross, 2), tax: toNum(total.tax, 2), net: toNum(total.net, 2), count: total.count },
    previousYearNet: toNum(prev.net, 2),
    months: dividendsByMonth(records, year).map((m) => ({
      month: m.month,
      gross: toNum(m.gross, 2),
      tax: toNum(m.tax, 2),
      net: toNum(m.net, 2),
      count: m.count,
    })),
    byYear: dividendsByYear(records).map((y) => ({ year: y.year, gross: toNum(y.gross, 2), tax: toNum(y.tax, 2), net: toNum(y.net, 2) })),
    holdings,
    yieldOnCostPct: yoc === null ? null : toNum(yoc, 2),
    ttmNet: toNum(trailingTwelveMonths(records, today).net, 2),
  }
}
