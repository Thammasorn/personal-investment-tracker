import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { TransactionsView } from '@/modules/portfolio/TransactionsView'
import { getMonthlyNet, getQuickAddData, listPendingTransactions, listTransactions, parseTxFilters, parseTxSort } from '@/server/portfolio/transactions'
import { requireUser } from '@/server/session'

export const metadata = { title: 'รายการซื้อขาย' }

/** PORT-03: the ledger of every portfolio, with filters in the URL so views can be linked to. */
export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser()
  const sp = await searchParams
  const filters = parseTxFilters(sp)
  const sort = parseTxSort(sp)
  const pageNo = Math.max(1, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1)
  const [page, pending, quick, inst] = await Promise.all([
    listTransactions(user.id, filters, { page: pageNo, pageSize: 50, sort }),
    // drafts get their own section on top (hidden when the list is filtered to another status)
    !filters.status || filters.status === 'PENDING_CONFIRM' ? listPendingTransactions(user.id, filters.portfolioId) : Promise.resolve([]),
    getQuickAddData(user.id),
    filters.instrumentId ? db.select({ symbol: instruments.symbol }).from(instruments).where(eq(instruments.id, filters.instrumentId)) : Promise.resolve([]),
  ])
  // … so keep them out of the main list
  const rows = page.rows.filter((r) => r.status !== 'PENDING_CONFIRM')
  // month group headers only make sense while the ledger is in date order
  const monthTotals = !sort || sort.key === 'date' ? await getMonthlyNet(user.id, filters, rows.map((r) => r.tradeDate.slice(0, 7))) : undefined
  return (
    <TransactionsView
      page={{ ...page, rows }}
      filters={filters}
      sort={sort}
      pending={pending}
      portfolios={quick.portfolios}
      holdings={quick.holdings}
      today={quick.today}
      instrumentLabel={inst[0]?.symbol ?? null}
      monthTotals={monthTotals}
    />
  )
}
