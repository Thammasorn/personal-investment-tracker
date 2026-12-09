'use client'
import ReplayOutlinedIcon from '@mui/icons-material/ReplayOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime } from '@/lib/format'
import { EmptyState, PastelChip, SectionCard } from '@/ui'
import { riskMessages } from './riskMessages'
import { RISK_MAX_SCORE, type RiskLevel } from './riskProfile'
import { RiskQuiz } from './RiskQuiz'
import { RISK_LEVEL_TONE, RiskResult } from './RiskResult'

export type RiskHistoryItem = { id: string; score: number; level: RiskLevel; createdAt: string }

/** /settings/risk — latest result, the questionnaire (retake any time) and the history. */
export function RiskPanel({ history, fallbackLevel }: { history: RiskHistoryItem[]; /** `riskLevel` from settings when no assessment row exists (e.g. imported / seeded) */ fallbackLevel?: RiskLevel | null }) {
  const r = useT(riskMessages)
  const locale = useLocale()
  const router = useRouter()
  const [quiz, setQuiz] = useState(false)
  const latest = history[0]

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, lg: 7 }}>
        {quiz ? (
          <SectionCard title={latest ? r.retake : r.startFirst} subtitle={r.intro}>
            <RiskQuiz
              onCancel={() => setQuiz(false)}
              cancelLabel={r.back}
              onSaved={() => {
                setQuiz(false)
                router.refresh()
              }}
            />
          </SectionCard>
        ) : latest ? (
          <SectionCard
            title={r.resultTitle}
            subtitle={formatDateTime(latest.createdAt, locale)}
            action={
              <Button size="small" variant="outlined" startIcon={<ReplayOutlinedIcon />} onClick={() => setQuiz(true)} data-testid="risk-retake">
                {r.retake}
              </Button>
            }
          >
            <RiskResult level={latest.level} score={latest.score} />
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 2, pt: 1.5, borderTop: '1px solid var(--pt-border)' }}>
              {r.usedBy}
            </Typography>
          </SectionCard>
        ) : fallbackLevel ? (
          <SectionCard
            title={r.resultTitle}
            action={
              <Button size="small" variant="contained" onClick={() => setQuiz(true)} data-testid="risk-start">
                {r.start}
              </Button>
            }
          >
            <RiskResult level={fallbackLevel} />
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 2, pt: 1.5, borderTop: '1px solid var(--pt-border)' }}>
              {r.levelOnly}
            </Typography>
          </SectionCard>
        ) : (
          <SectionCard>
            <EmptyState
              icon="🧭"
              title={r.noResultTitle}
              description={`${r.noResultBody} ${r.introTime}`}
              action={
                <Button variant="contained" onClick={() => setQuiz(true)} data-testid="risk-start">
                  {r.start}
                </Button>
              }
            />
          </SectionCard>
        )}
      </Grid>

      <Grid size={{ xs: 12, lg: 5 }}>
        <SectionCard title={r.historyTitle} subtitle={r.historySubtitle} dense>
          {history.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, pb: 2.5 }}>
              {r.historyEmpty}
            </Typography>
          ) : (
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }} data-testid="risk-history">
              {history.map((h, i) => (
                <Stack
                  key={h.id}
                  component="li"
                  direction="row"
                  spacing={1.5}
                  sx={{ alignItems: 'center', px: 2.5, py: 1.25, borderTop: '1px solid var(--pt-border)' }}
                >
                  <PastelChip tone={RISK_LEVEL_TONE[h.level]} sx={{ minWidth: 30, justifyContent: 'center' }}>
                    <span className="tnum">{h.level}</span>
                  </PastelChip>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>
                      {r.levels[h.level].name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" className="tnum" component="div">
                      {formatDateTime(h.createdAt, locale)} · {r.score(h.score, RISK_MAX_SCORE)}
                    </Typography>
                  </Box>
                  {i === 0 && <PastelChip tone="grey">{r.current}</PastelChip>}
                </Stack>
              ))}
            </Box>
          )}
        </SectionCard>
      </Grid>
    </Grid>
  )
}
