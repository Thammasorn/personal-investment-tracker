'use client'
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { TaxLotView } from '@/server/tax'
import { LinkButton, Money, NoMatch, PastelChip, SortCell, TableToolbar, useTableView } from '@/ui'
import { fundTypeTone } from './labels'
import { taxMessages, type TaxMessages } from './messages'

/** "sellable first" when the status column is sorted A→Z */
const STATUS_ORDER: TaxLotView['status'][] = ['SELLABLE', 'LOCKED', 'NEEDS_BIRTH_YEAR', 'NO_CONFIG']

function StatusChip({ lot, t }: { lot: TaxLotView; t: TaxMessages }) {
  if (lot.status === 'SELLABLE') return <PastelChip tone="mint" icon={<LockOpenOutlinedIcon />}>{t.lotSELLABLE}</PastelChip>
  if (lot.status === 'LOCKED') return <PastelChip tone="peach" icon={<LockOutlinedIcon />}>{t.lotLOCKED}</PastelChip>
  if (lot.status === 'NEEDS_BIRTH_YEAR') return <PastelChip tone="butter">{t.lotNEEDS_BIRTH_YEAR}</PastelChip>
  return <PastelChip tone="grey">{t.lotNO_CONFIG(lot.taxYear)}</PastelChip>
}

function Eligible({ lot, t, locale }: { lot: TaxLotView; t: TaxMessages; locale: 'th' | 'en' }) {
  if (lot.status === 'NO_CONFIG') {
    return (
      <Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          {t.lotNoConfigHelp}
        </Typography>
        <LinkButton href={routes.taxConfig(lot.taxYear)} size="small" sx={{ px: 0, minWidth: 0 }}>
          {t.lotAddYear}
        </LinkButton>
      </Box>
    )
  }
  if (lot.status === 'NEEDS_BIRTH_YEAR') {
    return (
      <Typography variant="caption" color="text.secondary">
        {t.lotNeedBirthHelp}
      </Typography>
    )
  }
  return (
    <Box>
      <Box className="tnum" sx={{ fontWeight: 500 }}>
        {formatDate(lot.eligibleDate, locale)}
      </Box>
      {lot.status === 'LOCKED' && lot.daysLeft !== null && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          {t.lotDaysLeft(lot.daysLeft)} · {lot.blockedBy === 'AGE' ? t.lotBlockedAge : t.lotBlockedHolding}
        </Typography>
      )}
    </Box>
  )
}

/** The lots of `LotsCard` as a searchable, sortable table (stacked cards on phones). */
export function LotsTable({ lots }: { lots: TaxLotView[] }) {
  const t = useT(taxMessages)
  const locale = useLocale()
  const view = useTableView(lots, {
    sort: {
      fund: (l) => l.symbol,
      type: (l) => l.fundType,
      bought: (l) => l.originDate,
      units: (l) => l.units,
      cost: (l) => l.costThb,
      value: (l) => l.valueThb,
      eligible: (l) => l.eligibleDate,
      status: (l) => String(STATUS_ORDER.indexOf(l.status)),
    },
    search: (l) => [l.symbol, l.name, l.fundType, l.portfolioName],
    descFirst: ['bought'],
  })
  const order = [...new Set(lots.map((l) => l.fundType))]
  const fund = (l: TaxLotView) => (
    <Box sx={{ minWidth: 0 }}>
      <Link href={routes.instrument(l.instrumentId)} style={{ color: 'inherit', textDecoration: 'none' }}>
        <Typography component="span" variant="body2" sx={{ fontWeight: 600 }}>
          {l.symbol}
        </Typography>
      </Link>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', maxWidth: 280 }} noWrap>
        {l.name}
      </Typography>
    </Box>
  )
  const bought = (l: TaxLotView) => (
    <Box>
      <Box className="tnum">{formatDate(l.originDate, locale)}</Box>
      {l.acquiredDate !== l.originDate && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', maxWidth: 220 }}>
          {t.lotSwitched(formatDate(l.acquiredDate, locale))}
        </Typography>
      )}
    </Box>
  )

  return (
    <>
      <TableToolbar
        view={view}
        placeholder={t.lotsSearch}
        sortOptions={[
          { key: 'fund', label: t.lotFund },
          { key: 'type', label: t.lotType },
          { key: 'bought', label: t.lotBought },
          { key: 'value', label: t.lotValue },
          { key: 'eligible', label: t.lotEligible },
          { key: 'status', label: t.lotStatus },
        ]}
      />
      {view.rows.length === 0 && <NoMatch view={view} />}

      {/* desktop: table */}
      <Box sx={{ display: { xs: 'none', md: view.rows.length ? 'block' : 'none' }, overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <SortCell view={view} col="fund" sx={{ pl: 2.5 }}>
                {t.lotFund}
              </SortCell>
              <SortCell view={view} col="type">
                {t.lotType}
              </SortCell>
              <SortCell view={view} col="bought">
                {t.lotBought}
              </SortCell>
              <SortCell view={view} col="units" align="right">
                {t.lotUnits}
              </SortCell>
              <SortCell view={view} col="cost" align="right">
                {t.lotCost}
              </SortCell>
              <SortCell view={view} col="value" align="right">
                {t.lotValue}
              </SortCell>
              <SortCell view={view} col="eligible">
                {t.lotEligible}
              </SortCell>
              <SortCell view={view} col="status" sx={{ pr: 2.5 }}>
                {t.lotStatus}
              </SortCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {view.rows.map((l) => (
              <TableRow key={l.id} hover>
                <TableCell sx={{ pl: 2.5 }}>{fund(l)}</TableCell>
                <TableCell>
                  <PastelChip tone={fundTypeTone(l.fundType, order)}>{l.fundType}</PastelChip>
                </TableCell>
                <TableCell>{bought(l)}</TableCell>
                <TableCell align="right" className="tnum" data-private>
                  {formatQty(l.units)}
                </TableCell>
                <TableCell align="right">
                  <Money value={l.costThb} dp={0} />
                </TableCell>
                <TableCell align="right">
                  <Money value={l.valueThb} dp={0} />
                </TableCell>
                <TableCell>
                  <Eligible lot={l} t={t} locale={locale} />
                </TableCell>
                <TableCell sx={{ pr: 2.5 }}>
                  <StatusChip lot={l} t={t} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>

      {/* phone: stacked cards */}
      <Box sx={{ display: { xs: 'block', md: 'none' }, '& > * + *': { borderTop: '1px solid', borderColor: 'divider' } }}>
        {view.rows.map((l) => (
          <Box key={l.id} sx={{ px: 2.5, py: 1.5 }}>
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              {fund(l)}
              <StatusChip lot={l} t={t} />
            </Stack>
            <Stack direction="row" spacing={2} sx={{ mt: 1, justifyContent: 'space-between' }}>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  {t.lotBought}
                </Typography>
                <Box sx={{ fontSize: '0.875rem' }}>{bought(l)}</Box>
              </Box>
              <Box sx={{ textAlign: 'right' }}>
                <Typography variant="caption" color="text.secondary">
                  {t.lotValue}
                </Typography>
                <Box sx={{ fontSize: '0.875rem', fontWeight: 600 }}>
                  <Money value={l.valueThb} dp={0} />
                </Box>
              </Box>
            </Stack>
            <Box sx={{ mt: 1, fontSize: '0.875rem' }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                {t.lotEligible}
              </Typography>
              <Eligible lot={l} t={t} locale={locale} />
            </Box>
          </Box>
        ))}
      </Box>
    </>
  )
}
