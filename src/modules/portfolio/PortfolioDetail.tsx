'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined'
import MoreHorizOutlinedIcon from '@mui/icons-material/MoreHorizOutlined'
import SyncAltOutlinedIcon from '@mui/icons-material/SyncAltOutlined'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Tabs from '@mui/material/Tabs'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useState } from 'react'
import type { ISODate } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { PortfolioView } from '@/server/core/valuation'
import type { IncomeSummary, QuickHolding, TxView } from '@/server/portfolio/transactions'
import { EmptyState, Money, NoMatch, PastelChip, SectionCard, SortCell, TableToolbar, useTableView } from '@/ui'
import { HoldingsTable, type HoldingAiActions } from './HoldingsTable'
import { portfolioMessages } from './messages'
import { PendingSection } from './PendingSection'
import { PortfolioFormDialog, type PortfolioFormValue } from './PortfolioFormDialog'
import { QuickAddDialog } from './QuickAddDialog'
import { SnapshotUpdateDialog } from './SnapshotUpdateDialog'
import { TransactionFormDialog, type TxFormPortfolio } from './TransactionFormDialog'
import { TransactionList } from './TransactionList'

type TabKey = 'holdings' | 'transactions' | 'dividends'

/**
 * Header of the portfolio page: one primary "บันทึกรายการ" (quick add, scoped to this portfolio — the full
 * form is one tap away inside it) and a ⋯ menu for the rest, so the row never wraps around a lone button.
 */
export function PortfolioActions({
  portfolio,
  form,
  goals,
  today,
}: {
  portfolio: PortfolioView
  form: PortfolioFormValue
  goals: { id: string; name: string; icon: string | null }[]
  /** kept for callers; quick add loads its own data */
  portfolios?: TxFormPortfolio[]
  holdings?: QuickHolding[]
  today: ISODate
}) {
  const t = useT(portfolioMessages)
  const [dialog, setDialog] = useState<'tx' | 'snapshot' | 'edit' | null>(null)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const pickFromMenu = (d: 'snapshot' | 'edit') => {
    setMenu(null)
    setDialog(d)
  }
  return (
    <>
      <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setDialog('tx')} data-testid="add-transaction">
        {t.addTx}
      </Button>
      <IconButton aria-label={t.moreActions} onClick={(e) => setMenu(e.currentTarget)} data-testid="portfolio-more" sx={{ border: '1px solid var(--pt-border)' }}>
        <MoreHorizOutlinedIcon />
      </IconButton>
      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem onClick={() => pickFromMenu('snapshot')} data-testid="snapshot-update">
          <ListItemIcon>
            <SyncAltOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t.snapshotUpdate}</ListItemText>
        </MenuItem>
        <MenuItem component={Link} href={routes.strategy(portfolio.id)} onClick={() => setMenu(null)}>
          <ListItemIcon>
            <FlagOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t.strategy}</ListItemText>
        </MenuItem>
        <MenuItem component={Link} href={routes.importCsv(portfolio.id)} onClick={() => setMenu(null)}>
          <ListItemIcon>
            <UploadFileOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t.importCsv}</ListItemText>
        </MenuItem>
        <MenuItem onClick={() => pickFromMenu('edit')} data-testid="edit-portfolio">
          <ListItemIcon>
            <EditOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t.editPortfolio}</ListItemText>
        </MenuItem>
      </Menu>
      <QuickAddDialog open={dialog === 'tx'} onClose={() => setDialog(null)} portfolioId={portfolio.id} />
      <SnapshotUpdateDialog open={dialog === 'snapshot'} onClose={() => setDialog(null)} portfolio={portfolio} today={today} />
      <PortfolioFormDialog open={dialog === 'edit'} onClose={() => setDialog(null)} initial={form} goals={goals} leaveOnRemove />
    </>
  )
}

