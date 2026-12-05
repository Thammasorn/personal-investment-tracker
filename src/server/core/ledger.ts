/** Loads the CONFIRMED ledger from Postgres in the shape the domain engine expects. */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, portfolios, transactions } from '@/db/schema'
import { D } from '@/domain/money'
import type { LedgerTx } from '@/domain/positions'

export type PortfolioRow = typeof portfolios.$inferSelect
export type InstrumentRow = typeof instruments.$inferSelect
export type TransactionRow = typeof transactions.$inferSelect

export function toLedgerTx(row: TransactionRow, seq: number): LedgerTx {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    instrumentId: row.instrumentId,
    type: row.type,
    tradeDate: row.tradeDate,
    quantity: row.quantity === null ? null : D(row.quantity),
    price: row.price === null ? null : D(row.price),
    amount: row.amount === null ? null : D(row.amount),
    fee: D(row.fee),
    tax: D(row.tax),
    currency: row.currency,
    fxRate: D(row.fxRate),
    linkGroupId: row.linkGroupId,
    splitRatio: typeof row.meta?.splitRatio === 'number' ? row.meta.splitRatio : null,
    seq,
  }
}

export type LoadedLedger = {
  portfolios: PortfolioRow[]
  txs: LedgerTx[]
  /** raw rows in the same order as `txs` */
  rows: TransactionRow[]
  instruments: Map<string, InstrumentRow>
}

/**
 * All active (non-archived) portfolios of a user with their CONFIRMED transactions (BR-08:
 * PENDING_CONFIRM drafts never touch positions) and the instruments they reference.
 */
export async function loadLedger(
  userId: string,
  opts: { portfolioIds?: string[]; includeArchived?: boolean } = {},
): Promise<LoadedLedger> {
  const pfs = await db
    .select()
    .from(portfolios)
    .where(
      and(
        eq(portfolios.userId, userId),
        opts.includeArchived ? undefined : isNull(portfolios.archivedAt),
        opts.portfolioIds ? inArray(portfolios.id, opts.portfolioIds.length ? opts.portfolioIds : ['00000000-0000-0000-0000-000000000000']) : undefined,
      ),
    )
    .orderBy(asc(portfolios.position), asc(portfolios.createdAt))
  if (pfs.length === 0) return { portfolios: [], txs: [], rows: [], instruments: new Map() }

  const rows = await db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.status, 'CONFIRMED'),
        inArray(
          transactions.portfolioId,
          pfs.map((p) => p.id),
        ),
      ),
    )
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt), asc(transactions.id))

  const instrumentIds = [...new Set(rows.map((r) => r.instrumentId).filter((x): x is string => !!x))]
  const instRows = instrumentIds.length
    ? await db.select().from(instruments).where(inArray(instruments.id, instrumentIds))
    : []

  return {
    portfolios: pfs,
    rows,
    txs: rows.map((r, i) => toLedgerTx(r, i)),
    instruments: new Map(instRows.map((i) => [i.id, i])),
  }
}
