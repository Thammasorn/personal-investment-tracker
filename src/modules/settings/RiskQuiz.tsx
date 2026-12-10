'use client'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { saveRiskAssessmentAction } from '@/server/settings/actions'
import { pastel } from '@/theme/tokens'
import { riskMessages } from './riskMessages'
import { RISK_QUESTIONS, missingRiskAnswers, type RiskAnswers, type RiskLevel, type RiskQuestionId } from './riskProfile'

export type RiskQuizResult = { score: number; level: RiskLevel }

/**
 * ACC-03 questionnaire, one question per screen (big tap targets for phones). Choosing an answer
 * moves to the next question by itself; the last one needs an explicit "ดูผลลัพธ์". Saves the
 * assessment itself and reports the result through `onSaved`. Reused by onboarding.
 */
export function RiskQuiz({
  onSaved,
  onCancel,
  cancelLabel,
}: {
  onSaved: (result: RiskQuizResult) => void
  /** shown as a text button on the first question (e.g. "ยกเลิก" / "ทำทีหลัง") */
  onCancel?: () => void
  cancelLabel?: string
}) {
  const r = useT(riskMessages)
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<RiskAnswers>({})
  const [saving, setSaving] = useState(false)
  const advance = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (advance.current && clearTimeout(advance.current)), [])

  const total = RISK_QUESTIONS.length
  const question = RISK_QUESTIONS[step]!
  const text = r.questions[question.id]
  const chosen = answers[question.id]
  const isLast = step === total - 1
  const answered = total - missingRiskAnswers(answers).length

  function choose(id: RiskQuestionId, option: number) {
    setAnswers((a) => ({ ...a, [id]: option }))
    if (advance.current) clearTimeout(advance.current)
    // move on by itself so ten questions take ten taps
    if (!isLast) advance.current = setTimeout(() => setStep((s) => Math.min(s + 1, total - 1)), 260)
  }

  async function submit() {
    const missing = missingRiskAnswers(answers)
    if (missing.length > 0) {
      toast.error(r.answerAll)
      setStep(RISK_QUESTIONS.findIndex((q) => q.id === missing[0]))
      return
    }
    setSaving(true)
    const res = await saveRiskAssessmentAction({ answers: answers as Record<RiskQuestionId, number> })
    setSaving(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(r.saved)
    onSaved({ score: res.data.score, level: res.data.level })
  }

  return (
    <Stack spacing={2.5} data-testid="risk-quiz">
      <Box>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 0.75 }}>
          <Typography variant="caption" color="text.secondary" className="tnum">
            {r.questionOf(step + 1, total)}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {r.introTime}
          </Typography>
        </Stack>
        <LinearProgress
          variant="determinate"
          value={(answered / total) * 100}
          aria-label={r.questionOf(step + 1, total)}
          sx={{ height: 6, borderRadius: 999, bgcolor: 'var(--pt-grey-bg)', '& .MuiLinearProgress-bar': { borderRadius: 999, bgcolor: pastel.accent.main } }}
        />
      </Box>

      <Box sx={{ minHeight: { xs: 0, sm: 64 } }}>
        <Typography variant="h5" component="h3" id={`risk-q-${question.id}`}>
          {text.q}
        </Typography>
        {text.hint && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {text.hint}
          </Typography>
        )}
      </Box>

      <Stack spacing={1} role="radiogroup" aria-labelledby={`risk-q-${question.id}`}>
        {text.options.map((label, i) => {
          const option = i + 1
          const selected = chosen === option
          return (
            <ButtonBase
              key={option}
              role="radio"
              aria-checked={selected}
              onClick={() => choose(question.id, option)}
              data-testid={`risk-option-${option}`}
              sx={{
                justifyContent: 'flex-start',
                textAlign: 'left',
                gap: 1.5,
                px: 1.75,
                py: 1.5,
                minHeight: 52,
                borderRadius: '16px',
                border: '1px solid',
                borderColor: selected ? pastel.accent.main : 'var(--pt-border)',
                bgcolor: selected ? pastel.accent.bg : 'var(--pt-surface)',
                transition: 'background-color .12s, border-color .12s',
                '&:hover': { borderColor: pastel.accent.main },
                '&.Mui-focusVisible': { outline: `2px solid ${pastel.accent.main}`, outlineOffset: 2 },
              }}
            >
              <Box
                aria-hidden
                sx={{
                  width: 26,
                  height: 26,
                  flexShrink: 0,
                  borderRadius: '50%',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  bgcolor: selected ? pastel.accent.main : pastel.grey.bg,
                  color: selected ? 'var(--pt-surface)' : pastel.grey.fg,
                }}
              >
                {String.fromCharCode(65 + i)}
              </Box>
              <Typography variant="body2" sx={{ fontWeight: selected ? 600 : 400, color: selected ? pastel.accent.fg : 'text.primary' }}>
                {label}
              </Typography>
            </ButtonBase>
          )
        })}
      </Stack>

      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', pt: 0.5 }}>
        {step === 0 ? (
          onCancel ? (
            <Button color="inherit" onClick={onCancel} disabled={saving} data-testid="risk-cancel">
              {cancelLabel}
            </Button>
          ) : (
            <span />
          )
        ) : (
          <Button color="inherit" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={saving} data-testid="risk-back">
            {r.back}
          </Button>
        )}
        {isLast ? (
          <Button variant="contained" onClick={() => void submit()} loading={saving} disabled={chosen === undefined} data-testid="risk-submit">
            {r.seeResult}
          </Button>
        ) : (
          // choosing an answer moves on by itself; "ถัดไป" only matters after going back
          chosen !== undefined && (
            <Button color="inherit" onClick={() => setStep((s) => s + 1)} data-testid="risk-next">
              {r.next}
            </Button>
          )
        )}
      </Stack>
    </Stack>
  )
}
