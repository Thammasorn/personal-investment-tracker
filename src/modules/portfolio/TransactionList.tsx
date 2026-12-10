'use client'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { Fragment, useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import { deleteTransactionAction } from '@/server/portfolio/actions'
import { nextSort, type SortState } from '@/lib/table'
import type { MonthNet, TxSortKey, TxView } from '@/server/portfolio/transactions'
import { Money, NoMatch, PastelChip, SortCell, TableToolbar, useConfirm, useTableView, type TableView } from '@/ui'
import { portfolioMessages } from './messages'
import { TX_TONE } from './meta'

type SortKey = TxSortKey | 'note'
/** first click: newest / biggest first — text columns start A→Z */
const DESC_FIRST: readonly SortKey[] = ['date', 'qty', 'price', 'amount']

/**
 * Transactions as a table on desktop and stacked cards on phones, with edit / delete.
 * Click a column header to sort (phones get a "sort by" picker). The rows given are sorted here,
 * unless `sort` + `onSort` are passed: then the caller owns the order (the paged ledger sorts in
 * the database, so the order holds across pages).
 * `searchable` adds a search box over the given rows (symbol, name, type, note) and the "sort by"
 * picker on desktop too; `pageSize` shows that many rows at a time with a "show more" button.
 */
export function TransactionList({
  rows: allRows,
  onEdit,
  showPortfolio = true,
  readOnly,
  sort,
  onSort,
  searchable = false,
  pageSize,
  monthTotals,
}: {
  rows: TxView[]
  onEdit?: (row: TxView) => void
  showPortfolio?: boolean
  readOnly?: boolean
  sort?: SortState<TxSortKey> | null
  onSort?: (sort: SortState<TxSortKey> | null) => void
  /** local rows only — the paged ledger searches in the database */
  searchable?: boolean
  pageSize?: number
  /** month headers ('YYYY-MM' → net cash flow per currency) between rows; shown only while ordered by date */
  monthTotals?: Record<string, MonthNet[]>
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const confirm = useConfirm()
  const num = (v: string | null) => (v === null ? null : Number(v))
  const local = useTableView<TxView, SortKey>(allRows, {
    sort: {
      date: (r) => r.tradeDate,
      type: (r) => t.txTypeShort[r.type],
      symbol: (r) => r.symbol,
      portfolio: (r) => r.portfolioName,
      note: (r) => r.note,
      qty: (r) => (r.type === 'SPLIT' || r.type === 'FX_CONVERT' ? null : num(r.quantity)),
      price: (r) => num(r.price),
      amount: (r) => r.cashEffect,
    },
    search: (r) => [r.symbol ?? t.cash, r.instrumentName, t.txTypeShort[r.type], r.note],
    descFirst: DESC_FIRST,
  })
  const view: TableView<TxView, SortKey> = onSort
    ? {
        ...local,
        rows: allRows,
        sort: sort ?? null,
        setSort: (next) => onSort(next as SortState<TxSortKey> | null),
        toggle: (key) => onSort(nextSort(sort ?? null, key as TxSortKey, DESC_FIRST.includes(key) ? 'desc' : 'asc')),
        choose: (key) => key !== sort?.key && onSort(key === null ? null : { key: key as TxSortKey, dir: DESC_FIRST.includes(key) ? 'desc' : 'asc' }),
      }
    : local
  const [limit, setLimit] = useState(pageSize ?? Infinity)
  const rows = view.rows.slice(0, limit)
  const hidden = view.rows.length - rows.length
  const grouped = !!monthTotals && (!view.sort || view.sort.key === 'date')
  const monthOf = (r: TxView) => r.tradeDate.slice(0, 7)
  const startsMonth = (i: number) => grouped && (i === 0 || monthOf(rows[i - 1]!) !== monthOf(rows[i]!))
  const monthHead = (m: string) => (
    // label and net flow side by side from the left: a right-aligned total ends up past the visible edge
    // when the table is wider than its card (and it wraps per currency on phones)
    <Stack direction="row" sx={{ alignItems: 'baseline', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25 }}>
      <Typography variant="subtitle2" component="span" sx={{ fontWeight: 700 }}>
        {formatDate(`${m}-01`, locale, 'monthYear')}
      </Typography>
      <Typography variant="caption" color="text.secondary" component="span" className="tnum" sx={{ display: 'inline-flex', flexWrap: 'wrap', columnGap: 0.5 }}>
        <span>{t.monthNet}</span>
        {(monthTotals?.[m] ?? []).length === 0
          ? '–'
          : monthTotals![m]!.map((x, k) => (
              <Fragment key={x.currency}>
                {k > 0 && <span aria-hidden>·</span>}
                <Money value={x.net} currency={x.currency} sign colored dp={0} sx={{ fontWeight: 600 }} />
              </Fragment>
            ))}
      </Typography>
    </Stack>
  )
  // sticky below the app's top bar (60 px on phones, 72 px on desktop)
  const stickyHead = { position: 'sticky', top: { xs: 60, md: 72 }, zIndex: 2, bgcolor: 'var(--pt-grey-bg)' } as const

  const remove = async (row: TxView) => {
    const ok = await confirm({
      title: t.deleteTxTitle,
      message: row.linkGroupId ? t.deleteSwitchBody : t.deleteTxBody,
      confirmLabel: t.delete,
      destructive: true,
    })
    if (!ok) return
    const res = await deleteTransactionAction({ id: row.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.deleted)
  }

  const typeChip = (r: TxView) => (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
      <PastelChip tone={TX_TONE[r.type]}>{t.txTypeShort[r.type]}</PastelChip>
      {r.linkGroupId && (
        <Tooltip title={t.linkedSwitch}>
          <LinkOutlinedIcon sx={{ fontSize: 15, color: 'text.secondary' }} />
        </Tooltip>
      )}
      {r.status !== 'CONFIRMED' && <PastelChip tone={r.status === 'PENDING_CONFIRM' ? 'butter' : 'grey'}>{t.txStatus[r.status]}</PastelChip>}
    </Stack>
  )
  const instrumentCell = (r: TxView) =>
    r.instrumentId && r.symbol ? (
      <Box sx={{ minWidth: 0 }}>
        <Typography
          component={Link}
          href={routes.instrument(r.instrumentId)}
          variant="body2"
          sx={{ fontWeight: 600, color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
        >
          {r.symbol}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', maxWidth: 220 }}>
          {r.instrumentName}
        </Typography>
      </Box>
    ) : (
      <Typography variant="body2" color="text.secondary">
        {t.cash}
      </Typography>
    )
  const qtyText = (r: TxView) =>
    r.type === 'SPLIT' && r.splitRatio ? t.splitRatioLabel(r.splitRatio) : r.quantity !== null && r.type !== 'FX_CONVERT' ? formatQty(r.quantity) : '–'
  const priceText = (r: TxView) => (r.price !== null ? formatMoney(r.price, { currency: r.currency, dp: Number(r.price) < 10 ? 4 : 2 }) : '–')
  const amountCell = (r: TxView) =>
    r.cashEffect === null ? (
      <Typography variant="body2" color="text.secondary" component="span">
        –
      </Typography>
    ) : (
      <Money value={r.cashEffect} currency={r.currency} sign colored={r.status === 'CONFIRMED'} sx={{ fontWeight: 600 }} />
    )
  const actions = (r: TxView) =>
    readOnly ? null : (
      <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
        {onEdit && (
          <Tooltip title={t.edit}>
            <IconButton size="small" onClick={() => onEdit(r)} aria-label={t.edit}>
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title={t.delete}>
          <IconButton size="small" onClick={() => remove(r)} aria-label={t.delete}>
            <DeleteOutlineOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    )

  return (
    <>
      <TableToolbar
        view={view}
        searchable={searchable && !onSort}
        placeholder={t.txListSearch}
        sortAlways={searchable}
        sortOptions={[
          { key: 'date', label: t.colDate },
          { key: 'type', label: t.colType },
          { key: 'symbol', label: t.colInstrument },
          { key: 'qty', label: t.colQty },
          { key: 'price', label: t.colPrice },
          { key: 'amount', label: t.colAmount },
        ]}
      />
      {view.rows.length === 0 && view.q.trim() && <NoMatch view={view} />}
      {/* desktop */}
      {/* the table can be wider than its card: it scrolls sideways (month headers stick on phones only) */}
      <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
        <Table size="small" sx={{ '& td, & th': { py: 1.1 }, '& tr:last-child td': { borderBottom: 0 } }}>
          <TableHead>
            <TableRow>
              <SortCell view={view} col="date" sx={{ pl: 2.5 }}>
                {t.colDate}
              </SortCell>
              <SortCell view={view} col="type">
                {t.colType}
              </SortCell>
              <SortCell view={view} col="symbol">
                {t.colInstrument}
              </SortCell>
              {showPortfolio ? (
                <SortCell view={view} col="portfolio">
                  {t.colPortfolio}
                </SortCell>
              ) : onSort ? (
                <TableCell>{t.colNote}</TableCell>
              ) : (
                <SortCell view={view} col="note">
                  {t.colNote}
                </SortCell>
              )}
              <SortCell view={view} col="qty" align="right">
                {t.colQty}
              </SortCell>
              <SortCell view={view} col="price" align="right">
                {t.colPrice}
              </SortCell>
              <SortCell view={view} col="amount" align="right">
                {t.colAmount}
              </SortCell>
              {!readOnly && <TableCell sx={{ pr: 2 }} />}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r, i) => (
              <Fragment key={r.id}>
              {startsMonth(i) && (
                <TableRow>
                  <TableCell colSpan={readOnly ? 7 : 8} sx={{ bgcolor: 'var(--pt-grey-bg)', pl: 2.5, pr: 2, py: '6px !important' }}>
                    {monthHead(monthOf(r))}
                  </TableCell>
                </TableRow>
              )}
              <TableRow hover sx={r.status === 'CANCELLED' ? { opacity: 0.55 } : undefined}>
                <TableCell sx={{ pl: 2.5, whiteSpace: 'nowrap' }} className="tnum">
                  {formatDate(r.tradeDate, locale)}
                </TableCell>
                <TableCell>{typeChip(r)}</TableCell>
                <TableCell>{instrumentCell(r)}</TableCell>
                <TableCell sx={{ maxWidth: 200 }}>
                  {showPortfolio && (
                    <Typography
                      component={Link}
                      href={routes.portfolio(r.portfolioId)}
                      variant="body2"
                      noWrap
                      sx={{ display: 'block', color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                    >
                      {r.portfolioName}
                    </Typography>
                  )}
                  {r.note && (
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }} title={r.note}>
                      {r.note}
                    </Typography>
                  )}
                </TableCell>
                <TableCell align="right" className="tnum">
                  {qtyText(r)}
                </TableCell>
                <TableCell align="right" className="tnum">
                  {priceText(r)}
                </TableCell>
                <TableCell align="right">{amountCell(r)}</TableCell>
                {!readOnly && <TableCell sx={{ pr: 2, width: 84 }}>{actions(r)}</TableCell>}
              </TableRow>
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      {/* phone */}
      <Stack sx={{ display: { xs: 'flex', md: 'none' } }} divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
        {rows.flatMap((r, i) => [
          ...(startsMonth(i)
            ? [
                <Box key={`m-${r.id}`} sx={{ ...stickyHead, px: 2, py: 0.75 }}>
                  {monthHead(monthOf(r))}
                </Box>,
              ]
            : []),
          <Box key={r.id} sx={{ px: 2, py: 1.5, opacity: r.status === 'CANCELLED' ? 0.55 : 1 }}>
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 0.5, flexWrap: 'wrap', rowGap: 0.5 }}>
                  {typeChip(r)}
                  <Typography variant="caption" color="text.secondary" className="tnum">
                    {formatDate(r.tradeDate, locale)}
                  </Typography>
                </Stack>
                {instrumentCell(r)}
              </Box>
              <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                {amountCell(r)}
                {r.quantity !== null && r.price !== null && (
                  <Typography variant="caption" color="text.secondary" className="tnum" sx={{ display: 'block' }}>
                    {qtyText(r)} × {priceText(r)}
                  </Typography>
                )}
                {r.type === 'SPLIT' && (
                  <Typography variant="caption" color="text.secondary" className="tnum" sx={{ display: 'block' }}>
                    {qtyText(r)}
                  </Typography>
                )}
              </Box>
            </Stack>
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 0.25 }}>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
                {[showPortfolio ? r.portfolioName : null, r.note].filter(Boolean).join(' · ')}
              </Typography>
              {actions(r)}
            </Stack>
          </Box>,
        ])}
      </Stack>
      {hidden > 0 && (
        <Stack direction="row" sx={{ justifyContent: 'center', py: 1.5, borderTop: '1px solid var(--pt-border)' }}>
          <Button size="small" onClick={() => setLimit((n) => n + (pageSize ?? hidden))} data-testid="tx-show-more">
            {t.showMoreTx(hidden)}
          </Button>
        </Stack>
      )}
    </>
  )
}
