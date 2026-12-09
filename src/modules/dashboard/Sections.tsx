'use client'
/** The dashboard's list-style cards: to-do (DASH-03), portfolios (DASH-02), movers (DASH-04), upcoming (DASH-05). */
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { toDate } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { DashboardData, PortfolioCardView } from '@/server/dashboard'
import type { Mover } from '@/server/dashboard/allocation'
import type { ActionView } from '@/server/dashboard/inbox'
import type { UpcomingEvent } from '@/server/dashboard/upcoming'
import { pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, PastelIcon, SectionCard } from '@/ui/Cards'
import { SeverityChip, StatusChip } from '@/ui/Chips'
import { DeltaChip, Money } from '@/ui/Money'
import { AiDisclaimer } from '@/ui/Notices'
import { PORTFOLIO_TYPE_ICON, kindLabel, kindMeta } from './kinds'
import { dashboardMessages, type DashboardMessages } from './messages'
import { useMaskAmounts } from './privacy'

const clamp = (lines: number) => ({
  display: '-webkit-box',
  WebkitLineClamp: lines,
  WebkitBoxOrient: 'vertical' as const,
  overflow: 'hidden',
})

/** A tappable row inside a card (whole row is the link). */
function RowLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <ButtonBase
      component={Link}
      href={href}
      data-testid={testId}
      sx={{
        display: 'flex',
        width: '100%',
        textAlign: 'left',
        alignItems: 'flex-start',
        gap: 1.5,
        px: 2.5,
        py: 1.25,
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      {children}
    </ButtonBase>
  )
}

/* ───────────────────────────── DASH-03 ───────────────────────────── */

export function ActionRow({ action, compact }: { action: ActionView; compact?: boolean }) {
  const t = useT(dashboardMessages)
  const locale = useLocale()
  const meta = kindMeta(action.kind)
  const mask = useMaskAmounts()
  return (
    <RowLink href={routes.inbox(action.id)} testId="action-row">
      <PastelIcon tone={meta.tone} size={compact ? 36 : 40} sx={{ mt: 0.25 }}>
        {meta.icon}
      </PastelIcon>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontWeight: 600, fontSize: '0.92rem', lineHeight: 1.4, ...clamp(2) }}>{mask(action.title)}</Typography>
        {action.body && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, ...clamp(1) }}>
            {mask(action.body)}
          </Typography>
        )}
        <Stack direction="row" spacing={1} sx={{ mt: 0.75, alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
          <SeverityChip severity={action.severity} locale={locale} />
          <Typography variant="caption" color="text.secondary">
            {kindLabel(t, action.kind)}
            {action.dueDate ? ` · ${t.todo.due(formatDate(action.dueDate, locale, 'dayMonth'))}` : ''}
          </Typography>
        </Stack>
      </Box>
      <ChevronRightOutlinedIcon sx={{ color: 'text.disabled', alignSelf: 'center' }} />
    </RowLink>
  )
}

export function TodoCard({ actions }: { actions: DashboardData['actions'] }) {
  const t = useT(dashboardMessages)
  return (
    <SectionCard
      id="todo"
      dense
      inverted
      title={t.todo.title}
      subtitle={actions.open > 0 ? t.todo.count(actions.open) : undefined}
      sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}
      action={
        actions.open > 0 ? (
          <Button component={Link} href={routes.inbox()} size="small" endIcon={<ChevronRightOutlinedIcon />}>
            {t.todo.seeAll(actions.open)}
          </Button>
        ) : undefined
      }
    >
      {actions.top.length === 0 ? (
        <Box sx={{ px: 2.5, pb: 2.5 }}>
          <Stack spacing={0.75} sx={{ alignItems: 'center', textAlign: 'center', py: 3, px: 2, borderRadius: 4, bgcolor: pastel.mint.bg }} data-testid="todo-empty">
            <Typography sx={{ fontWeight: 600, color: pastel.mint.fg }}>{t.todo.empty}</Typography>
            <Typography variant="body2" sx={{ color: pastel.mint.fg, opacity: 0.85 }}>
              {t.todo.emptyHint}
            </Typography>
          </Stack>
        </Box>
      ) : (
        <Stack divider={<Box sx={{ borderTop: '1px solid var(--pt-border)', mx: 2.5 }} />} sx={{ pb: 1 }}>
          {actions.top.map((a) => (
            <ActionRow key={a.id} action={a} compact />
          ))}
        </Stack>
      )}
      {actions.accepted > 0 && (
        <Box sx={{ px: 2.5, pb: 2, pt: actions.top.length ? 0.5 : 0 }}>
          <ButtonBase
            component={Link}
            href={routes.inbox()}
            sx={{ width: '100%', justifyContent: 'space-between', px: 1.5, py: 1, borderRadius: 3, bgcolor: pastel.sky.bg, color: pastel.sky.fg, fontSize: '0.82rem', fontWeight: 600 }}
          >
            {t.todo.accepted(actions.accepted)}
            <ChevronRightOutlinedIcon fontSize="small" />
          </ButtonBase>
        </Box>
      )}
    </SectionCard>
  )
}

