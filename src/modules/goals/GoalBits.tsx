import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import type { Locale } from '@/domain/enums'
import type { GoalVerdict } from '@/domain/goals'
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { GoalSummary } from '@/server/goals/goals'
import { pastel, type PastelName } from '@/theme/tokens'
import { PastelIcon } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { Money } from '@/ui/Money'
import { LinkPaper } from './links'
import type { GoalsMessages } from './messages'
import { sharePctText } from './split-bits'
import { Glyph } from '@/ui/Glyph'

export const VERDICT_TONE: Record<GoalVerdict, PastelName> = {
  ACHIEVED: 'mint',
  ON_TRACK: 'mint',
  AT_RISK: 'butter',
  BEHIND: 'peach',
  OVERDUE: 'coral',
}

export const CATEGORY_ICON: Record<string, string> = {
  RETIREMENT: '🏝️',
  HOME: '🏠',
  EMERGENCY: '🛟',
  EDUCATION: '🎓',
  TRAVEL: '✈️',
  OTHER: '🎯',
}

export const goalIcon = (g: { icon: string | null; category: string }) => g.icon || CATEGORY_ICON[g.category] || '🎯'

/** Progress ring with the % (or any node) in the middle. */
export function GoalRing({ pct, size = 76, tone = 'mint', thickness = 5, children }: { pct: number; size?: number; tone?: PastelName; thickness?: number; children?: ReactNode }) {
  const value = Math.max(0, Math.min(100, pct))
  return (
    <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }} role="img" aria-label={formatPct(pct, { dp: 0 })}>
      <CircularProgress variant="determinate" value={100} size={size} thickness={thickness} sx={{ color: pastel[tone].bg, position: 'absolute', inset: 0 }} />
      <CircularProgress
        variant="determinate"
        value={value}
        size={size}
        thickness={thickness}
        sx={{ color: pastel[tone].main, position: 'absolute', inset: 0, '& .MuiCircularProgress-circle': { strokeLinecap: 'round' } }}
      />
      <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
        {children ?? (
          <Typography className="tnum" sx={{ fontWeight: 700, fontSize: size * 0.24, lineHeight: 1 }}>
            {formatPct(pct, { dp: pct < 10 && pct > 0 ? 1 : 0 })}
          </Typography>
        )}
      </Box>
    </Box>
  )
}

export function VerdictChip({ verdict, t }: { verdict: GoalVerdict; t: GoalsMessages }) {
  return <PastelChip tone={VERDICT_TONE[verdict]}>{t.verdict[verdict]}</PastelChip>
}

/** One plain sentence: are we going to make it, and if not what does it take. */
export function verdictLine(
  t: GoalsMessages,
  g: Pick<GoalSummary, 'verdict' | 'reachDate' | 'extraMonthlyNeeded' | 'remainingThb'>,
  locale: Locale,
  hidden = false,
): string {
  const money = (n: number) => (hidden ? '••••' : formatMoney(n, { dp: 0 }))
  switch (g.verdict) {
    case 'ACHIEVED':
      return t.verdictLine.ACHIEVED
    case 'ON_TRACK':
      return t.verdictLine.ON_TRACK(g.reachDate ? formatDate(g.reachDate, locale, 'monthYear') : '–')
    case 'AT_RISK':
      return t.verdictLine.AT_RISK(money(g.extraMonthlyNeeded))
    case 'BEHIND':
      return t.verdictLine.BEHIND(money(g.extraMonthlyNeeded))
    case 'OVERDUE':
      return t.verdictLine.OVERDUE(money(g.remainingThb))
  }
}

/** GOAL-01/02 card: ring, amounts, due date, verdict, linked portfolios. The whole card is a link. */
export function GoalCard({ goal: g, t, locale }: { goal: GoalSummary; t: GoalsMessages; locale: Locale }) {
  const tone = VERDICT_TONE[g.verdict]
  return (
    <LinkPaper
      variant="outlined"
      href={routes.goal(g.id)}
      data-testid="goal-card"
      sx={{ display: 'block', p: 2.5, height: '100%', textDecoration: 'none', color: 'inherit', transition: 'box-shadow .15s, border-color .15s', '&:hover': { boxShadow: 'var(--pt-shadow)', borderColor: pastel[tone].main } }}
    >
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 2 }}>
        <PastelIcon tone={tone}>{goalIcon(g)}</PastelIcon>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="h6" component="h3" noWrap>
            {g.name}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
            {t.category[g.category] ?? g.category} · {t.priorityLabel(t.priority[g.priority] ?? '')}
          </Typography>
        </Box>
        <VerdictChip verdict={g.verdict} t={t} />
      </Stack>

      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <GoalRing pct={g.progressPct} tone={tone} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Money value={g.currentValueThb} dp={0} component="div" sx={{ fontSize: '1.35rem', fontWeight: 700, lineHeight: 1.25 }} />
          <Typography variant="body2" color="text.secondary" component="div">
            {t.of} <Money value={g.targetAmount} dp={0} />
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
            {t.targetDate} {formatDate(g.targetDate, locale)} · {t.monthsLeft(g.monthsLeft)}
          </Typography>
        </Box>
      </Stack>

      <Typography variant="body2" sx={{ mt: 2, color: pastel[tone].fg, bgcolor: pastel[tone].bg, borderRadius: 2, px: 1.25, py: 0.75 }} data-private={g.verdict === 'AT_RISK' || g.verdict === 'BEHIND' || g.verdict === 'OVERDUE' ? '' : undefined}>
        {verdictLine(t, g, locale)}
      </Typography>

      <Stack useFlexGap direction="row" spacing={0.75} sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 0.75 }}>
        {g.links.length === 0 ? (
          <PastelChip tone="grey">{t.noLinks}</PastelChip>
        ) : (
          g.links.map((l) => (
            <PastelChip key={`${l.kind}:${l.id}`} tone={l.kind === 'BUCKET' ? 'peach' : 'sky'}>
              {l.kind === 'BUCKET' ? <Glyph icon={l.icon ?? '🐷'} /> : null}
              {l.name}
              {l.sharePct !== null && l.sharePct < 100 ? ` ${sharePctText(l.sharePct)}` : ''}
            </PastelChip>
          ))
        )}
      </Stack>
    </LinkPaper>
  )
}
