/**
 * TAX — public server contract. STUB bodies: the TAX module replaces them (keep names/signatures)
 * and adds `getTaxSummary(userId, taxYear)` for the dashboard / AI snapshot.
 */
import type { ISODate } from '@/domain/dates'

export type SellWarning = {
  code: 'HOLDING_PERIOD' | 'AGE_RULE' | 'NO_CONFIG'
  severity: 'WARN' | 'BLOCK'
  message: string
  /** units of this sale that would break the rule */
  unitsAffected?: number
  eligibleFrom?: ISODate
}

/**
 * TAX-08: called by the transaction form BEFORE saving a SELL / SWITCH_OUT. Returns warnings
 * when the sale would breach a tax-saving fund's holding rule (per the year's config).
 * `switchToInstrumentId` is set for a switch: staying inside the same fund type is allowed.
 */
export async function checkSellWarning(
  _userId: string,
  _input: {
    portfolioId: string
    instrumentId: string
    quantity: number
    tradeDate: ISODate
    switchToInstrumentId?: string | null
  },
): Promise<SellWarning[]> {
  return []
}
