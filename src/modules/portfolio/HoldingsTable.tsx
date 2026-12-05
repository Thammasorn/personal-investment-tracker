'use client'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import Box from '@mui/material/Box'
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
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatPct, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { HoldingView, PortfolioView } from '@/server/core/valuation'
import { Money, PastelChip, Pct } from '@/ui'
import { portfolioMessages } from './messages'

const priceDp = (p: number) => (p < 100 ? 4 : 2)

function Head({ label, help }: { label: string; help?: string }) {
  if (!help) return <>{label}</>
  return (
    <Tooltip title={help}>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4, cursor: 'help' }}>
        {label}
        <InfoOutlinedIcon sx={{ fontSize: 13 }} />
      </Box>
    </Tooltip>
  )
}

/**
 * PORT-04 / PORT-05: one row per holding — quantity, average cost, price + date, value,
 * unrealized ฿ / %, weight, day change, drawdown. USD holdings show USD and THB, and split the
 * THB gain into the part from the share price and the part from the exchange rate.
 */
export function HoldingsTable({ portfolio }: { portfolio: PortfolioView }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const usd = portfolio.currency === 'USD'
  const rows = portfolio.holdings

  const name = (h: HoldingView) => (
    <Box sx={{ minWidth: 0 }}>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
        <Typography
          component={Link}
          href={routes.instrument(h.instrumentId)}
          variant="body2"
          sx={{ fontWeight: 700, color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
        >
          {h.symbol}
        </Typography>
        {h.stale && <PastelChip tone="butter">{t.staleBadge}</PastelChip>}
      </Stack>
      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', maxWidth: { xs: 190, md: 210 } }}>
        {h.name}
      </Typography>
    </Box>
  )
  const priceLine = (h: HoldingView) => (
    <>
      <Box component="span" className="tnum">
        {formatMoney(h.price, { currency: h.currency, dp: priceDp(h.price) })}
      </Box>
      <Typography variant="caption" color={h.stale ? 'var(--pt-butter-fg)' : 'text.secondary'} sx={{ display: 'block' }}>
        {h.priceDate ? formatDate(h.priceDate, locale, 'dayMonth') : t.noPrice}
      </Typography>
    </>
  )
  const fxSplit = (h: HoldingView) =>
    h.currency === 'USD' ? (
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', whiteSpace: 'nowrap' }} className="tnum">
        {t.priceEffect} <Money value={h.priceEffectThb} sign colored compact dp={1} /> · {t.fxEffect} <Money value={h.fxEffectThb} sign colored compact dp={1} />
      </Typography>
    ) : null

  return (
    <>
      {/* desktop */}
      <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
        <Table size="small" sx={{ '& td, & th': { py: 1.1, px: 1.25 }, '& tr:last-child td': { borderBottom: 0 } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ pl: '20px !important' }}>{t.hSymbol}</TableCell>
              <TableCell align="right">{t.hQty}</TableCell>
              <TableCell align="right">{t.hAvgCost}</TableCell>
              <TableCell align="right">{t.hPrice}</TableCell>
              <TableCell align="right">{t.hValue}</TableCell>
              <TableCell align="right">
                <Head label={t.hPnl} help={usd ? t.fxSplitHelp : undefined} />
              </TableCell>
              <TableCell align="right">{t.hWeight}</TableCell>
              <TableCell align="right">{t.hDay}</TableCell>
              <TableCell align="right" sx={{ pr: '20px !important' }}>
                <Head label={t.hDrawdown} help={t.hDrawdownHelp} />
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((h) => (
              <TableRow key={h.instrumentId} hover>
                <TableCell sx={{ pl: '20px !important' }}>{name(h)}</TableCell>
                <TableCell align="right" className="tnum">
                  {formatQty(h.quantity)}
                </TableCell>
                <TableCell align="right" className="tnum">
                  {formatMoney(h.avgCost, { currency: h.currency, dp: priceDp(h.avgCost) })}
                </TableCell>
                <TableCell align="right">{priceLine(h)}</TableCell>
                <TableCell align="right">
                  <Money value={h.valueThb} sx={{ fontWeight: 600 }} />
                  {h.currency === 'USD' && <Money value={h.valueNative} currency="USD" sx={{ display: 'block', fontSize: '0.75rem', color: 'text.secondary' }} />}
                </TableCell>
                <TableCell align="right">
                  <Money value={h.unrealizedThb} sign colored sx={{ fontWeight: 600 }} /> <Pct value={h.unrealizedPct} sx={{ fontSize: '0.8rem' }} />
                  {fxSplit(h)}
                </TableCell>
                <TableCell align="right" className="tnum">
                  {formatPct(h.weightPct, { dp: 1 })}
                </TableCell>
                <TableCell align="right">
                  <Pct value={h.dayChangePct} />
                </TableCell>
                <TableCell align="right" sx={{ pr: '20px !important' }}>
                  <Pct value={h.drawdownPct} sign={false} colored={h.drawdownPct <= -10} dp={1} />
                </TableCell>
              </TableRow>
            ))}
            {portfolio.trackCash && (
              <TableRow>
                <TableCell sx={{ pl: '20px !important' }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    💵 {t.cashLine}
                  </Typography>
                </TableCell>
                <TableCell colSpan={3} />
                <TableCell align="right">
                  <Money value={portfolio.cashThb} sx={{ fontWeight: 600 }} />
                  {usd && <Money value={portfolio.cash} currency="USD" sx={{ display: 'block', fontSize: '0.75rem', color: 'text.secondary' }} />}
                </TableCell>
                <TableCell />
                <TableCell align="right" className="tnum">
                  {formatPct(portfolio.valueThb > 0 ? (portfolio.cashThb / portfolio.valueThb) * 100 : 0, { dp: 1 })}
                </TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {/* phone: stacked cards */}
      <Stack sx={{ display: { xs: 'flex', md: 'none' } }} divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
        {rows.map((h) => (
          <Box key={h.instrumentId} sx={{ px: 2, py: 1.5 }}>
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              {name(h)}
              <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                <Money value={h.valueThb} sx={{ fontWeight: 700 }} />
                <Box sx={{ fontSize: '0.8rem' }}>
                  <Money value={h.unrealizedThb} sign colored dp={0} /> <Pct value={h.unrealizedPct} />
                </Box>
              </Box>
            </Stack>
            {fxSplit(h)}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, mt: 1 }}>
              {(
                [
                  [t.hQty, formatQty(h.quantity)],
                  [t.hAvgCost, formatMoney(h.avgCost, { currency: h.currency, dp: priceDp(h.avgCost) })],
                  [`${t.hPrice}${h.priceDate ? ` · ${formatDate(h.priceDate, locale, 'dayMonth')}` : ''}`, formatMoney(h.price, { currency: h.currency, dp: priceDp(h.price) })],
                  [t.hWeight, formatPct(h.weightPct, { dp: 1 })],
                  [t.hDay, <Pct key="d" value={h.dayChangePct} />],
                  [t.hDrawdown, <Pct key="dd" value={h.drawdownPct} sign={false} colored={h.drawdownPct <= -10} dp={1} />],
                ] as const
              ).map(([label, value]) => (
                <Box key={label} sx={{ minWidth: 0 }}>
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem' }}>
                    {label}
                  </Typography>
                  <Typography variant="body2" className="tnum" noWrap component="div">
                    {value}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>
        ))}
        {portfolio.trackCash && (
          <Stack direction="row" sx={{ px: 2, py: 1.5, justifyContent: 'space-between' }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              💵 {t.cashLine}
            </Typography>
            <Money value={portfolio.cashThb} sx={{ fontWeight: 700 }} />
          </Stack>
        )}
      </Stack>
    </>
  )
}
