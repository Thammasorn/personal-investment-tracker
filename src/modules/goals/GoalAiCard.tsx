'use client'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { isOverCap, type MixItem } from '@/domain/risk-model'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatDateTime, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { requestGoalReviewAction } from '@/server/ai/actions'
import type { GoalAiReview, GoalAskState } from '@/server/goals/ai-contract'
import { pastel } from '@/theme/tokens'
import { AiDisclaimer, EmptyState, LinkButton, Money, PastelChip, ReadableText, SectionCard } from '@/ui'
import { Glyph } from '@/ui/Glyph'
import { chanceMessages } from './chance-messages'
import { chanceTone } from './GoalRiskCard'

/**
 * GOAL-10 (proposed): "AI ช่วยปรับพอร์ตให้ถึงเป้า" — ask Claude (through the on-demand runner) and
 * show its newest proposal next to the app's own check: the same Monte Carlo on the proposed mix,
 * before → after, and whether the proposal stays within the goal's risk cap.
 */
export function GoalAiCard({
  goalId,
  review,
  ask,
  currentMix,
  currentMonthly,
  currentTargetDate,
  thresholds,
}: {
  goalId: string
  review: GoalAiReview | null
  ask: GoalAskState
  currentMix: MixItem[] | null
  currentMonthly: number
  currentTargetDate: string
  thresholds: { confidencePct: number; lowChancePct: number }
}) {
  const t = useT(chanceMessages)
  const locale = useLocale()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const pct = (v: number, dp = 0) => formatPct(v, { dp })

  const request = async () => {
    setBusy(true)
    const res = await requestGoalReviewAction({ goalId })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.ai.requested)
    router.refresh()
  }

  const askControl =
    ask.state === 'RUNNING' ? (
      <PastelChip tone="sky">
        <Glyph icon="✨" /> {t.ai.running}
      </PastelChip>
    ) : ask.state === 'QUEUED' ? (
      <PastelChip tone="butter">
        <Glyph icon="⏳" /> {t.ai.queued}
      </PastelChip>
    ) : (
      <Button
        size="small"
        variant={review ? 'outlined' : 'contained'}
        startIcon={<AutoAwesomeOutlinedIcon />}
        onClick={request}
        loading={busy}
        disabled={ask.connection === 'NONE'}
        data-testid="goal-ask-ai"
      >
        {review ? t.ai.askAgain : t.ai.ask}
      </Button>
    )

  const notConnected = ask.connection === 'NONE' && (
    <Alert severity="info" icon={false} sx={{ mb: 2 }} action={<LinkButton href={routes.aiPrompts()} size="small" variant="contained">{t.ai.setup}</LinkButton>}>
      {t.ai.notConnected}
    </Alert>
  )

  if (!review) {
    return (
      <SectionCard id="ai" title={t.ai.title} subtitle={t.ai.subtitle}>
        {notConnected}
        <EmptyState compact icon="✨" title={t.ai.emptyTitle} description={t.ai.emptyBody} action={askControl} />
      </SectionCard>
    )
  }

  const after = review.after
  const overCap = after ? isOverCap(after.volPct, review.riskCapPct) : false
  const groups = [...new Set([...(currentMix ?? []), ...(review.proposedMix ?? [])].map((m) => m.group))]
  const weight = (mix: MixItem[] | null, g: string) => mix?.find((m) => m.group === g)?.weightPct ?? 0

  const row = (label: string, before: ReactNode, afterNode: ReactNode) => (
    <TableRow>
      <TableCell>{label}</TableCell>
      <TableCell align="right" className="tnum">
        {before}
      </TableCell>
      <TableCell align="right" className="tnum" sx={{ fontWeight: 700 }}>
        {afterNode}
      </TableCell>
    </TableRow>
  )

  return (
    <SectionCard id="ai" title={t.ai.title} subtitle={t.ai.from(formatDateTime(review.receivedAt, locale))} action={askControl}>
      {notConnected}
      <Typography sx={{ fontWeight: 600, mb: 1.5 }} data-testid="goal-ai-summary">
        {review.summary}
      </Typography>

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Box sx={{ overflowX: 'auto' }} data-testid="goal-ai-compare">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell />
                  <TableCell align="right">{t.ai.before}</TableCell>
                  <TableCell align="right">{t.ai.after}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {row(
                  t.ai.chance,
                  <Box component="span" sx={{ color: pastel[chanceTone(review.before.successPct, thresholds)].fg }}>
                    {pct(review.before.successPct)}
                  </Box>,
                  after ? (
                    <Box component="span" sx={{ color: pastel[chanceTone(after.successPct, thresholds)].fg }}>
                      {pct(after.successPct)}
                    </Box>
                  ) : (
                    '–'
                  ),
                )}
                {row(t.ai.bad, <Money value={review.before.p10Thb} dp={0} />, after ? <Money value={after.p10Thb} dp={0} /> : '–')}
                {row(t.ai.vol, pct(review.before.volPct, 1), after ? pct(after.volPct, 1) : '–')}
                {review.proposedMonthly != null && row(t.ai.monthly, <Money value={currentMonthly} dp={0} />, <Money value={review.proposedMonthly} dp={0} />)}
                {review.proposedTargetDate && row(t.ai.targetDate, formatDate(currentTargetDate, locale, 'monthYear'), formatDate(review.proposedTargetDate, locale, 'monthYear'))}
              </TableBody>
            </Table>
          </Box>
          {after && (
            <Typography
              variant="body2"
              sx={{ mt: 1.5, borderRadius: 2, px: 1.5, py: 1, color: pastel[overCap ? 'coral' : 'mint'].fg, bgcolor: pastel[overCap ? 'coral' : 'mint'].bg }}
              data-testid="goal-ai-cap"
            >
              {overCap ? t.ai.overCap(pct(review.riskCapPct)) : t.ai.withinCap}
            </Typography>
          )}
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          {review.proposedMix && (
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t.risk.group}</TableCell>
                    <TableCell align="right">{t.ai.currentMix}</TableCell>
                    <TableCell align="right">{t.ai.proposedMix}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {groups.map((g) => (
                    <TableRow key={g}>
                      <TableCell>{t.group[g]}</TableCell>
                      <TableCell align="right" className="tnum">
                        {pct(weight(currentMix, g))}
                      </TableCell>
                      <TableCell align="right" className="tnum" sx={{ fontWeight: 700 }}>
                        {pct(weight(review.proposedMix, g))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </Grid>
      </Grid>

      <Stack spacing={2} sx={{ mt: 2.5 }}>
        {review.steps && (
          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
              {t.ai.steps}
            </Typography>
            <ReadableText text={review.steps} />
          </Box>
        )}
        {review.recommendations.length > 0 && (
          <Stack spacing={1}>
            {review.recommendations.map((r) => (
              <Stack
                key={r.id}
                direction={{ xs: 'column', sm: 'row' }}
                sx={{ gap: 1, justifyContent: 'space-between', alignItems: { sm: 'center' }, p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-surface-2)' }}
              >
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {r.title}
                </Typography>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexShrink: 0 }}>
                  {r.status && <PastelChip tone={r.status === 'OPEN' ? 'butter' : 'grey'}>{t.ai.status[r.status] ?? r.status}</PastelChip>}
                  {r.actionItemId && (
                    <LinkButton href={routes.inbox(r.actionItemId)} size="small">
                      {t.ai.openItem}
                    </LinkButton>
                  )}
                </Stack>
              </Stack>
            ))}
          </Stack>
        )}
        {review.rationale && (
          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
              {t.ai.why}
            </Typography>
            <ReadableText text={review.rationale} />
          </Box>
        )}
        {review.risks && (
          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
              {t.ai.risks}
            </Typography>
            <ReadableText text={review.risks} />
          </Box>
        )}
        {review.sources.length > 0 && (
          <Typography variant="caption" color="text.secondary" component="div">
            {t.ai.sources}:{' '}
            {review.sources.slice(0, 6).map((s, i) => (
              <Box component="a" key={s} href={s} target="_blank" rel="noreferrer" sx={{ color: 'inherit', mr: 1 }}>
                [{i + 1}]
              </Box>
            ))}
          </Typography>
        )}
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <LinkButton href={routes.aiReport(review.reportId)} size="small">
            {t.ai.openReport}
          </LinkButton>
        </Stack>
        <AiDisclaimer locale={locale} dense />
      </Stack>
    </SectionCard>
  )
}
