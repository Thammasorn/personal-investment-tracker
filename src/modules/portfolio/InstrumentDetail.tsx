'use client'
/** Instrument / holding page (PORT-04, PORT-05): price chart with trades, positions, lots, dividends. */
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { LineChart } from '@mui/x-charts/LineChart'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { ISODate } from '@/domain/dates'
import type { Currency } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatNumber, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import { saveManualPriceAction } from '@/server/portfolio/actions'
import type { InstrumentPageData } from '@/server/portfolio/instrument'
import type { QuickHolding } from '@/server/portfolio/transactions'
import { CHART_COLORS, GAIN, LOSS } from '@/theme/tokens'
import { DateField, DeltaChip, EmptyState, FormDialog, type InstrumentOption, Money, NumberField, Pct, SectionCard, SortCell, StatCard, useTableView } from '@/ui'
import { portfolioMessages } from './messages'
import { rangeStart, thin, type RangeKey } from './meta'
import { RangeToggle } from './RangeToggle'
import { QuickAddDialog } from './QuickAddDialog'
import type { TxFormPortfolio } from './TransactionFormDialog'
import { Glyph } from '@/ui/Glyph'
import { Term } from '@/ui/Term'

const tableSx = { '& td, & th': { py: 1 }, '& tr:last-child td': { borderBottom: 0 } } as const
const hideXs = { display: { xs: 'none', sm: 'table-cell' } } as const

/** Header buttons: add a transaction for this instrument, and manual price entry when it has no feed. */
export function InstrumentActions({
  data,
  portfolios,
}: {
  data: InstrumentPageData
  portfolios: TxFormPortfolio[]
  /** kept for callers; quick add loads its own holdings */
  holdings?: QuickHolding[]
}) {
  const t = useT(portfolioMessages)
  const router = useRouter()
  const [dialog, setDialog] = useState<'tx' | 'price' | null>(null)
  const [date, setDate] = useState<ISODate>(data.today)
  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const ins = data.instrument
  const option: InstrumentOption = { id: ins.id, symbol: ins.symbol, name: ins.name, market: ins.market, currency: ins.currency, assetClass: ins.assetClass }
  // prefer a portfolio that already holds it, then one in the right currency
  const pf =
    data.holdings[0]?.portfolioId ?? portfolios.find((p) => data.portfolioIds.includes(p.id))?.id ?? portfolios.find((p) => p.currency === ins.currency)?.id

  const savePrice = async () => {
    setBusy(true)
    const res = await saveManualPriceAction({ instrumentId: ins.id, date, price })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    toast.success(t.insPriceSaved)
    setDialog(null)
    router.refresh()
  }

  return (
    <>
      <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setDialog('tx')} data-testid="instrument-add-tx">
        {t.addTx}
      </Button>
      {ins.manualPrice && (
        <Button
          variant="outlined"
          color="inherit"
          startIcon={<EditOutlinedIcon />}
          onClick={() => {
            setDate(data.today)
            setPrice(data.price ? String(data.price) : '')
            setErrors({})
            setDialog('price')
          }}
          data-testid="manual-price"
        >
          {t.insManualPrice}
        </Button>
      )}
      {/* quick add, already on this instrument; "กรอกแบบละเอียด" inside it opens the full form */}
      <QuickAddDialog open={dialog === 'tx'} onClose={() => setDialog(null)} portfolioId={pf} instrument={option} />
      <FormDialog
        open={dialog === 'price'}
        onClose={() => setDialog(null)}
        title={t.insManualTitle}
        onSubmit={savePrice}
        submitLabel={t.save}
        cancelLabel={t.cancel}
        busy={busy}
        disabled={!(Number(price) > 0)}
        maxWidth="xs"
      >
        <Typography variant="body2" color="text.secondary">
          {t.insManualHelp}
        </Typography>
        <DateField
          label={t.date}
          value={date}
          onChange={(v) => setDate(v)}
          error={!!errors.date}
          helperText={errors.date}
          max={data.today}
        />
        <NumberField
          label={t.txPrice}
          value={price}
          onValueChange={setPrice}
          unit={ins.currency === 'USD' ? '$' : '฿'}
          autoFocus
          error={!!errors.price}
          helperText={errors.price}
          slotProps={{ htmlInput: { 'data-testid': 'manual-price-input' } }}
        />
      </FormDialog>
    </>
  )
}

