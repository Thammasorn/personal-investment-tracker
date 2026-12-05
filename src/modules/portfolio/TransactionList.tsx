'use client'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import LinkRoundedIcon from '@mui/icons-material/LinkRounded'
import Box from '@mui/material/Box'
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
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import { deleteTransactionAction } from '@/server/portfolio/actions'
import type { TxView } from '@/server/portfolio/transactions'
import { Money, PastelChip, useConfirm } from '@/ui'
import { portfolioMessages } from './messages'
import { TX_TONE } from './meta'

/** Transactions as a table on desktop and stacked cards on phones, with edit / delete. */
export function TransactionList({
  rows,
  onEdit,
  showPortfolio = true,
  readOnly,
}: {
  rows: TxView[]
  onEdit?: (row: TxView) => void
  showPortfolio?: boolean
  readOnly?: boolean
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const confirm = useConfirm()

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
          <LinkRoundedIcon sx={{ fontSize: 15, color: 'text.secondary' }} />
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
  const priceText = (r: TxView) => (r.price !== null ? formatMoney(r.price, { currency: r.currency, dp: Number(r.price) < 100 ? 4 : 2 }) : '–')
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
            <DeleteOutlineRoundedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    )

  return (
    <>
      {/* desktop */}
      <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
        <Table size="small" sx={{ '& td, & th': { py: 1.1 }, '& tr:last-child td': { borderBottom: 0 } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ pl: 2.5 }}>{t.colDate}</TableCell>
              <TableCell>{t.colType}</TableCell>
              <TableCell>{t.colInstrument}</TableCell>
              {showPortfolio && <TableCell>{t.colPortfolio}</TableCell>}
              <TableCell align="right">{t.colQty}</TableCell>
              <TableCell align="right">{t.colPrice}</TableCell>
              <TableCell align="right">{t.colAmount}</TableCell>
              <TableCell>{t.colNote}</TableCell>
              {!readOnly && <TableCell sx={{ pr: 2 }} />}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} hover sx={r.status === 'CANCELLED' ? { opacity: 0.55 } : undefined}>
                <TableCell sx={{ pl: 2.5, whiteSpace: 'nowrap' }} className="tnum">
                  {formatDate(r.tradeDate, locale)}
                </TableCell>
                <TableCell>{typeChip(r)}</TableCell>
                <TableCell>{instrumentCell(r)}</TableCell>
                {showPortfolio && (
                  <TableCell>
                    <Typography
                      component={Link}
                      href={routes.portfolio(r.portfolioId)}
                      variant="body2"
                      noWrap
                      sx={{ display: 'block', maxWidth: 170, color: 'text.secondary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                    >
                      {r.portfolioName}
                    </Typography>
                  </TableCell>
                )}
                <TableCell align="right" className="tnum">
                  {qtyText(r)}
                </TableCell>
                <TableCell align="right" className="tnum">
                  {priceText(r)}
                </TableCell>
                <TableCell align="right">{amountCell(r)}</TableCell>
                <TableCell>
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', maxWidth: 180 }} title={r.note ?? undefined}>
                    {r.note ?? ''}
                  </Typography>
                </TableCell>
                {!readOnly && <TableCell sx={{ pr: 2, width: 84 }}>{actions(r)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      {/* phone */}
      <Stack sx={{ display: { xs: 'flex', md: 'none' } }} divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
        {rows.map((r) => (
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
          </Box>
        ))}
      </Stack>
    </>
  )
}
