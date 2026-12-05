/** Test builders for domain unit tests (not used at runtime). */
import type { Currency, TransactionType } from './enums'
import { D, type Num } from './money'
import type { LedgerTx } from './positions'

let seq = 0

export function tx(
  type: TransactionType,
  tradeDate: string,
  fields: {
    portfolioId?: string
    instrumentId?: string | null
    quantity?: Num
    price?: Num
    amount?: Num
    fee?: Num
    tax?: Num
    currency?: Currency
    fxRate?: Num
    linkGroupId?: string
    splitRatio?: number
  } = {},
): LedgerTx {
  seq += 1
  return {
    id: `tx${seq}`,
    portfolioId: fields.portfolioId ?? 'p1',
    instrumentId: fields.instrumentId === undefined ? 'i1' : fields.instrumentId,
    type,
    tradeDate,
    quantity: fields.quantity === undefined ? null : D(fields.quantity),
    price: fields.price === undefined ? null : D(fields.price),
    amount: fields.amount === undefined ? null : D(fields.amount),
    fee: D(fields.fee ?? 0),
    tax: D(fields.tax ?? 0),
    currency: fields.currency ?? 'THB',
    fxRate: D(fields.fxRate ?? 1),
    linkGroupId: fields.linkGroupId ?? null,
    splitRatio: fields.splitRatio ?? null,
    seq,
  }
}