/** Close price over time with a ▲ for every buy and a ▼ for every sale. */
function PriceChart({ data }: { data: InstrumentPageData }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const [range, setRange] = useState<RangeKey>(data.markers.length ? 'ALL' : '1Y')
  const currency = data.instrument.currency

  const { points, buys, sells } = useMemo(() => {
    const from = rangeStart(range, data.today)
    const pts = thin(from ? data.series.filter((p) => p.date >= from) : data.series)
    const buys: (number | null)[] = pts.map(() => null)
    const sells: (number | null)[] = pts.map(() => null)
    // place each trade on the first chart point on/after its date (points may be thinned)
    for (const m of data.markers) {
      if (from && m.date < from) continue
      const i = pts.findIndex((p) => p.date >= m.date)
      if (i < 0) continue
      ;(m.side === 'BUY' ? buys : sells)[i] = m.price > 0 ? m.price : pts[i]!.close
    }
    return { points: pts, buys, sells }
  }, [data, range])

  const first = points[0]
  const last = points[points.length - 1]
  const change = first && last && first.close > 0 ? (last.close / first.close - 1) * 100 : null
  const fmt = (v: number | null) => (v === null ? '' : formatMoney(v, { currency, dp: v < 10 ? 4 : 2 }))

  return (
    <SectionCard title={t.insPriceChart} sx={{ height: '100%' }}>
      {points.length < 2 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
          {t.insNoPrices}
          {(data.series).length >= 2 && (
            <Box component="span" sx={{ display: 'flex', justifyContent: 'center', mt: 1.5 }}>
              <RangeToggle value={range} onChange={setRange} />
            </Box>
          )}
        </Typography>
      ) : (
        <>
          <Stack direction="row" sx={{ alignItems: 'center', mb: 0.5, flexWrap: 'wrap', gap: 1 }}>
            <DeltaChip value={change} />
            <Typography variant="caption" color="text.secondary">
              {formatDate(first!.date, locale, 'short')} – {formatDate(last!.date, locale, 'short')}
            </Typography>
            <Box sx={{ ml: 'auto' }}>
              <RangeToggle value={range} onChange={setRange} />
            </Box>
          </Stack>
          <Box sx={{ mx: -1 }}>
            <LineChart
              height={260}
              margin={{ left: 0, right: 12, top: 12, bottom: 0 }}
              xAxis={[
                {
                  scaleType: 'point',
                  data: points.map((p) => p.date),
                  valueFormatter: (d: string) => formatDate(d, locale, 'short'),
                  tickInterval: (_v: unknown, i: number) => i % Math.max(1, Math.ceil(points.length / 5)) === 0,
                  disableLine: true,
                  disableTicks: true,
                },
              ]}
              yAxis={[{ valueFormatter: (v: number) => formatNumber(v, v < 10 ? 2 : 0), disableLine: true, disableTicks: true, width: 44 }]}
              series={[
                { id: 'close', label: t.insPriceChart, data: points.map((p) => p.close), color: CHART_COLORS[0], showMark: false, valueFormatter: fmt },
                { id: 'buy', label: t.insBuyMarker, data: buys, color: GAIN, shape: 'triangle', showMark: ({ index }) => buys[index] !== null, valueFormatter: fmt },
                { id: 'sell', label: t.insSellMarker, data: sells, color: LOSS, shape: 'diamond', showMark: ({ index }) => sells[index] !== null, valueFormatter: fmt },
              ]}
              grid={{ horizontal: true }}
              slotProps={{ legend: { position: { vertical: 'bottom', horizontal: 'center' } } }}
              sx={{
                '& .MuiLineChart-line[data-series="buy"], & .MuiLineChart-line[data-series="sell"]': { display: 'none' },
                '& .MuiLineChart-mark[data-series="buy"], & .MuiLineChart-mark[data-series="sell"]': { strokeWidth: 2 },
                '& .MuiChartsGrid-line': { stroke: 'var(--pt-border)' },
              }}
            />
          </Box>
        </>
      )}
    </SectionCard>
  )
}

