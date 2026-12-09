'use client'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Collapse from '@mui/material/Collapse'
import FormControlLabel from '@mui/material/FormControlLabel'
import Stack, { type StackProps } from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Typography from '@mui/material/Typography'
import { PieChart } from '@mui/x-charts/PieChart'
import Link from 'next/link'
import { useState } from 'react'
import type { Currency } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { AllocationDimension, AllocationMember, AllocationMode, AllocationSlice, AllocationView } from '@/server/dashboard/allocation'
import { CHART_COLORS, SOLID } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { Money } from '@/ui/Money'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { useHydrated } from '@/ui/useHydrated'
import { dashboardMessages, type DashboardMessages } from './messages'

/**
 * Colour follows the category, not its rank, so switching the toggle or a change in the
 * numbers never repaints a slice (fixed slot per key; "other" is always grey).
 */
const COLOR_SLOT: Record<AllocationMode, Record<string, number>> = {
  assetClass: { EQUITY: 0, ETF: 5, FUND_EQUITY: 1, FUND_MIXED: 6, FUND_FIXED_INCOME: 2, FUND_SHORT_BOND: 3, MONEY_MARKET: 7, DEPOSIT: 4, CASH: 8, OTHER: 9 },
  market: { US: 0, TH: 1, TH_FUND: 2, CASH: 3, OTHER: 9 },
  currency: { THB: 1, USD: 0, OTHER: 9 },
}
const OTHER_SLOT = 9
/** rows shown when a slice is opened; the rest is summed up in one line */
const MEMBERS_SHOWN = 5

function labelOf(t: DashboardMessages, mode: AllocationDimension, s: AllocationSlice): string {
  if (mode === 'holding') {
    if (s.key === 'OTHER') return t.allocation.otherCount(s.members?.length ?? 0)
    // the only slice without a symbol is the portfolio's own cash
    return s.label ?? t.allocation.assetClass.CASH
  }
  const dict = (mode === 'assetClass' ? t.allocation.assetClass : mode === 'market' ? t.allocation.country : t.allocation.currency) as Record<string, string>
  return dict[s.key] ?? s.key
}

function colorOf(mode: AllocationDimension, key: string, rank: number): string {
  // single names have no fixed colour — they take the palette by size, "other" stays grey
  if (mode === 'holding') return CHART_COLORS[key === 'OTHER' ? OTHER_SLOT : rank % OTHER_SLOT]!
  return CHART_COLORS[COLOR_SLOT[mode][key] ?? OTHER_SLOT]!
}