/* ───────────────────────────── DASH-02 ───────────────────────────── */

function reasonText(t: DashboardMessages, p: PortfolioCardView): string {
  const r = p.reason
  switch (r.kind) {
    case 'EMPTY':
      return t.portfolios.reason.EMPTY
    case 'OK':
      return t.portfolios.reason.OK
    case 'DRAWDOWN':
      return t.portfolios.reason.DRAWDOWN(formatPct(Math.abs(r.drawdownPct), { dp: 1 }), formatPct(r.limitPct, { dp: 0 }))
    case 'CRITICAL':
    case 'ACTIONS': {
      if (r.title) return r.count > 1 ? `${r.title}${t.portfolios.reason.more(r.count - 1)}` : r.title
      return r.kind === 'CRITICAL' ? t.portfolios.reason.CRITICAL(r.count) : t.portfolios.reason.ACTIONS(r.count)
    }
  }
}

const PASTELS = new Set<string>(Object.keys(pastel))

export function PortfolioCard({ p }: { p: PortfolioCardView }) {
  const t = useT(dashboardMessages)
  const locale = useLocale()
  const mask = useMaskAmounts()
  const tone: PastelName = p.color && PASTELS.has(p.color) ? (p.color as PastelName) : 'lavender'
  const moveLabel = p.move.isToday || !p.move.date ? t.portfolios.today : formatDate(p.move.date, locale, 'dayMonth')
  return (
    <Paper
      variant="outlined"
      component={Link}
      href={routes.portfolio(p.id)}
      data-testid="portfolio-card"
      sx={{
        display: 'block',
        height: '100%',
        p: { xs: 1.75, sm: 2 },
        textDecoration: 'none',
        color: 'inherit',
        transition: 'box-shadow .15s, border-color .15s',
        '&:hover': { boxShadow: 'var(--pt-shadow)', borderColor: pastel[tone].main },
      }}
    >
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
        <PastelIcon tone={tone} size={36}>
          {PORTFOLIO_TYPE_ICON[p.type]}
        </PastelIcon>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.92rem', lineHeight: 1.3 }}>
            {p.name}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
            {t.portfolioType[p.type]} · {t.portfolios.share(formatPct(p.weightPct, { dp: 0 }))}
          </Typography>
        </Box>
        <StatusChip status={p.status} locale={locale} />
      </Stack>
      <Stack direction="row" spacing={1} sx={{ mt: { xs: 1, sm: 1.5 }, alignItems: 'baseline', flexWrap: 'wrap', rowGap: 0.5 }}>
        <Money value={p.valueThb} sx={{ fontSize: { xs: '1.2rem', sm: '1.3rem' }, fontWeight: 700, lineHeight: 1.2 }} />
        {p.reason.kind !== 'EMPTY' && (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <DeltaChip value={p.move.pct} />
            <Typography variant="caption" color="text.secondary">
              {moveLabel}
            </Typography>
          </Stack>
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: { xs: 0.5, sm: 1 }, display: '-webkit-box', WebkitBoxOrient: 'vertical', overflow: 'hidden', WebkitLineClamp: { xs: 1, sm: 2 } }}>
        {mask(reasonText(t, p))}
      </Typography>
    </Paper>
  )
}

export function PortfolioGrid({ portfolios }: { portfolios: PortfolioCardView[] }) {
  const t = useT(dashboardMessages)
  return (
    <Box component="section" aria-label={t.portfolios.title}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1, px: 0.5 }}>
        <Typography variant="h6" component="h2">
          {t.portfolios.title}
        </Typography>
        <Button component={Link} href={routes.portfolios()} size="small" endIcon={<ChevronRightOutlinedIcon />}>
          {t.portfolios.seeAll}
        </Button>
      </Stack>
      <Grid container spacing={{ xs: 1.5, md: 2 }}>
        {portfolios.map((p) => (
          <Grid key={p.id} size={{ xs: 12, sm: 6, lg: 4 }}>
            <PortfolioCard p={p} />
          </Grid>
        ))}
      </Grid>
    </Box>
  )
}

/* ───────────────────────────── DASH-04 ───────────────────────────── */