/** Holdings / Transactions / Dividends tabs of one portfolio. */
export function PortfolioTabs({
  portfolio,
  transactions,
  transactionTotal,
  pending,
  income,
  portfolios,
  holdings,
  today,
  aiActions,
}: {
  portfolio: PortfolioView
  transactions: TxView[]
  transactionTotal: number
  pending: TxView[]
  income: IncomeSummary
  portfolios: TxFormPortfolio[]
  holdings: QuickHolding[]
  today: ISODate
  /** AI-15: latest AI advice per instrument */
  aiActions?: HoldingAiActions
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const [tab, setTab] = useState<TabKey>('holdings')
  const [editing, setEditing] = useState<TxView | null>(null)
  // empty states start the first entry right here instead of sending the user to find a button
  const [adding, setAdding] = useState<'BUY' | 'DEPOSIT' | 'DIVIDEND' | 'snapshot' | null>(null)
  const [quick, setQuick] = useState(false)
  const firstType = portfolio.trackCash && portfolio.holdings.length === 0 ? 'DEPOSIT' : 'BUY'
  // USD portfolios total their income in USD (every transaction is in the portfolio currency)
  const ccy = portfolio.native?.currency ?? 'THB'
  const net = (x: { net: number; netThb: number }) => (portfolio.native ? x.net : x.netThb)
  const maxYear = Math.max(1, ...income.byYear.map((y) => Math.abs(net(y))))
  const divView = useTableView(income.rows, {
    sort: {
      date: (r) => r.date,
      symbol: (r) => r.symbol || t.txTypeShort.INTEREST,
      gross: (r) => r.amount,
      tax: (r) => r.tax,
      net: (r) => r.net,
    },
    search: (r) => [r.symbol || t.txTypeShort.INTEREST],
    descFirst: ['date'],
  })

  return (
    <>
      <PendingSection drafts={pending} today={today} onEdit={setEditing} />
      <SectionCard dense sx={{ mb: 2 }}>
        <Tabs value={tab} onChange={(_e, v: TabKey) => setTab(v)} sx={{ px: 2, pt: 1.5 }}>
          <Tab value="holdings" label={`${t.tabHoldings} (${portfolio.holdings.length})`} />
          <Tab value="transactions" label={`${t.tabTransactions} (${transactionTotal})`} data-testid="tab-transactions" />
          <Tab value="dividends" label={t.tabDividends} data-testid="tab-dividends" />
        </Tabs>

        {tab === 'holdings' &&
          (portfolio.holdings.length === 0 && !(portfolio.trackCash && portfolio.hasTransactions) ? (
            <EmptyState
              icon="🪴"
              title={t.holdingsEmptyTitle}
              description={t.holdingsEmptyDesc}
              action={
                <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'center' }}>
                    <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setAdding(firstType)} data-testid="empty-add-first">
                      {t.startFirstTx}
                    </Button>
                    <Button variant="outlined" startIcon={<SyncAltOutlinedIcon />} onClick={() => setAdding('snapshot')} data-testid="empty-snapshot">
                      {t.snapshotUpdate}
                    </Button>
                    <Button component={Link} href={routes.importCsv(portfolio.id)} variant="outlined" startIcon={<UploadFileOutlinedIcon />}>
                      {t.importCsv}
                    </Button>
                  </Stack>
                  <Button component={Link} href={routes.strategy(portfolio.id)} size="small" color="inherit" startIcon={<FlagOutlinedIcon />} sx={{ color: 'text.secondary' }}>
                    {t.startThenPlan}
                  </Button>
                </Stack>
              }
            />
          ) : (
            <HoldingsTable portfolio={portfolio} aiActions={aiActions} />
          ))}

        {tab === 'transactions' &&
          (transactions.length === 0 ? (
            <EmptyState
              compact
              icon="🧾"
              title={t.txEmptyTitle}
              description={t.txEmptyDesc}
              action={
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<AddOutlinedIcon />}
                  onClick={() => (firstType === 'BUY' ? setQuick(true) : setAdding(firstType))}
                >
                  {t.addTx}
                </Button>
              }
            />
          ) : (
            <>
              <TransactionList rows={transactions} onEdit={setEditing} showPortfolio={false} searchable pageSize={30} />
              {transactionTotal > transactions.length && (
                <Stack direction="row" sx={{ justifyContent: 'center', py: 1.5, borderTop: '1px solid var(--pt-border)' }}>
                  <Button component={Link} href={routes.transactions({ portfolioId: portfolio.id })} size="small">
                    {t.seeAll} ({transactionTotal})
                  </Button>
                </Stack>
              )}
            </>
          ))}

        {tab === 'dividends' &&
          (income.rows.length === 0 ? (
            <EmptyState
              compact
              icon="💸"
              title={t.divEmptyTitle}
              description={t.divEmptyDesc}
              action={
                portfolio.holdings.length > 0 ? (
                  <Button variant="outlined" size="small" startIcon={<AddOutlinedIcon />} onClick={() => setAdding('DIVIDEND')}>
                    {t.addDividend}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3, p: 2.5 }}>
                <Box>
                  <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                    {t.divByYear}
                  </Typography>
                  <Stack spacing={1} data-private>
                    {income.byYear.map((y) => (
                      <Stack key={y.year} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                        <Typography variant="body2" className="tnum" sx={{ width: 44 }}>
                          {y.year}
                        </Typography>
                        <Box sx={{ flex: 1, height: 10, borderRadius: 999, bgcolor: 'var(--pt-grey-bg)', overflow: 'hidden' }}>
                          <Box sx={{ width: `${(Math.abs(net(y)) / maxYear) * 100}%`, height: '100%', borderRadius: 999, bgcolor: 'var(--pt-butter)' }} />
                        </Box>
                        <Money value={net(y)} currency={ccy} dp={0} sx={{ width: 84, textAlign: 'right', fontWeight: 600, fontSize: '0.875rem' }} />
                      </Stack>
                    ))}
                  </Stack>
                </Box>
                <Box>
                  <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                    {t.divBySymbol}
                  </Typography>
                  <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                    {income.bySymbol.map((s) => (
                      <PastelChip key={s.instrumentId ?? 'cash'} tone="butter" size="medium">
                        {s.symbol || t.txTypeShort.INTEREST}&nbsp;
                        <Money value={net(s)} currency={ccy} dp={0} />
                      </PastelChip>
                    ))}
                  </Stack>
                </Box>
              </Box>
              <Box sx={{ borderTop: '1px solid var(--pt-border)' }}>
                <TableToolbar view={divView} placeholder={t.holdingsSearch} />
              </Box>
              {divView.rows.length === 0 && <NoMatch view={divView} />}
              <TableContainer sx={{ display: divView.rows.length ? 'block' : 'none' }}>
                <Table size="small" sx={{ '& td, & th': { py: 1 }, '& tr:last-child td': { borderBottom: 0 } }}>
                  <TableHead>
                    <TableRow>
                      <SortCell view={divView} col="date" sx={{ pl: 2.5 }}>
                        {t.date}
                      </SortCell>
                      <SortCell view={divView} col="symbol">
                        {t.hSymbol}
                      </SortCell>
                      <SortCell view={divView} col="gross" align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                        {t.divGross}
                      </SortCell>
                      <SortCell view={divView} col="tax" align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                        {t.divTax}
                      </SortCell>
                      <SortCell view={divView} col="net" align="right" sx={{ pr: 2.5 }}>
                        {t.divNet}
                      </SortCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {divView.rows.slice(0, 60).map((r) => (
                      <TableRow key={r.id}>
                        <TableCell sx={{ pl: 2.5, whiteSpace: 'nowrap' }} className="tnum">
                          {formatDate(r.date, locale)}
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>
                          {r.instrumentId ? (
                            <Box component={Link} href={routes.instrument(r.instrumentId)} sx={{ color: 'text.primary', textDecoration: 'none' }}>
                              {r.symbol}
                            </Box>
                          ) : (
                            t.txTypeShort.INTEREST
                          )}
                        </TableCell>
                        <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                          <Money value={r.amount} currency={r.currency} />
                        </TableCell>
                        <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                          <Money value={r.tax} currency={r.currency} sx={{ color: 'text.secondary' }} />
                        </TableCell>
                        <TableCell align="right" sx={{ pr: 2.5 }}>
                          <Money value={r.net} currency={r.currency} sx={{ fontWeight: 600 }} />
                          {r.currency === 'USD' && <Money value={r.netThb} sx={{ display: 'block', fontSize: '0.75rem', color: 'text.secondary' }} />}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Box>
          ))}
      </SectionCard>

      <TransactionFormDialog open={!!editing} onClose={() => setEditing(null)} portfolios={portfolios} holdings={holdings} today={today} edit={editing} />
      <TransactionFormDialog
        open={!!adding && adding !== 'snapshot'}
        onClose={() => setAdding(null)}
        portfolios={portfolios}
        holdings={holdings}
        today={today}
        defaults={{ portfolioId: portfolio.id, type: adding && adding !== 'snapshot' ? adding : firstType }}
      />
      <QuickAddDialog open={quick} onClose={() => setQuick(false)} portfolioId={portfolio.id} />
      <SnapshotUpdateDialog open={adding === 'snapshot'} onClose={() => setAdding(null)} portfolio={portfolio} today={today} />
    </>
  )
}