function MemberRow({ member, currency, t }: { member: AllocationMember; currency: Currency; t: DashboardMessages }) {
  const label = member.kind === 'CASH' ? t.allocation.cashOf(member.label) : member.label
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      {member.kind === 'INSTRUMENT' ? (
        <Typography
          variant="caption"
          component={Link}
          href={routes.instrument(member.id)}
          noWrap
          sx={{ flex: 1, minWidth: 0, color: 'text.secondary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
        >
          {label}
        </Typography>
      ) : (
        <Typography variant="caption" color="text.secondary" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {label}
        </Typography>
      )}
      <Money value={member.valueThb} currency={currency} compact sx={{ fontSize: '0.72rem', color: 'text.secondary' }} />
      <Typography variant="caption" className="tnum" color="text.secondary" sx={{ width: 46, textAlign: 'right' }}>
        {formatPct(member.pct, { dp: 1 })}
      </Typography>
    </Stack>
  )
}

/**
 * DASH-06: where the money is — by asset type, country (listing market), currency or single name.
 * A row of the legend opens to show what the slice is made of; the switch leaves cash out.
 * Amounts are in `currency` (a USD portfolio shows its own mix in USD).
 */
export function AllocationCard({
  view,
  title,
  currency = 'THB',
  defaultMode,
  direction = { xs: 'column', md: 'row', lg: 'column' },
}: {
  view: AllocationView
  title?: string
  currency?: Currency
  defaultMode?: AllocationDimension
  /** donut beside or above the legend — depends on how wide the card gets on the page */
  direction?: StackProps['direction']
}) {
  const t = useT(dashboardMessages)
  const { hidden } = usePrivacy()
  // the arcs are drawn in the browser only: their geometry does not hydrate bit-for-bit
  const hydrated = useHydrated()
  const [mode, setMode] = useState<AllocationDimension>(defaultMode ?? view.modes[0]?.mode ?? 'assetClass')
  const [countCash, setCountCash] = useState(true)
  const [open, setOpen] = useState<string | null>(null)
  const current = view.modes.find((m) => m.mode === mode) ?? view.modes[0]
  const slices = (countCash ? current?.all : current?.noCash) ?? []
  const total = slices.reduce((a, s) => a + s.valueThb, 0)
  const { top, top5Pct, count } = view.concentration
  const heading = title ?? t.allocation.title

  const pick = (m: AllocationDimension) => {
    setMode(m)
    setOpen(null)
  }

  return (
    <SectionCard
      title={heading}
      sx={{ height: '100%' }}
      action={
        view.modes.length > 1 ? (
          <Stack direction="row" spacing={0.25} role="group" aria-label={heading} sx={{ p: 0.375, borderRadius: 999, bgcolor: 'var(--pt-grey-bg)' }}>
            {view.modes.map(({ mode: m }) => (
              <ButtonBase
                key={m}
                onClick={() => pick(m)}
                aria-pressed={mode === m}
                data-testid={`allocation-${m}`}
                sx={{
                  px: 1.25,
                  py: 0.4,
                  borderRadius: 999,
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: mode === m ? SOLID.fg : 'text.secondary',
                  bgcolor: mode === m ? SOLID.bg : 'transparent',
                }}
              >
                {t.allocation.mode[m]}
              </ButtonBase>
            ))}
          </Stack>
        ) : undefined
      }
    >
      {slices.length === 0 ? (
        <EmptyState compact icon="🍩" title={t.allocation.empty} />
      ) : (
        <Stack direction={direction} spacing={2} sx={{ alignItems: 'center' }}>
          <Box sx={{ position: 'relative', width: 148, height: 148, flexShrink: 0 }}>
            {hydrated && (
              <PieChart
                width={148}
                height={148}
                hideLegend
                skipAnimation
                margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                series={[
                  {
                    data: slices.map((s, i) => ({ id: s.key, value: s.pct, label: labelOf(t, mode, s), color: colorOf(mode, s.key, i) })),
                    innerRadius: 48,
                    outerRadius: 72,
                    paddingAngle: 2,
                    cornerRadius: 4,
                    valueFormatter: (item) => formatPct(item.value, { dp: 1 }),
                    highlightScope: { fade: 'global', highlight: 'item' },
                  },
                ]}
                sx={{ '& .MuiPieArc-root': { stroke: 'var(--pt-surface)', strokeWidth: 2 } }}
              />
            )}
            <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }}>
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2 }}>
                  {t.allocation.total}
                </Typography>
                <Typography className="tnum" sx={{ fontWeight: 700, fontSize: '0.95rem' }}>
                  {hidden ? '••••' : formatMoney(total, { compact: true, currency })}
                </Typography>
              </Box>
            </Box>
          </Box>
          <Stack spacing={0.25} sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            {slices.map((s, i) => {
              const label = labelOf(t, mode, s)
              const members = s.members ?? []
              const expanded = open === s.key
              const row = (
                <>
                  <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: colorOf(mode, s.key, i), flexShrink: 0 }} />
                  <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
                    {label}
                  </Typography>
                  <Money value={s.valueThb} currency={currency} compact sx={{ fontSize: '0.75rem', color: 'text.secondary' }} />
                  <Typography variant="body2" className="tnum" sx={{ fontWeight: 600, width: 46, textAlign: 'right' }}>
                    {formatPct(s.pct, { dp: 1 })}
                  </Typography>
                </>
              )
              const rowSx = { display: 'flex', alignItems: 'center', gap: 1, width: '100%', py: 0.375, textAlign: 'left' } as const
              return (
                <Box key={s.key}>
                  {members.length > 0 ? (
                    <ButtonBase
                      onClick={() => setOpen(expanded ? null : s.key)}
                      aria-expanded={expanded}
                      aria-label={t.allocation.showInside(label)}
                      data-testid={`allocation-row-${s.key}`}
                      sx={{ ...rowSx, borderRadius: 1.5, font: 'inherit' }}
                    >
                      {row}
                      <ExpandMoreOutlinedIcon
                        sx={{ fontSize: 16, color: 'text.secondary', flexShrink: 0, transition: 'transform .15s', transform: expanded ? 'rotate(180deg)' : 'none' }}
                      />
                    </ButtonBase>
                  ) : (
                    // keeps the numbers in the same column as the rows that carry an arrow
                    <Box sx={{ ...rowSx, pr: 3 }}>{row}</Box>
                  )}
                  <Collapse in={expanded} unmountOnExit>
                    <Stack spacing={0.5} sx={{ pl: 2.25, pr: 3, pt: 0.25, pb: 0.75 }}>
                      {members.slice(0, MEMBERS_SHOWN).map((m) => (
                        <MemberRow key={`${m.kind}:${m.id}`} member={m} currency={currency} t={t} />
                      ))}
                      {members.length > MEMBERS_SHOWN && (
                        <Typography variant="caption" color="text.secondary">
                          {t.allocation.more(members.length - MEMBERS_SHOWN)}
                        </Typography>
                      )}
                    </Stack>
                  </Collapse>
                </Box>
              )
            })}
          </Stack>
        </Stack>
      )}

      {(top || view.cashThb > 0) && (
        <Stack direction="row" sx={{ mt: 1.5, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
          <Typography variant="caption" color="text.secondary" className="tnum">
            {top &&
              [t.allocation.topHolding(top.symbol, formatPct(top.pct, { dp: 1 })), count > 5 ? t.allocation.top5(formatPct(top5Pct, { dp: 0 })) : null]
                .filter(Boolean)
                .join(' · ')}
          </Typography>
          {view.cashThb > 0 && (
            <FormControlLabel
              title={t.allocation.countCashHelp}
              labelPlacement="start"
              sx={{ m: 0, gap: 0.5 }}
              control={<Switch size="small" checked={countCash} onChange={(e) => setCountCash(e.target.checked)} slotProps={{ input: { 'data-testid': 'allocation-cash' } as object }} />}
              label={
                <Typography variant="caption" color="text.secondary">
                  {t.allocation.countCash}
                </Typography>
              }
            />
          )}
        </Stack>
      )}
    </SectionCard>
  )
}
