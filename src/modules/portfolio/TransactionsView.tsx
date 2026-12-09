'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Grid from '@mui/material/Grid'
import InputAdornment from '@mui/material/InputAdornment'
import MenuItem from '@mui/material/MenuItem'
import Pagination from '@mui/material/Pagination'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { ISODate } from '@/domain/dates'
import { TRANSACTION_STATUSES, TRANSACTION_TYPES } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { QuickHolding, TxFilters, TxPage, TxSort, TxView } from '@/server/portfolio/transactions'
import { EmptyState, PageHeader, PastelChip, SectionCard } from '@/ui'
import { portfolioMessages } from './messages'
import { PendingSection } from './PendingSection'
import { TransactionFormDialog, type TxFormPortfolio } from './TransactionFormDialog'
import { TransactionList } from './TransactionList'

/** /transactions — filterable ledger, "รอยืนยัน" drafts on top, add / edit / delete (PORT-03, BR-08). */
export function TransactionsView({
  page,
  filters,
  sort,
  pending,
  portfolios,
  holdings,
  today,
  instrumentLabel,
}: {
  page: TxPage
  filters: TxFilters
  /** column the ledger is ordered by (null = newest first) — lives in the URL like the filters */
  sort: TxSort | null
  pending: TxView[]
  portfolios: TxFormPortfolio[]
  holdings: QuickHolding[]
  today: ISODate
  /** symbol of the instrument filter, when one is active */
  instrumentLabel?: string | null
}) {
  const t = useT(portfolioMessages)
  const router = useRouter()
  const pathname = usePathname()
  const [navigating, startTransition] = useTransition()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<TxView | null>(null)
  const [q, setQ] = useState(filters.q ?? '')
  const active = Object.entries(filters).filter(([, v]) => v).length
  const [showFilters, setShowFilters] = useState(active > 0)

  const go = (patch: Record<string, string | undefined>) => {
    const next: Record<string, string | undefined> = {
      portfolioId: filters.portfolioId,
      instrumentId: filters.instrumentId,
      type: filters.type,
      status: filters.status,
      from: filters.from,
      to: filters.to,
      q: filters.q,
      batch: filters.importBatchId,
      sort: sort?.key,
      dir: sort?.dir,
      ...patch,
    }
    const params = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][])
    startTransition(() => router.push(`${pathname}${params.size ? `?${params}` : ''}`, { scroll: false }))
  }
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize))
  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = (row: TxView) => {
    setEditing(row)
    setFormOpen(true)
  }

  return (
    <>
      <PageHeader
        title={t.txTitle}
        subtitle={t.txSubtitle}
        actions={
          <>
            <Button component="a" href={routes.exportData('csv')} variant="outlined" color="inherit" startIcon={<DownloadOutlinedIcon />}>
              CSV
            </Button>
            <Button component={Link} href={routes.importCsv(filters.portfolioId)} variant="outlined" color="inherit" startIcon={<UploadFileOutlinedIcon />}>
              {t.importCsv}
            </Button>
            <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={openCreate} data-testid="add-transaction">
              {t.addTx}
            </Button>
          </>
        }
      />

      <PendingSection drafts={pending} today={today} onEdit={openEdit} />

      <SectionCard dense sx={{ opacity: navigating ? 0.6 : 1, transition: 'opacity .15s' }}>
        <Box sx={{ px: 2.5, pt: 2, pb: 1.5 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Box
              component="form"
              sx={{ flex: 1, maxWidth: 360 }}
              onSubmit={(e) => {
                e.preventDefault()
                go({ q: q.trim() || undefined, page: undefined })
              }}
            >
              <TextField
                placeholder={t.filterSearch}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onBlur={() => (q.trim() || undefined) !== filters.q && go({ q: q.trim() || undefined, page: undefined })}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchOutlinedIcon fontSize="small" />
                      </InputAdornment>
                    ),
                  },
                  htmlInput: { 'aria-label': t.filterSearch, maxLength: 80 },
                }}
              />
            </Box>
            <Button color="inherit" startIcon={<TuneOutlinedIcon />} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
              {t.filters}
              {active > 0 ? ` (${active})` : ''}
            </Button>
            <Box sx={{ flex: 1, display: { xs: 'none', sm: 'block' } }} />
            <Typography variant="caption" color="text.secondary" className="tnum" sx={{ display: { xs: 'none', sm: 'block' }, whiteSpace: 'nowrap' }}>
              {t.resultCount(page.total)}
            </Typography>
          </Stack>
          <Collapse in={showFilters}>
            <Grid container rowSpacing={3} columnSpacing={1.5} sx={{ pt: 2 }}>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField select label={t.filterPortfolio} value={filters.portfolioId ?? ''} onChange={(e) => go({ portfolioId: e.target.value || undefined, page: undefined })}>
                  <MenuItem value="">{t.all}</MenuItem>
                  {portfolios.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, sm: 3, md: 2.5 }}>
                <TextField select label={t.filterType} value={filters.type ?? ''} onChange={(e) => go({ type: e.target.value || undefined, page: undefined })}>
                  <MenuItem value="">{t.all}</MenuItem>
                  {TRANSACTION_TYPES.map((x) => (
                    <MenuItem key={x} value={x}>
                      {t.txTypeShort[x]}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                <TextField select label={t.filterStatus} value={filters.status ?? ''} onChange={(e) => go({ status: e.target.value || undefined, page: undefined })}>
                  <MenuItem value="">{t.all}</MenuItem>
                  {TRANSACTION_STATUSES.map((x) => (
                    <MenuItem key={x} value={x}>
                      {t.txStatus[x]}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, md: 2.25 }}>
                <TextField
                  type="date"
                  label={t.filterFrom}
                  value={filters.from ?? ''}
                  onChange={(e) => go({ from: e.target.value || undefined, page: undefined })}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Grid>
              <Grid size={{ xs: 6, md: 2.25 }}>
                <TextField
                  type="date"
                  label={t.filterTo}
                  value={filters.to ?? ''}
                  onChange={(e) => go({ to: e.target.value || undefined, page: undefined })}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Grid>
            </Grid>
            <Stack direction="row" spacing={1} sx={{ pt: 1.25, alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
              {filters.instrumentId && (
                <PastelChip tone="accent">
                  {t.filterInstrument}: {instrumentLabel ?? '…'}
                </PastelChip>
              )}
              {filters.importBatchId && <PastelChip tone="sky">{t.txSource.CSV}</PastelChip>}
              {active > 0 && (
                <Button
                  size="small"
                  onClick={() => {
                    setQ('')
                    startTransition(() => router.push(pathname, { scroll: false }))
                  }}
                >
                  {t.clearFilters}
                </Button>
              )}
            </Stack>
          </Collapse>
        </Box>

        {page.rows.length === 0 ? (
          filters.status === 'PENDING_CONFIRM' && pending.length > 0 ? null : active > 0 ? (
            <EmptyState compact icon="🔍" title={t.noMatchTitle} description={t.noMatchDesc} />
          ) : (
            <EmptyState
              icon="🧾"
              title={t.txEmptyTitle}
              description={t.txEmptyDesc}
              action={
                <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={openCreate}>
                  {t.addTx}
                </Button>
              }
            />
          )
        ) : (
          <Box sx={{ borderTop: '1px solid var(--pt-border)' }}>
            <TransactionList
              rows={page.rows}
              onEdit={openEdit}
              sort={sort}
              onSort={(next) => go({ sort: next?.key, dir: next?.dir, page: undefined })}
            />
          </Box>
        )}

        {pages > 1 && (
          <Stack direction="row" sx={{ justifyContent: 'center', py: 1.5, borderTop: '1px solid var(--pt-border)' }}>
            <Pagination count={pages} page={page.page} onChange={(_e, p) => go({ page: p > 1 ? String(p) : undefined })} size="small" shape="rounded" />
          </Stack>
        )}
      </SectionCard>

      <TransactionFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        portfolios={portfolios}
        holdings={holdings}
        today={today}
        edit={editing}
        defaults={{ portfolioId: filters.portfolioId }}
      />
    </>
  )
}
