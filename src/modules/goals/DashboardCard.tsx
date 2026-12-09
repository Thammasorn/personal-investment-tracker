import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { getDriftReports, getGoalSummaries } from '@/server/goals'
import { pastel } from '@/theme/tokens'
import { SectionCard } from '@/ui/Cards'
import { LinkButton } from '@/ui/LinkButton'
import { Money } from '@/ui/Money'
import { GoalRing, VERDICT_TONE, VerdictChip, goalIcon } from './GoalBits'
import { LinkBox, LinkText } from './links'
import { goalsMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const MAX_ROWS = 3

/** Dashboard slot (server component): how many goals are on track, the top ones, and any portfolio off its plan. */
export default async function DashboardCard({ userId }: { userId: string }) {
  const [t, goals, drifts] = await Promise.all([getT(goalsMessages), getGoalSummaries(userId), getDriftReports(userId)])
  const off = drifts.filter((d) => d.hasTargets && d.outOfBand)
  if (goals.length === 0) {
    return (
      <SectionCard title={t.dash.title} sx={{ height: '100%' }}>
        <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
          <Typography variant="body2" color="text.secondary">
            <Glyph icon="🎯" /> {t.dash.emptyBody}
          </Typography>
          <LinkButton href={routes.goals()} size="small" variant="outlined">
            {t.dash.empty}
          </LinkButton>
        </Stack>
      </SectionCard>
    )
  }
  const onTrack = goals.filter((g) => g.verdict === 'ACHIEVED' || g.verdict === 'ON_TRACK').length
  return (
    <SectionCard
      title={t.dash.title}
      action={
        <LinkButton href={routes.goals()} size="small">
          {t.dash.all}
        </LinkButton>
      }
      sx={{ height: '100%' }}
    >
      <Typography variant="body2" sx={{ fontWeight: 600, color: onTrack === goals.length ? pastel.mint.fg : pastel.peach.fg, mb: 1.5 }} data-testid="goals-on-track">
        {t.dash.onTrack(onTrack, goals.length)}
      </Typography>
      <Stack spacing={1.5}>
        {goals.slice(0, MAX_ROWS).map((g) => (
          <LinkBox
            key={g.id}
            href={routes.goal(g.id)}
            sx={{ display: 'flex', alignItems: 'center', gap: 1.5, color: 'inherit', textDecoration: 'none', '&:hover .goal-name': { textDecoration: 'underline' } }}
          >
            <GoalRing pct={g.progressPct} tone={VERDICT_TONE[g.verdict]} size={44} thickness={4} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography className="goal-name" variant="body2" noWrap sx={{ fontWeight: 600 }}>
                <Glyph icon={goalIcon(g)} /> {g.name}
              </Typography>
              <Typography variant="caption" color="text.secondary" className="tnum">
                <Money value={g.currentValueThb} dp={0} compact /> / <Money value={g.targetAmount} dp={0} compact />
              </Typography>
            </Box>
            <VerdictChip verdict={g.verdict} t={t} />
          </LinkBox>
        ))}
      </Stack>
      {off.slice(0, 2).map((d) => (
        <LinkText
          key={d.portfolioId}
          href={routes.strategy(d.portfolioId)}
          variant="caption"
          sx={{ display: 'block', mt: 1.5, px: 1.25, py: 0.75, borderRadius: 2, bgcolor: pastel.peach.bg, color: pastel.peach.fg, textDecoration: 'none' }}
        >
          <Glyph icon="⚖️" /> {t.dash.drift(d.portfolioName)}
        </LinkText>
      ))}
    </SectionCard>
  )
}
