'use client'
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { completeOnboardingAction } from '@/server/settings/actions'
import { pastel, type PastelName } from '@/theme/tokens'
import { PastelIcon } from '@/ui'
import { settingsMessages } from './messages'
import { riskMessages } from './riskMessages'
import type { RiskLevel } from './riskProfile'
import { RiskQuiz } from './RiskQuiz'
import { RISK_LEVEL_TONE, RiskResult } from './RiskResult'
import { Glyph } from '@/ui/Glyph'

const STEPS = ['welcome', 'risk', 'start', 'done'] as const
const PAIN_TONES: PastelName[] = ['sky', 'mint', 'pink', 'peach']
const POINTER: Record<'portfolio' | 'goal' | 'bucket' | 'ai', { href: string; tone: PastelName }> = {
  portfolio: { href: routes.portfolios({ new: true }), tone: 'sky' },
  goal: { href: routes.goals(), tone: 'mint' },
  bucket: { href: routes.buckets(), tone: 'peach' },
  ai: { href: routes.aiPrompts(), tone: 'lilac' },
}

/**
 * First-run tour (shown by the dashboard while `onboardingDone` is false): what the app does
 * for the four pains → optional risk quiz → where to start → done. Every exit — finishing,
 * skipping, or following a pointer — marks onboarding as done so it never nags again.
 */
