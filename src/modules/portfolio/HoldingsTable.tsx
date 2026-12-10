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
import type { AssetAction } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatPct, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { HoldingView, PortfolioView } from '@/server/core/valuation'
import { ActionChip } from '@/modules/ai/ResearchChips'
import { Money, NoMatch, PastelChip, Pct, SortCell, SortLabel, TableToolbar, useTableView } from '@/ui'
import { portfolioMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const priceDp = (p: number) => (p < 10 ? 4 : 2)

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
 * unrealized gain / %, weight, day change, drawdown. A USD portfolio shows USD first, with the
 * THB value and THB gain (which includes the exchange-rate effect) in a small line below.
 */
/** AI-15: latest AI advice per instrument id (chip next to the symbol). */
export type HoldingAiActions = Record<string, { action: AssetAction; changed: boolean }>

export function HoldingsTable({ portfolio, aiActions }: { portfolio: PortfolioView; aiActions?: HoldingAiActions }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const usd = !!portfolio.native
  const view = useTableView(portfolio.holdings, {
    sort: {
      symbol: (h) => h.symbol,
      qty: (h) => h.quantity,
      avgCost: (h) => h.avgCost,
      price: (h) => h.price,
      value: (h) => (usd ? h.valueNative : h.valueThb),
      pnl: (h) => (usd ? h.unrealizedNative : h.unrealizedThb),
      pnlPct: (h) => (usd ? h.unrealizedNativePct : h.unrealizedPct),
      weight: (h) => h.weightPct,
      day: (h) => h.dayChangePct,
      drawdown: (h) => h.drawdownPct,
    },
    search: (h) => [h.symbol, h.name],
  })
  const rows = view.rows
  // one as-of day for the table — the portfolio's `dataAsOf`, same as its value card — said once in the
  // caption; only a row whose price is from another (Bangkok) day carries its own date
  const commonDate = portfolio.dataAsOf
  const offDate = (h: HoldingView) => !h.dataAsOf || h.dataAsOf !== commonDate
  // the cash line is not a holding: it stays last, and steps aside while searching
  const showCash = portfolio.trackCash && !view.q.trim()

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
        {aiActions?.[h.instrumentId] && aiActions[h.instrumentId]!.action !== 'HOLD' && (
          <Link href={`${routes.instrument(h.instrumentId)}#ai-analysis`} style={{ textDecoration: 'none' }} aria-label="AI">
            <ActionChip action={aiActions[h.instrumentId]!.action} />
          </Link>
        )}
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
      {offDate(h) && (
        <Typography variant="caption" color={h.stale ? 'var(--pt-butter-fg)' : 'text.secondary'} sx={{ display: 'block' }}>
          {h.dataAsOf ? t.priceOlder(formatDate(h.dataAsOf, locale, 'dayMonth')) : t.noPrice}
        </Typography>
      )}
    </>
  )
  const small = { display: 'block', fontSize: '0.75rem', color: 'text.secondary' } as const
  const value = (h: HoldingView, sx: object) =>
    usd ? (
      <>
        <Money value={h.valueNative} currency={h.currency} sx={sx} />
        <Money value={h.valueThb} dp={0} sx={small} />
      </>
    ) : (
      <Money value={h.valueThb} sx={sx} />
    )
  const pnl = (h: HoldingView, sx: object) =>
    usd ? (
      <>
        <Money value={h.unrealizedNative} currency={h.currency} sign colored sx={sx} /> <Pct value={h.unrealizedNativePct} sx={{ fontSize: '0.8rem' }} />
      </>
    ) : (
      <>
        <Money value={h.unrealizedThb} sign colored sx={sx} /> <Pct value={h.unrealizedPct} sx={{ fontSize: '0.8rem' }} />
      </>
    )
  // USD portfolios: the THB gain, which also moves with the exchange rate
  const thbPnl = (h: HoldingView) =>
    usd ? (
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', whiteSpace: 'nowrap' }} className="tnum">
        {t.inThb} <Money value={h.unrealizedThb} sign colored dp={0} /> <Pct value={h.unrealizedPct} dp={1} />
      </Typography>
    ) : null

  return (
    <>
      <TableToolbar
        view={view}
        placeholder={t.holdingsSearch}
        sortOptions={[
          { key: 'symbol', label: t.hSymbol },
          { key: 'value', label: t.hValue },
          { key: 'pnl', label: t.hPnl },
          { key: 'pnlPct', label: t.hPnlPct },
          { key: 'weight', label: t.hWeight },
          { key: 'day', label: t.hDay },
          { key: 'drawdown', label: t.hDrawdown },
        ]}
      />
      {commonDate && rows.length > 0 && (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ px: 2.5, pb: 1 }}>
          {t.pricesClose(formatDate(commonDate, locale))}
        </Typography>
      )}
      {rows.length === 0 && !showCash && <NoMatch view={view} />}

      {/* desktop */}
      <TableContainer sx={{ display: { xs: 'none', md: rows.length || showCash ? 'block' : 'none' } }}>
        <Table size="small" sx={{ '& td, & th': { py: 1.1, px: 1.25 }, '& tr:last-child td': { borderBottom: 0 } }}>
          <TableHead>
            <TableRow>
              <SortCell view={view} col="symbol" sx={{ pl: '20px !important' }}>
                {t.hSymbol}
              </SortCell>
              <SortCell view={view} col="qty" align="right">
                {t.hQty}
              </SortCell>
              <SortCell view={view} col="avgCost" align="right">
                {t.hAvgCost}
              </SortCell>
              <SortCell view={view} col="price" align="right">
                {t.hPrice}
              </SortCell>
              <SortCell view={view} col="value" align="right">
                {t.hValue}
              </SortCell>
              <TableCell align="right" sortDirection={view.sort?.key === 'pnl' || view.sort?.key === 'pnlPct' ? view.sort.dir : false}>
                <SortLabel view={view} col="pnl">
                  <Head label={t.hPnl} help={usd ? t.nativePnlHelp : undefined} />
                </SortLabel>
                <Box component="span" sx={{ mx: 0.5, opacity: 0.5 }}>
                  ·
                </Box>
                <SortLabel view={view} col="pnlPct">
                  %
                </SortLabel>
              </TableCell>
              <SortCell view={view} col="weight" align="right">
                {t.hWeight}
              </SortCell>
              <SortCell view={view} col="day" align="right">
                {t.hDay}
              </SortCell>
              <SortCell view={view} col="drawdown" align="right" sx={{ pr: '20px !important' }}>
                <Head label={t.hDrawdown} help={t.hDrawdownHelp} />
              </SortCell>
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
                <TableCell align="right">{value(h, { fontWeight: 600 })}</TableCell>
                <TableCell align="right">
                  {pnl(h, { fontWeight: 600 })}
                  {thbPnl(h)}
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
            {showCash && (
              <TableRow>
                <TableCell sx={{ pl: '20px !important' }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    <Glyph icon="💵" /> {t.cashLine}
                  </Typography>
                </TableCell>
                <TableCell colSpan={3} />
                <TableCell align="right">
                  {usd ? (
                    <>
                      <Money value={portfolio.cash} currency={portfolio.currency} sx={{ fontWeight: 600 }} />
                      <Money value={portfolio.cashThb} dp={0} sx={small} />
                    </>
                  ) : (
                    <Money value={portfolio.cashThb} sx={{ fontWeight: 600 }} />
                  )}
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
                <Money value={usd ? h.valueNative : h.valueThb} currency={usd ? h.currency : 'THB'} sx={{ fontWeight: 700 }} />
                <Box sx={{ fontSize: '0.8rem' }}>{pnl(h, {})}</Box>
              </Box>
            </Stack>
            {usd && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'right' }} className="tnum">
                <Money value={h.valueThb} dp={0} /> · {t.inThb} <Money value={h.unrealizedThb} sign colored dp={0} /> <Pct value={h.unrealizedPct} dp={1} />
              </Typography>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, mt: 1 }}>
              {(
                [
                  [t.hQty, formatQty(h.quantity)],
                  [t.hAvgCost, formatMoney(h.avgCost, { currency: h.currency, dp: priceDp(h.avgCost) })],
                  [
                    offDate(h) && h.dataAsOf ? `${t.hPrice} · ${formatDate(h.dataAsOf, locale, 'dayMonth')}` : t.hPrice,
                    formatMoney(h.price, { currency: h.currency, dp: priceDp(h.price) }),
                  ],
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
        {showCash && (
          <Stack direction="row" sx={{ px: 2, py: 1.5, justifyContent: 'space-between' }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              <Glyph icon="💵" /> {t.cashLine}
            </Typography>
            <Money value={usd ? portfolio.cash : portfolio.cashThb} currency={usd ? portfolio.currency : 'THB'} sx={{ fontWeight: 700 }} />
          </Stack>
        )}
      </Stack>
    </>
  )
}
