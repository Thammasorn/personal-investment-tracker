/** Small builders for integration tests. They write straight to the tables via the app `db`. */
import { db } from '@/db'
import { goalAllocations, instruments, portfolios, priceHistory, fxRates, transactions } from '@/db/schema'
import type { AssetClass, Currency, Market, PortfolioType, TransactionType } from '@/domain/enums'

let n = 0
const next = () => ++n

export async function makeInstrument(
  overrides: Partial<typeof instruments.$inferInsert> & { market?: Market; currency?: Currency; assetClass?: AssetClass } = {},
) {
  const i = next()
  const [row] = await db
    .insert(instruments)
    .values({
      symbol: `SYM${i}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      market: 'SET',
      name: `Instrument ${i}`,
      currency: 'THB',
      assetClass: 'EQUITY',
      ...overrides,
    })
    .returning()
  return row!
}

export async function makePortfolio(
  userId: string,
  overrides: Partial<typeof portfolios.$inferInsert> & { type?: PortfolioType } = {},
) {
  const [row] = await db
    .insert(portfolios)
    .values({ userId, type: 'TH_STOCK', name: `Portfolio ${next()}`, currency: 'THB', ...overrides })
    .returning()
  return row!
}

/** GOAL-08: gives a goal a share (%) of a portfolio — the whole portfolio by default. */
export async function makeAllocation(userId: string, portfolioId: string, goalId: string, sharePct: number | string = 100) {
  const [row] = await db
    .insert(goalAllocations)
    .values({ userId, portfolioId, goalId, sharePct: String(sharePct) })
    .returning()
  return row!
}

/** Inserts a CONFIRMED transaction (numbers are converted to numeric strings). */
export async function addTx(
  userId: string,
  portfolioId: string,
  type: TransactionType,
  tradeDate: string,
  f: {
    instrumentId?: string
    quantity?: number | string
    price?: number | string
    amount?: number | string
    fee?: number | string
    tax?: number | string
    currency?: Currency
    fxRate?: number | string
    status?: 'CONFIRMED' | 'PENDING_CONFIRM' | 'CANCELLED'
    linkGroupId?: string
    actionItemId?: string
    meta?: Record<string, unknown>
    note?: string
  } = {},
) {
  const s = (v: number | string | undefined) => (v === undefined ? undefined : String(v))
  const [row] = await db
    .insert(transactions)
    .values({
      userId,
      portfolioId,
      type,
      tradeDate,
      instrumentId: f.instrumentId ?? null,
      quantity: s(f.quantity),
      price: s(f.price),
      amount: s(f.amount),
      fee: s(f.fee) ?? '0',
      tax: s(f.tax) ?? '0',
      currency: f.currency ?? 'THB',
      fxRate: s(f.fxRate) ?? '1',
      status: f.status ?? 'CONFIRMED',
      linkGroupId: f.linkGroupId,
      actionItemId: f.actionItemId,
      meta: f.meta ?? {},
      note: f.note,
    })
    .returning()
  return row!
}

export async function setPrice(instrumentId: string, date: string, close: number | string) {
  await db
    .insert(priceHistory)
    .values({ instrumentId, date, close: String(close), source: 'test' })
    .onConflictDoUpdate({ target: [priceHistory.instrumentId, priceHistory.date], set: { close: String(close) } })
}

export async function setFx(date: string, rate: number | string, pair = 'USDTHB') {
  await db
    .insert(fxRates)
    .values({ pair, date, rate: String(rate), source: 'test' })
    .onConflictDoUpdate({ target: [fxRates.pair, fxRates.date], set: { rate: String(rate) } })
}
