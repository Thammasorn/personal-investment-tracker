/**
 * What the ledger says about tax-saving funds: purchases per tax year (TAX-02) and the first
 * purchase date per fund type (TAX-04). Only CONFIRMED transactions count (BR-08).
 */
import { cache } from 'react'
import { yearOf, type ISODate } from '@/domain/dates'
import { D, Decimal, ZERO, toNum } from '@/domain/money'
import { loadLedger } from '@/server/core/ledger'

export type TaxPurchase = {
  txId: string
  date: ISODate
  taxYear: number
  portfolioId: string
  portfolioName: string
  instrumentId: string
  symbol: string
  name: string
  amc: string | null
  fundType: string
  units: number
  /** amount paid, fees included, THB */
  amountThb: number
}

export type TaxFacts = {
  purchases: TaxPurchase[]
  /** tax year → fund type → THB bought */
  boughtByYear: Map<number, Map<string, Decimal>>
  /** earliest purchase per fund type */
  firstPurchase: Record<string, ISODate>
}

/**
 * A purchase that earns a deduction is a BUY of an instrument flagged tax-eligible with a
 * fund type. SWITCH_IN moves existing money, so it is not a new purchase. Archived portfolios
 * are included — what was bought this year still counts after the account is closed.
 */
export async function loadTaxFacts(userId: string): Promise<TaxFacts> {
  const loaded = await loadLedger(userId, { includeArchived: true })
  const pfName = new Map(loaded.portfolios.map((p) => [p.id, p.name]))
  const purchases: TaxPurchase[] = []
  const boughtByYear = new Map<number, Map<string, Decimal>>()
  const firstPurchase: Record<string, ISODate> = {}

  for (const row of loaded.rows) {
    if (row.type !== 'BUY' || !row.instrumentId) continue
    const inst = loaded.instruments.get(row.instrumentId)
    if (!inst || !inst.fundType || !inst.taxEligible) continue
    const amount = D(row.quantity).times(D(row.price)).plus(D(row.fee)).plus(D(row.tax)).times(D(row.fxRate))
    const taxYear = yearOf(row.tradeDate)
    let year = boughtByYear.get(taxYear)
    if (!year) boughtByYear.set(taxYear, (year = new Map()))
    year.set(inst.fundType, (year.get(inst.fundType) ?? ZERO).plus(amount))
    const first = firstPurchase[inst.fundType]
    if (!first || row.tradeDate < first) firstPurchase[inst.fundType] = row.tradeDate
    purchases.push({
      txId: row.id,
      date: row.tradeDate,
      taxYear,
      portfolioId: row.portfolioId,
      portfolioName: pfName.get(row.portfolioId) ?? '',
      instrumentId: inst.id,
      symbol: inst.symbol,
      name: inst.name,
      amc: inst.amc,
      fundType: inst.fundType,
      units: toNum(row.quantity, 4),
      amountThb: toNum(amount, 2),
    })
  }
  return { purchases, boughtByYear, firstPurchase }
}

/** Request-memoised variant for pages (several cards on one request share one ledger read). */
export const getTaxFacts = cache(loadTaxFacts)

export function boughtIn(facts: TaxFacts, taxYear: number): Record<string, Decimal> {
  return Object.fromEntries(facts.boughtByYear.get(taxYear) ?? [])
}
