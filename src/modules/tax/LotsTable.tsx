'use client'
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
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
  if (lot.status === 'SELLABLE')
    return (
      <PastelChip tone="mint" icon={<LockOpenOutlinedIcon />}>
        {t.lotSELLABLE}
      </PastelChip>
    )
  if (lot.status === 'LOCKED')
    return (
      <PastelChip tone="peach" icon={<LockOutlinedIcon />}>
        {t.lotLOCKED}
      </PastelChip>
    )
  if (lot.status === 'NEEDS_BIRTH_YEAR')
    return <PastelChip tone="butter">{t.lotNEEDS_BIRTH_YEAR}</PastelChip>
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
      <Box className="tnum" sx={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
        {formatDate(lot.eligibleDate, locale)}
      </Box>
      {lot.status === 'LOCKED' && lot.daysLeft !== null && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', whiteSpace: 'nowrap' }}
        >
          {t.lotDaysLeft(lot.daysLeft)} ·{' '}
          {lot.blockedBy === 'AGE' ? t.lotBlockedAge : t.lotBlockedHolding}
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
      <Link
        href={routes.instrument(l.instrumentId)}
        style={{ color: 'inherit', textDecoration: 'none' }}
      >
        <Typography component="span" variant="body2" sx={{ fontWeight: 600 }}>
          {l.symbol}
        </Typography>
      </Link>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: 'block', maxWidth: 280 }}
        noWrap
      >
        {l.name}
      </Typography>
    </Box>
  )
  const bought = (l: TaxLotView) => (
    <Box>
      <Box className="tnum" sx={{ whiteSpace: 'nowrap' }}>
        {formatDate(l.originDate, locale)}
      </Box>
      {l.acquiredDate !== l.originDate && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', maxWidth: 220 }}
        >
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
      <Box
        sx={{ display: { xs: 'none', md: view.rows.length ? 'block' : 'none' }, overflowX: 'auto' }}
      >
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

      {/* phone: one row per fund, expandable to its purchases */}
      <Box
        sx={{
          display: { xs: 'block', md: 'none' },
          '& > * + *': { borderTop: '1px solid', borderColor: 'divider' },
        }}
      >
        {groupByFund(view.rows).map((g) => (
          <FundGroup
            key={g.key}
            lots={g.lots}
            t={t}
            locale={locale}
            tone={fundTypeTone(g.lots[0]!.fundType, order)}
            fund={fund}
            bought={bought}
          />
        ))}
      </Box>
    </>
  )
}

function groupByFund(rows: TaxLotView[]): { key: string; lots: TaxLotView[] }[] {
  const map = new Map<string, TaxLotView[]>()
  for (const l of rows) {
    const k = `${l.portfolioId}:${l.instrumentId}`
    map.set(k, [...(map.get(k) ?? []), l])
  }
  return [...map.entries()].map(([key, lots]) => ({ key, lots }))
}

function FundGroup({
  lots,
  t,
  locale,
  tone,
  fund,
  bought,
}: {
  lots: TaxLotView[]
  t: TaxMessages
  locale: 'th' | 'en'
  tone: ReturnType<typeof fundTypeTone>
  fund: (l: TaxLotView) => ReactNode
  bought: (l: TaxLotView) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const first = lots[0]!
  const value = lots.reduce((a, l) => a + l.valueThb, 0)
  const allSellable = lots.every((l) => l.status === 'SELLABLE')
  const next = lots
    .filter((l) => l.status === 'LOCKED' && l.eligibleDate)
    .map((l) => l.eligibleDate!)
    .sort()[0]
  return (
    <Box sx={{ px: 2.5, py: 1.5 }}>
      <Stack
        direction="row"
        spacing={1}
        sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
      >
        {fund(first)}
        <Money value={value} dp={0} sx={{ fontWeight: 600, whiteSpace: 'nowrap' }} />
      </Stack>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ mt: 0.75, alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}
      >
        <PastelChip tone={tone}>{first.fundType}</PastelChip>
        <Typography variant="caption" color="text.secondary">
          {t.lotGroupLots(lots.length)} ·{' '}
          {allSellable ? (
            t.lotGroupAllSellable
          ) : next ? (
            t.lotGroupNext(formatDate(next, locale))
          ) : (
            <StatusChip lot={first} t={t} />
          )}
        </Typography>
      </Stack>
      <Button
        size="small"
        onClick={() => setOpen((o) => !o)}
        endIcon={open ? <ExpandLessOutlinedIcon /> : <ExpandMoreOutlinedIcon />}
        sx={{ mt: 0.5, px: 0, minWidth: 0 }}
      >
        {open ? t.lotGroupHide : t.lotGroupShow}
      </Button>
      <Collapse in={open} unmountOnExit>
        <Stack spacing={1} sx={{ mt: 0.5 }}>
          {lots.map((l) => (
            <Box
              key={l.id}
              sx={{ p: 1.25, borderRadius: 3, bgcolor: 'var(--pt-grey-bg)', fontSize: '0.875rem' }}
            >
              <Stack
                direction="row"
                spacing={1}
                sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
              >
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    {t.lotBought}
                  </Typography>
                  {bought(l)}
                </Box>
                <Box sx={{ textAlign: 'right' }}>
                  <Typography variant="caption" color="text.secondary">
                    {t.lotValue}
                  </Typography>
                  <Box>
                    <Money value={l.valueThb} dp={0} />
                  </Box>
                </Box>
              </Stack>
              <Stack
                direction="row"
                spacing={1}
                sx={{ mt: 0.75, justifyContent: 'space-between', alignItems: 'flex-start' }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="caption" color="text.secondary">
                    {t.lotEligible}
                  </Typography>
                  <Eligible lot={l} t={t} locale={locale} />
                </Box>
                <StatusChip lot={l} t={t} />
              </Stack>
            </Box>
          ))}
        </Stack>
      </Collapse>
    </Box>
  )
}
