'use client'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import Box from '@mui/material/Box'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { StartChecklist, StartStepKey } from '@/server/dashboard/start'
import { pastel } from '@/theme/tokens'
import { LinkButton, PastelChip, SectionCard } from '@/ui'
import { dashboardMessages } from './messages'
import { START_HIDDEN_COOKIE } from './start-cookie'

/**
 * First weeks: what is still worth setting up, in order, each with one button that goes straight
 * to it. Derived from the user's data; "ซ่อน" hides it on this device.
 */
export function GettingStartedCard({ checklist }: { checklist: StartChecklist }) {
  const t = useT(dashboardMessages)
  const [hidden, setHidden] = useState(false)
  if (hidden) return null

  const href: Record<StartStepKey, string> = {
    portfolio: routes.portfolios({ new: true }),
    transaction: checklist.firstPortfolioId
      ? routes.portfolio(checklist.firstPortfolioId)
      : routes.portfolios(),
    goal: routes.goals(),
    plan: checklist.firstPortfolioId ? routes.strategy(checklist.firstPortfolioId) : routes.goals(),
    ai: routes.aiPrompts(),
  }
  const required = checklist.steps.filter((s) => !s.optional)
  const done = required.filter((s) => s.done).length
  const next = checklist.steps.find((s) => !s.done && !s.optional)?.key

  const hide = () => {
    document.cookie = `${START_HIDDEN_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
    setHidden(true)
  }

  return (
    <Box data-testid="getting-started">
      <SectionCard
        title={t.start.title}
        subtitle={t.start.subtitle}
        action={
          <IconButton
            size="small"
            onClick={hide}
            aria-label={t.start.hide}
            data-testid="start-hide"
          >
            <CloseOutlinedIcon fontSize="small" />
          </IconButton>
        }
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1.5 }}>
          <LinearProgress
            variant="determinate"
            value={(done / required.length) * 100}
            sx={{ flex: 1, height: 8, borderRadius: 4 }}
          />
          <Typography
            variant="caption"
            color="text.secondary"
            className="tnum"
            sx={{ flexShrink: 0 }}
          >
            {t.start.progress(done, required.length)}
          </Typography>
        </Stack>
        <Stack spacing={0.75}>
          {checklist.steps.map((s, i) => (
            <Stack
              key={s.key}
              direction="row"
              spacing={1.25}
              sx={{
                alignItems: 'center',
                p: 1,
                borderRadius: 3,
                bgcolor: s.key === next ? pastel.accent.bg : 'transparent',
              }}
              data-testid={`start-step-${s.key}`}
              data-done={s.done}
            >
              {s.done ? (
                <CheckCircleOutlinedIcon
                  sx={{ color: pastel.mint.fg, fontSize: 22, flexShrink: 0 }}
                />
              ) : (
                <Box
                  sx={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    border: '2px solid var(--pt-border)',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    color: 'text.secondary',
                    flexShrink: 0,
                  }}
                  className="tnum"
                >
                  {i + 1}
                </Box>
              )}
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Stack
                  direction="row"
                  spacing={0.75}
                  sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}
                >
                  <Typography
                    variant="body2"
                    sx={{
                      fontWeight: 600,
                      color: s.done ? 'text.secondary' : 'text.primary',
                      textDecoration: s.done ? 'line-through' : 'none',
                    }}
                  >
                    {t.start.steps[s.key].title}
                  </Typography>
                  {s.optional && !s.done && <PastelChip tone="grey">{t.start.optional}</PastelChip>}
                </Stack>
                {!s.done && (
                  <Typography variant="caption" color="text.secondary" component="div">
                    {t.start.steps[s.key].why}
                  </Typography>
                )}
              </Box>
              {!s.done && (
                <LinkButton
                  href={href[s.key]}
                  size="small"
                  variant={s.key === next ? 'contained' : 'text'}
                  sx={{ flexShrink: 0 }}
                >
                  {t.start.go}
                </LinkButton>
              )}
            </Stack>
          ))}
        </Stack>
      </SectionCard>
    </Box>
  )
}
