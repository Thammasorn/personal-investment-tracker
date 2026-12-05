import LockOpenRoundedIcon from '@mui/icons-material/LockOpenRounded'
import LockRoundedIcon from '@mui/icons-material/LockRounded'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { getLocale, getT } from '@/i18n/server'
import { formatDate, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { TaxLotView, TaxPlannerView } from '@/server/tax'
import { EmptyState, Money, PastelChip, SectionCard } from '@/ui'
import { fundTypeTone } from './labels'
import { taxMessages, type TaxMessages } from './messages'

function StatusChip({ lot, t }: { lot: TaxLotView; t: TaxMessages }) {
  if (lot.status === 'SELLABLE') return <PastelChip tone="mint" icon={<LockOpenRoundedIcon />}>{t.lotSELLABLE}</PastelChip>
  if (lot.status === 'LOCKED') return <PastelChip tone="peach" icon={<LockRoundedIcon />}>{t.lotLOCKED}</PastelChip>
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
        <Button component={Link} href={routes.taxConfig(lot.taxYear)} size="small" sx={{ px: 0, minWidth: 0 }}>
          {t.lotAddYear}
        </Button>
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

/** TAX-04: every purchase lot with the date it can be sold without breaching the rule. */
export async function LotsCard({ lots, summary }: { lots: TaxLotView[]; summary: TaxPlannerView['lotsSummary'] }) {
  const [t, locale] = await Promise.all([getT(taxMessages), getLocale()])
  if (lots.length === 0) {
    return (
      <SectionCard id="lots" title={t.lotsTitle}>
        <EmptyState
          compact
          icon="🌱"
          title={t.lotsEmptyTitle}
          description={t.lotsEmptyBody}
          action={
            <Button component={Link} href={routes.transactions()} variant="outlined">
              {t.lotsEmptyCta}
            </Button>
          }
        />
      </SectionCard>
    )
  }
  const order = [...new Set(lots.map((l) => l.fundType))]
  const fund = (l: TaxLotView) => (
    <Box sx={{ minWidth: 0 }}>
      <Typography component={Link} href={routes.instrument(l.instrumentId)} variant="body2" sx={{ fontWeight: 600, color: 'inherit', textDecoration: 'none' }}>
        {l.symbol}
      </Typography>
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
    <SectionCard id="lots" title={t.lotsTitle} subtitle={t.lotsSubtitle} dense>
      <Stack direction="row" sx={{ px: 2.5, pb: 1.5, gap: 1, flexWrap: 'wrap' }}>
        <PastelChip tone="peach" size="medium" icon={<LockRoundedIcon />}>
          {t.lotsLocked} <Money value={summary.lockedValueThb} dp={0} />
        </PastelChip>
        <PastelChip tone="mint" size="medium" icon={<LockOpenRoundedIcon />}>
          {t.lotsSellable} <Money value={summary.sellableValueThb} dp={0} />
        </PastelChip>
        {summary.nextUnlockDate && (
          <PastelChip tone="sky" size="medium">
            {t.lotsNextUnlock} {formatDate(summary.nextUnlockDate, locale)}
          </PastelChip>
        )}
      </Stack>

      {/* desktop: table */}
      <Box sx={{ display: { xs: 'none', md: 'block' }, overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell sx={{ pl: 2.5 }}>{t.lotFund}</TableCell>
              <TableCell>{t.lotType}</TableCell>
              <TableCell>{t.lotBought}</TableCell>
              <TableCell align="right">{t.lotUnits}</TableCell>
              <TableCell align="right">{t.lotCost}</TableCell>
              <TableCell align="right">{t.lotValue}</TableCell>
              <TableCell>{t.lotEligible}</TableCell>
              <TableCell sx={{ pr: 2.5 }}>{t.lotStatus}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {lots.map((l) => (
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
        {lots.map((l) => (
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

      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2.5, py: 1.5 }}>
        {t.lotsFootnote}
      </Typography>
    </SectionCard>
  )
}
