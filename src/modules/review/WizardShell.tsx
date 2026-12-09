'use client'
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import LinearProgress from '@mui/material/LinearProgress'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Step from '@mui/material/Step'
import StepButton from '@mui/material/StepButton'
import Stepper from '@mui/material/Stepper'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import { useT } from '@/i18n/client'
import { LinkButton, PageHeader, PastelChip } from '@/ui'
import { reviewMessages } from './messages'

/**
 * Frame of the review wizards: header, stepper (labels on desktop, "step x of n" + bar on a
 * phone), the current step, and a back / next bar that turns into "finish" on the last step.
 */
export function WizardShell({
  title,
  subtitle,
  minutes,
  steps,
  step,
  onStep,
  onFinish,
  finishing,
  children,
}: {
  title: string
  subtitle: string
  minutes: number
  steps: string[]
  step: number
  onStep: (n: number) => void
  onFinish: () => void
  finishing: boolean
  children: ReactNode
}) {
  const t = useT(reviewMessages)
  const last = step === steps.length - 1
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} actions={<PastelChip tone="sky">{t.minutes(minutes)}</PastelChip>} />

      <Box sx={{ display: { xs: 'none', md: 'block' }, mb: 2 }}>
        <Stepper nonLinear activeStep={step} alternativeLabel>
          {steps.map((label, i) => (
            <Step key={label} completed={i < step}>
              <StepButton onClick={() => onStep(i)}>{label}</StepButton>
            </Step>
          ))}
        </Stepper>
      </Box>
      <Box sx={{ display: { xs: 'block', md: 'none' }, mb: 1.5 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.5 }}>
          <Typography variant="caption" color="text.secondary">
            {t.stepOf(step + 1, steps.length)}
          </Typography>
          <Typography variant="caption" sx={{ fontWeight: 600 }}>
            {steps[step]}
          </Typography>
        </Stack>
        <LinearProgress variant="determinate" value={((step + 1) / steps.length) * 100} sx={{ borderRadius: 4, height: 6 }} />
      </Box>

      <Box data-testid={`wizard-step-${step}`}>{children}</Box>

      <Paper
        elevation={0}
        sx={{
          mt: 2,
          p: 1.5,
          // phones: keep clear of the shell's quick-add button in the bottom-right corner
          pr: { xs: 10, md: 1.5 },
          display: 'flex',
          gap: 1,
          justifyContent: 'space-between',
          alignItems: 'center',
          position: { xs: 'sticky', md: 'static' },
          bottom: { xs: 'calc(64px + env(safe-area-inset-bottom))', md: 'auto' },
          zIndex: 5,
          border: '1px solid var(--pt-border)',
        }}
      >
        <Button startIcon={<ArrowBackOutlinedIcon />} disabled={step === 0 || finishing} onClick={() => onStep(step - 1)}>
          {t.back}
        </Button>
        {last ? (
          <Button variant="contained" startIcon={<CheckOutlinedIcon />} loading={finishing} onClick={onFinish} data-testid="finish-review">
            {finishing ? t.finishing : t.finish}
          </Button>
        ) : (
          <Button variant="contained" endIcon={<ArrowForwardOutlinedIcon />} onClick={() => onStep(step + 1)} data-testid="next-step">
            {t.next}
          </Button>
        )}
      </Paper>
    </>
  )
}

/** Shown instead of the wizard once the period's review is finished. */
export function ReviewDone({ completedAt, notePageId, hubHref, noteHref }: { completedAt: string; notePageId: string | null; hubHref: string; noteHref: string | null }) {
  const t = useT(reviewMessages)
  return (
    <Paper elevation={0} sx={{ p: { xs: 3, md: 5 }, textAlign: 'center', border: '1px solid var(--pt-border)' }} data-testid="review-done">
      <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
        {t.doneTitle}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        {t.doneBody(completedAt)}
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'center' }}>
        {notePageId && noteHref && (
          <LinkButton variant="contained" href={noteHref}>
            {t.openNote}
          </LinkButton>
        )}
        <LinkButton variant="outlined" href={hubHref}>
          {t.backToHub}
        </LinkButton>
      </Stack>
    </Paper>
  )
}