/** Everything below the header: stats, chart, positions, lots and dividends. */
export function InstrumentBody({ data }: { data: InstrumentPageData }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const ins = data.instrument
  const cur: Currency = ins.currency
  const tot = data.totals
  const usd = cur === 'USD'
  const holdingsView = useTableView(data.holdings, {
    sort: { portfolio: (h) => h.portfolioName, qty: (h) => h.quantity, avgCost: (h) => h.avgCost, pnl: (h) => h.unrealizedThb },
  })
  const lotsView = useTableView(data.lots, {
    sort: { date: (l) => l.date, remaining: (l) => l.remaining, cost: (l) => l.unitCost, gain: (l) => l.gainPct },
    descFirst: ['date'],
  })
  const dividendsView = useTableView(data.dividends, {
    sort: { date: (d) => d.date, portfolio: (d) => d.portfolioName, gross: (d) => d.amount, tax: (d) => d.tax, net: (d) => d.net },
    descFirst: ['date'],
  })

  return (
    <>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label={t.insLastPrice}
            value={data.price !== null ? <Money value={data.price} currency={cur} dp={data.price < 10 ? 4 : 2} /> : '–'}
            footer={
              data.dayChangePct !== null ? (
                <span>
                  {t.insDayChange} <Pct value={data.dayChangePct} />
                </span>
              ) : data.priceDate ? (
                formatDate(data.priceDate, locale)
              ) : undefined
            }
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label={t.insTotalHeld}
            value={tot ? <Money value={tot.valueThb} dp={0} /> : '–'}
            footer={
              tot ? (
                <span className="tnum">
                  {formatQty(tot.quantity)} {t.units}
                  {usd ? (
                    <>
                      {' · '}
                      <Money value={tot.valueNative} currency="USD" dp={0} />
                    </>
                  ) : null}
                </span>
              ) : (
                t.insNotHeld
              )
            }
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label={t.unrealized}
            value={
              tot ? (
                <>
                  <Money value={tot.unrealizedThb} sign colored dp={0} /> <Pct value={tot.unrealizedPct} sx={{ fontSize: '0.85rem', fontWeight: 600 }} />
                </>
              ) : (
                '–'
              )
            }
            footer={
              tot ? (
                usd ? (
                  <span title={t.fxSplitHelp}>
                    {t.priceEffect} <Money value={tot.priceEffectThb} sign colored dp={0} /> · {t.fxEffect} <Money value={tot.fxEffectThb} sign colored dp={0} />
                  </span>
                ) : (
                  <span>
                    {t.insAvgCost} <Money value={tot.avgCost} currency={cur} dp={tot.avgCost < 10 ? 4 : 2} />
                  </span>
                )
              ) : undefined
            }
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label={<Term k="yieldOnCost">{t.insYieldOnCost}</Term>}
            value={tot ? <Pct value={tot.yieldOnCostPct} colored={false} sign={false} /> : '–'}
            footer={
              tot ? (
                <span title={t.insYieldHelp}>
                  {t.insTrailingYield} <Pct value={tot.trailingYieldOnCostPct} colored={false} sign={false} />
                </span>
              ) : undefined
            }
          />
        </Grid>
      </Grid>

      <Box sx={{ mb: 2 }}>
        <PriceChart data={data} />
      </Box>

      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <SectionCard title={t.insPosition} dense sx={{ height: '100%' }}>
            {data.holdings.length === 0 ? (
              <EmptyState compact icon="👀" title={t.insNotHeld} description={t.insNotHeldDesc} />
            ) : (
              <TableContainer>
                <Table size="small" sx={tableSx}>
                  <TableHead>
                    <TableRow>
                      <SortCell view={holdingsView} col="portfolio" sx={{ pl: 2.5 }}>
                        {t.txPortfolio}
                      </SortCell>
                      <SortCell view={holdingsView} col="qty" align="right">
                        {t.hQty}
                      </SortCell>
                      <SortCell view={holdingsView} col="avgCost" align="right" sx={hideXs}>
                        {t.hAvgCost}
                      </SortCell>
                      <SortCell view={holdingsView} col="pnl" align="right" sx={{ pr: 2.5 }}>
                        {t.hPnl}
                      </SortCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {holdingsView.rows.map((h) => (
                      <TableRow key={h.portfolioId} hover>
                        <TableCell sx={{ pl: 2.5 }}>
                          <Box component={Link} href={routes.portfolio(h.portfolioId)} sx={{ color: 'text.primary', fontWeight: 600, textDecoration: 'none' }}>
                            {h.portfolioName}
                          </Box>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            <Money value={h.valueThb} dp={0} /> · {formatNumber(h.weightPct, 1)}%
                          </Typography>
                        </TableCell>
                        <TableCell align="right" className="tnum">
                          {formatQty(h.quantity)}
                        </TableCell>
                        <TableCell align="right" sx={hideXs}>
                          <Money value={h.avgCost} currency={cur} dp={h.avgCost < 10 ? 4 : 2} />
                        </TableCell>
                        <TableCell align="right" sx={{ pr: 2.5 }}>
                          <Money value={h.unrealizedThb} sign colored dp={0} />
                          <Pct value={h.unrealizedPct} sx={{ display: 'block', fontSize: '0.75rem' }} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
            <Stack direction="row" sx={{ justifyContent: 'center', py: 1, borderTop: '1px solid var(--pt-border)' }}>
              <Button component={Link} href={routes.transactions({ instrumentId: ins.id })} size="small">
                {t.insSeeTx}
              </Button>
            </Stack>
          </SectionCard>
        </Grid>

        <Grid size={{ xs: 12, lg: 6 }}>
          <SectionCard title={t.insLots} subtitle={t.insLotsHelp} dense sx={{ height: '100%' }}>
            {data.lots.length === 0 ? (
              <EmptyState compact icon="🧺" title={t.insNotHeld} />
            ) : (
              <TableContainer>
                <Table size="small" sx={tableSx}>
                  <TableHead>
                    <TableRow>
                      <SortCell view={lotsView} col="date" sx={{ pl: 2.5 }}>
                        {t.insLotDate}
                      </SortCell>
                      <SortCell view={lotsView} col="remaining" align="right">
                        {t.insLotRemaining}
                      </SortCell>
                      <SortCell view={lotsView} col="cost" align="right" sx={hideXs}>
                        {t.insLotCost}
                      </SortCell>
                      <SortCell view={lotsView} col="gain" align="right" sx={{ pr: 2.5 }}>
                        {t.insLotGain}
                      </SortCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {lotsView.rows.map((l) => (
                      <TableRow key={`${l.portfolioId}:${l.txId}`}>
                        <TableCell sx={{ pl: 2.5 }}>
                          <span className="tnum">{formatDate(l.date, locale)}</span>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {data.holdings.length > 1 ? l.portfolioName : null}
                            {l.originDate !== l.date ? `${data.holdings.length > 1 ? ' · ' : ''}${t.insLotOrigin} ${formatDate(l.originDate, locale)}` : null}
                          </Typography>
                        </TableCell>
                        <TableCell align="right" className="tnum">
                          {formatQty(l.remaining)}
                          {l.remaining !== l.quantity && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                              / {formatQty(l.quantity)}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell align="right" sx={hideXs}>
                          <Money value={l.unitCost} currency={cur} dp={l.unitCost < 10 ? 4 : 2} />
                        </TableCell>
                        <TableCell align="right" sx={{ pr: 2.5 }}>
                          <Pct value={l.gainPct} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </SectionCard>
        </Grid>
      </Grid>

      {/* nothing received yet → one quiet line instead of a full-width empty card */}
      {data.dividends.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, px: 1 }} data-testid="ins-no-dividends">
          <Glyph icon="💸" /> {t.insNoDividends}
        </Typography>
      ) : (
      <SectionCard
        title={t.insDividends}
        action={tot && tot.dividendsNetThb > 0 ? <Money value={tot.dividendsNetThb} dp={0} sx={{ fontWeight: 600 }} /> : undefined}
        dense
        sx={{ mb: 2 }}
      >
        {(
          <TableContainer>
            <Table size="small" sx={tableSx}>
              <TableHead>
                <TableRow>
                  <SortCell view={dividendsView} col="date" sx={{ pl: 2.5 }}>
                    {t.date}
                  </SortCell>
                  <SortCell view={dividendsView} col="portfolio" sx={hideXs}>
                    {t.txPortfolio}
                  </SortCell>
                  <SortCell view={dividendsView} col="gross" align="right" sx={hideXs}>
                    {t.divGross}
                  </SortCell>
                  <SortCell view={dividendsView} col="tax" align="right" sx={hideXs}>
                    {t.divTax}
                  </SortCell>
                  <SortCell view={dividendsView} col="net" align="right" sx={{ pr: 2.5 }}>
                    {t.divNet}
                  </SortCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {dividendsView.rows.slice(0, 40).map((d) => (
                  <TableRow key={d.id}>
                    <TableCell sx={{ pl: 2.5, whiteSpace: 'nowrap' }} className="tnum">
                      {formatDate(d.date, locale)}
                    </TableCell>
                    <TableCell sx={hideXs}>{d.portfolioName}</TableCell>
                    <TableCell align="right" sx={hideXs}>
                      <Money value={d.amount} currency={cur} />
                    </TableCell>
                    <TableCell align="right" sx={hideXs}>
                      <Money value={d.tax} currency={cur} sx={{ color: 'text.secondary' }} />
                    </TableCell>
                    <TableCell align="right" sx={{ pr: 2.5 }}>
                      <Money value={d.net} currency={cur} sx={{ fontWeight: 600 }} />
                      {usd && <Money value={d.netThb} sx={{ display: 'block', fontSize: '0.75rem', color: 'text.secondary' }} />}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </SectionCard>
      )}
    </>
  )
}