function MoverRow({ m }: { m: Mover }) {
  return (
    <ButtonBase
      component={Link}
      href={routes.instrument(m.instrumentId)}
      sx={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 1, py: 0.75, px: 1, mx: -1, borderRadius: 2, textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.88rem', lineHeight: 1.3 }}>
          {m.symbol}
        </Typography>
        <Money value={m.dayChangeThb} sign dp={0} sx={{ fontSize: '0.75rem', color: 'text.secondary' }} />
      </Box>
      <DeltaChip value={m.dayChangePct} />
    </ButtonBase>
  )
}

export function MoversCard({ movers }: { movers: DashboardData['movers'] }) {
  const t = useT(dashboardMessages)
  const none = movers.up.length === 0 && movers.down.length === 0
  return (
    <SectionCard title={t.movers.title} subtitle={t.movers.subtitle} sx={{ height: '100%' }}>
      {none ? (
        <EmptyState compact icon="📈" title={t.movers.empty} />
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 3 }}>
          {(['up', 'down'] as const).map((side) => (
            <Box key={side} sx={{ minWidth: 0 }}>
              <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 0.25 }}>
                {side === 'up' ? t.movers.up : t.movers.down}
              </Typography>
              {movers[side].length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
                  {side === 'up' ? t.movers.noneUp : t.movers.noneDown}
                </Typography>
              ) : (
                movers[side].map((m) => <MoverRow key={m.instrumentId} m={m} />)
              )}
            </Box>
          ))}
        </Box>
      )}
    </SectionCard>
  )
}

/* ───────────────────────────── DASH-05 ───────────────────────────── */

const UPCOMING_TONE: Record<UpcomingEvent['kind'], PastelName> = {
  XD: 'mint',
  DIVIDEND_PAY: 'mint',
  BUCKET_DUE: 'coral',
  BUCKET_CONTRIBUTION: 'peach',
  THESIS_REVIEW: 'lilac',
  DCA: 'sky',
  EARNINGS: 'pink',
  MACRO: 'butter',
  AI_FOLLOW_UP: 'lavender',
}

function eventHref(e: UpcomingEvent): string {
  if (e.entity.type === 'AI_REPORT') return routes.aiReport(e.entity.id)
  if (e.entity.type === 'AI_FOLLOW_UP') return `${routes.aiAssets()}#follow-ups`
  if (e.entity.type === 'BUCKET') return routes.bucket(e.entity.id)
  if (e.entity.type === 'PORTFOLIO') return e.kind === 'DCA' ? routes.strategy(e.entity.id) : routes.portfolio(e.entity.id)
  return routes.instrument(e.entity.id)
}

export function UpcomingCard({ events, days }: { events: UpcomingEvent[]; days: number }) {
  const t = useT(dashboardMessages)
  const locale = useLocale()
  const shown = events.slice(0, 8)
  const fromAi = shown.some((e) => e.kind === 'MACRO' || e.kind === 'EARNINGS' || e.kind === 'AI_FOLLOW_UP')
  return (
    <SectionCard dense title={t.upcoming.title(days)} sx={{ height: '100%' }}>
      {events.length === 0 ? (
        <EmptyState compact icon="🗓️" title={t.upcoming.empty} description={t.upcoming.emptyHint} />
      ) : (
        <Stack sx={{ pb: 1 }}>
          {shown.map((e) => {
            const tone = pastel[UPCOMING_TONE[e.kind]]
            const day = Number(e.date.slice(8, 10))
            const month = new Intl.DateTimeFormat(locale === 'th' ? 'th-TH' : 'en-US', { month: 'short', timeZone: 'UTC' }).format(toDate(e.date))
            const when = e.daysLeft === 0 ? t.upcoming.today : e.daysLeft === 1 ? t.upcoming.tomorrow : t.upcoming.inDays(e.daysLeft)
            return (
              <RowLink key={e.id} href={eventHref(e)} testId="upcoming-row">
                <Box
                  sx={{ width: 44, flexShrink: 0, py: 0.5, borderRadius: 2.5, textAlign: 'center', bgcolor: tone.bg, color: tone.fg, lineHeight: 1.15 }}
                >
                  <Box className="tnum" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
                    {day}
                  </Box>
                  <Box sx={{ fontSize: '0.68rem', fontWeight: 600 }}>{month}</Box>
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '0.88rem', lineHeight: 1.35, ...clamp(2) }}>{t.upcoming.kind[e.kind](e.name)}</Typography>
                  <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.25 }}>
                    {when}
                    {e.time && ` · ${e.time}`}
                    {e.amount !== null && (
                      <>
                        {' · '}
                        {t.upcoming.hint[e.kind]} <Money value={e.amount} currency={e.currency} dp={e.amount >= 1000 ? 0 : 2} />
                      </>
                    )}
                    {e.amount === null && ` · ${e.detail || t.upcoming.hint[e.kind]}`}
                  </Typography>
                </Box>
              </RowLink>
            )
          })}
          {events.length > shown.length && (
            <Typography variant="caption" color="text.secondary" sx={{ px: 2.5, py: 0.75 }}>
              +{events.length - shown.length}
            </Typography>
          )}
          {/* AI-08: macro / earnings rows come from Claude */}
          {fromAi && (
            <Box sx={{ px: 2, pt: 1 }}>
              <AiDisclaimer dense locale={locale} />
            </Box>
          )}
        </Stack>
      )}
    </SectionCard>
  )
}
