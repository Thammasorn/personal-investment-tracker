'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import type { Market } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatNumber } from '@/lib/format'
import type { PriceFreshness } from '@/server/market/status'
import type { PastelName } from '@/theme/tokens'
import { NoMatch, PastelChip, SortCell, TableToolbar, useTableView } from '@/ui'
import { systemMessages, type SystemMessages } from './messages'

const MARKET_TONE: Record<Market, PastelName> = {
  US: 'sky',
  SET: 'mint',
  MAI: 'mint',
  TH_FUND: 'peach',
  CASH: 'grey',
  INDEX: 'lilac',
}
const SOURCE_TONE: Record<string, PastelName> = {
  yahoo: 'lilac',
  finnomena: 'peach',
  sec: 'sky',
  manual: 'grey',
  mock: 'butter',
  synthetic: 'butter',
}

function sourceLabel(t: SystemMessages, source: string | null): string {
  if (!source) return '–'
  return (t.source as Record<string, string>)[source] ?? source
}

function StatusChip({ row, t }: { row: PriceFreshness; t: SystemMessages }) {
  if (!row.marketPriced) return <PastelChip tone="grey">{t.statusManual}</PastelChip>
  if (row.lastDate === null) return <PastelChip tone="coral">{t.statusNoPrice}</PastelChip>
  if (row.stale) return <PastelChip tone="coral">{t.statusStale(row.ageDays ?? 0)}</PastelChip>
  return <PastelChip tone="mint">{t.statusFresh}</PastelChip>
}

/** How much attention a row needs: no price > stale (older = higher) > fresh > priced by hand. */
function statusRank(r: PriceFreshness): number {
  if (!r.marketPriced) return 0
  if (r.lastDate === null) return 4
  if (r.stale) return 2 + Math.min(r.ageDays ?? 0, 9999) / 10000
  return 1
}

const price = (r: PriceFreshness) =>
  r.lastClose === null
    ? '–'
    : `${r.currency === 'USD' ? '$' : '฿'}${formatNumber(r.lastClose, r.market === 'TH_FUND' ? 4 : 2)}`

/** MKT-07: the last stored price of every instrument in use — searchable and sortable. */
export function FreshnessTable({ rows }: { rows: PriceFreshness[] }) {
  const t = useT(systemMessages)
  const locale = useLocale()
  const view = useTableView(rows, {
    sort: {
      symbol: (r) => r.symbol,
      market: (r) => t.market[r.market],
      price: (r) => r.lastClose,
      lastDate: (r) => r.lastDate,
      source: (r) => (r.source ? sourceLabel(t, r.source) : null),
      status: statusRank,
    },
    search: (r) => [r.symbol, r.name],
    descFirst: ['lastDate'],
  })

  return (
    <>
      <TableToolbar
        view={view}
        placeholder={t.freshnessSearch}
        sortOptions={[
          { key: 'symbol', label: t.colSymbol },
          { key: 'market', label: t.colMarket },
          { key: 'lastDate', label: t.colLastDate },
          { key: 'status', label: t.colStatus },
        ]}
      />
      {view.rows.length === 0 && <NoMatch view={view} />}

      {/* phones: stacked rows */}
      <Box
        sx={{ display: { xs: 'block', sm: 'none' }, maxHeight: 432, overflowY: 'auto' }}
        data-testid="freshness-list"
      >
        {view.rows.map((r, i) => (
          <Stack
            key={r.instrumentId}
            direction="row"
            spacing={1.5}
            sx={{
              px: 2.5,
              py: 1.25,
              // the toolbar above (shown from two rows up) already draws the line over the first row
              borderTop: i === 0 && rows.length > 1 ? 0 : 1,
              borderColor: 'divider',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                  {r.symbol}
                </Typography>
                <PastelChip tone={MARKET_TONE[r.market]}>{t.market[r.market]}</PastelChip>
              </Stack>
              <Typography
                variant="caption"
                color="text.secondary"
                noWrap
                sx={{ display: 'block' }}
              >
                {r.lastDate
                  ? `${formatDate(r.lastDate, locale)} · ${sourceLabel(t, r.source)}`
                  : t.noPriceYet}
              </Typography>
            </Box>
            <Stack spacing={0.5} sx={{ alignItems: 'flex-end', flexShrink: 0 }}>
              <Typography variant="body2" className="tnum" sx={{ fontWeight: 600 }}>
                {price(r)}
              </Typography>
              <StatusChip row={r} t={t} />
            </Stack>
          </Stack>
        ))}
      </Box>

      {/* tablet / desktop: table */}
      <TableContainer
        sx={{ display: { xs: 'none', sm: view.rows.length ? 'block' : 'none' }, maxHeight: 520 }}
        data-testid="freshness-table"
      >
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <SortCell view={view} col="symbol" sx={{ pl: 2.5 }}>
                {t.colSymbol}
              </SortCell>
              <SortCell view={view} col="market">
                {t.colMarket}
              </SortCell>
              <SortCell view={view} col="price" align="right">
                {t.colLastPrice}
              </SortCell>
              <SortCell view={view} col="lastDate">
                {t.colLastDate}
              </SortCell>
              <SortCell view={view} col="source">
                {t.colSource}
              </SortCell>
              <SortCell view={view} col="status" sx={{ pr: 2.5 }}>
                {t.colStatus}
              </SortCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {view.rows.map((r) => (
              <TableRow key={r.instrumentId} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                <TableCell sx={{ pl: 2.5, maxWidth: 260 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {r.symbol}
                  </Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    noWrap
                    sx={{ display: 'block' }}
                  >
                    {r.name}
                  </Typography>
                </TableCell>
                <TableCell>
                  <PastelChip tone={MARKET_TONE[r.market]}>{t.market[r.market]}</PastelChip>
                </TableCell>
                <TableCell align="right" className="tnum" sx={{ whiteSpace: 'nowrap' }}>
                  {price(r)}
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  {r.lastDate ? formatDate(r.lastDate, locale) : '–'}
                </TableCell>
                <TableCell>
                  {r.source ? (
                    <PastelChip tone={SOURCE_TONE[r.source] ?? 'grey'}>
                      {sourceLabel(t, r.source)}
                    </PastelChip>
                  ) : (
                    '–'
                  )}
                </TableCell>
                <TableCell sx={{ pr: 2.5 }}>
                  <StatusChip row={r} t={t} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </>
  )
}