export function OnboardingFlow({ name, riskLevel }: { name: string; riskLevel: RiskLevel | null }) {
  const t = useT(settingsMessages)
  const o = t.onboarding
  const r = useT(riskMessages)
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [level, setLevel] = useState<RiskLevel | null>(riskLevel)
  const [quizOpen, setQuizOpen] = useState(false)
  const [leaving, setLeaving] = useState<string | null>(null)
  const current = STEPS[step]!
  const last = step === STEPS.length - 1

  async function leave(href: string) {
    if (leaving) return
    setLeaving(href)
    const res = await completeOnboardingAction()
    if (!res.ok) {
      setLeaving(null)
      toast.error(res.error)
      return
    }
    router.replace(href)
    router.refresh()
  }

  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', pt: { xs: 0.5, md: 2 } }} data-testid="onboarding">
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 2 }}>
        <Stack direction="row" spacing={0.75} sx={{ flex: 1 }} role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label={o.stepOf(step + 1, STEPS.length)}>
          {STEPS.map((s, i) => (
            <Box key={s} sx={{ flex: 1, height: 6, borderRadius: 999, bgcolor: i <= step ? pastel.accent.main : 'var(--pt-grey-bg)', transition: 'background-color .2s' }} />
          ))}
        </Stack>
        <Typography variant="caption" color="text.secondary" className="tnum" sx={{ flexShrink: 0 }}>
          {o.stepOf(step + 1, STEPS.length)}
        </Typography>
        {!last && (
          <Button size="small" color="inherit" onClick={() => void leave(routes.home())} loading={leaving === routes.home()} disabled={!!leaving} data-testid="onboarding-skip" sx={{ flexShrink: 0, color: 'text.secondary' }}>
            {o.skip}
          </Button>
        )}
      </Stack>

      <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 } }}>
        {current === 'welcome' && (
          <Stack spacing={2.5}>
            <Box>
              <Typography variant="h2" component="h1" sx={{ fontSize: { xs: '1.5rem', sm: '1.75rem' } }}>
                {o.welcomeTitle(name)}
              </Typography>
              <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>
                {o.welcomeBody}
              </Typography>
            </Box>
            <Grid container spacing={1.5}>
              {o.pains.map((p, i) => (
                <Grid key={p.pain} size={{ xs: 12, sm: 6 }}>
                  <Stack direction="row" spacing={1.5} sx={{ p: 1.75, height: '100%', borderRadius: '16px', bgcolor: pastel[PAIN_TONES[i % PAIN_TONES.length]!].bg, alignItems: 'flex-start' }}>
                    <Box sx={{ fontSize: 26, lineHeight: 1.2 }} aria-hidden>
                      <Glyph icon={p.icon} />
                    </Box>
                    <Box>
                      <Typography variant="caption" component="div" sx={{ color: pastel[PAIN_TONES[i % PAIN_TONES.length]!].fg, fontWeight: 500 }}>
                        {o.painPrefix}: {p.pain}
                      </Typography>
                      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700, lineHeight: 1.35 }}>
                        {p.benefit}
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                        {p.fix}
                      </Typography>
                    </Box>
                  </Stack>
                </Grid>
              ))}
            </Grid>
          </Stack>
        )}

        {current === 'risk' && (
          <Stack spacing={2.5}>
            <Box>
              <Typography variant="h3" component="h1">
                {o.riskTitle}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                {o.riskBody}
              </Typography>
            </Box>
            {quizOpen ? (
              <RiskQuiz
                onCancel={() => setQuizOpen(false)}
                cancelLabel={o.riskSkip}
                onSaved={(res) => {
                  setLevel(res.level)
                  setQuizOpen(false)
                }}
              />
            ) : level ? (
              <Stack spacing={2}>
                <Stack direction="row" spacing={1.5} sx={{ p: 1.75, borderRadius: '16px', bgcolor: pastel[RISK_LEVEL_TONE[level]].bg, alignItems: 'center' }}>
                  <CheckCircleOutlinedIcon sx={{ color: pastel[RISK_LEVEL_TONE[level]].fg }} />
                  <Box>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: pastel[RISK_LEVEL_TONE[level]].fg }}>
                      {o.riskDoneTitle(level, r.levels[level].name)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {o.riskDoneBody}
                    </Typography>
                  </Box>
                </Stack>
                <RiskResult level={level} compact />
                <Box>
                  <Button size="small" variant="outlined" onClick={() => setQuizOpen(true)}>
                    {r.retake}
                  </Button>
                </Box>
              </Stack>
            ) : (
              <Stack spacing={1.5} sx={{ alignItems: 'center', textAlign: 'center', py: 3 }}>
                <Box sx={{ fontSize: 44, lineHeight: 1 }} aria-hidden>
                  <Glyph icon="🧭" />
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
                  {r.intro}
                </Typography>
                <Button variant="contained" onClick={() => setQuizOpen(true)} data-testid="onboarding-risk-start">
                  {r.start}
                </Button>
                <Typography variant="caption" color="text.secondary">
                  {r.introTime}
                </Typography>
              </Stack>
            )}
          </Stack>
        )}

        {current === 'start' && (
          <Stack spacing={2.5}>
            <Box>
              <Typography variant="h3" component="h1">
                {o.startTitle}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                {o.startBody}
              </Typography>
            </Box>
            <Grid container spacing={1.5}>
              {o.pointers.map((p) => {
                const def = POINTER[p.key]
                return (
                  <Grid key={p.key} size={{ xs: 12, sm: 6 }}>
                    <Paper variant="outlined" sx={{ height: '100%', overflow: 'hidden', '&:hover': { borderColor: pastel[def.tone].main } }}>
                      <ButtonBase
                        onClick={() => void leave(def.href)}
                        disabled={!!leaving}
                        data-testid={`onboarding-pointer-${p.key}`}
                        sx={{ display: 'flex', width: '100%', height: '100%', p: 2, gap: 1.5, alignItems: 'flex-start', justifyContent: 'flex-start', textAlign: 'left' }}
                      >
                        <PastelIcon tone={def.tone}>{p.icon}</PastelIcon>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography variant="h6" component="p">
                            {p.title}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" component="div">
                            {p.body}
                          </Typography>
                          <Stack direction="row" spacing={0.5} sx={{ mt: 1, alignItems: 'center', color: pastel[def.tone].fg, fontSize: '0.8rem', fontWeight: 600 }}>
                            <span>{p.cta}</span>
                            <ArrowForwardOutlinedIcon sx={{ fontSize: 16 }} />
                          </Stack>
                        </Box>
                      </ButtonBase>
                    </Paper>
                  </Grid>
                )
              })}
            </Grid>
            {/* a note for whoever installs the app — not something to show its owner in production */}
            {process.env.NODE_ENV !== 'production' && (
              <Box sx={{ p: 1.75, borderRadius: '16px', bgcolor: pastel.grey.bg }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                  {o.demoTitle}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {o.demoBody}
                </Typography>
              </Box>
            )}
          </Stack>
        )}

        {current === 'done' && (
          <Stack spacing={2.5} sx={{ alignItems: 'center', textAlign: 'center', py: { xs: 1, sm: 2 } }}>
            <Typography variant="h2" component="h1" sx={{ fontSize: { xs: '1.5rem', sm: '1.75rem' } }}>
              {o.doneTitle}
            </Typography>
            <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 460 }}>
              {o.doneBody}
            </Typography>
            <Stack component="ul" spacing={1} sx={{ listStyle: 'none', m: 0, p: 0, textAlign: 'left', maxWidth: 460 }}>
              {o.doneTips.map((tip) => (
                <Stack key={tip} component="li" direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
                  <CheckCircleOutlinedIcon sx={{ fontSize: 18, mt: '2px', color: pastel.mint.main }} />
                  <Typography variant="body2">{tip}</Typography>
                </Stack>
              ))}
            </Stack>
          </Stack>
        )}

        {/* phones: keep the primary button left of the floating quick-add button */}
        <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 3.5, pr: { xs: 9, md: 0 } }}>
          <Button color="inherit" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={!!leaving} sx={{ visibility: step === 0 ? 'hidden' : 'visible' }} data-testid="onboarding-back">
            {o.back}
          </Button>
          {last ? (
            <Button variant="contained" size="large" onClick={() => void leave(routes.home())} loading={leaving === routes.home()} disabled={!!leaving} data-testid="onboarding-finish">
              {o.finish}
            </Button>
          ) : (
            // the quiz has its own Next/Back; hide the outer one so there is a single way forward
            !(current === 'risk' && quizOpen) && (
              <Button variant="contained" size="large" onClick={() => setStep((s) => s + 1)} disabled={!!leaving} data-testid="onboarding-next">
                {current === 'risk' && !level ? o.riskSkip : o.next}
              </Button>
            )
          )}
        </Stack>
      </Paper>
    </Box>
  )
}
