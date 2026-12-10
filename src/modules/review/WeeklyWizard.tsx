'use client'
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Drawer from '@mui/material/Drawer'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import { ActionDetail } from '@/modules/dashboard/inbox/ActionDetail'
import { kindMeta } from '@/modules/dashboard/kinds'
import type { ActionView } from '@/server/dashboard/inbox'
import type { WeeklyReviewData } from '@/server/review/data'
import { AiDisclaimer, DataAsOf, DeltaChip, EmptyState, LinkButton, Money, PastelChip, PastelIcon, SectionCard, SeverityChip } from '@/ui'
import { reviewMessages } from './messages'
import { ResultCard } from './ResultCard'
import { useReviewSession } from './useReviewSession'
import { ReviewDone, WizardShell } from './WizardShell'
import { Glyph } from '@/ui/Glyph'

type InboxDecision = 'ACCEPT' | 'REJECT' | 'SNOOZE' | 'DONE'

/** Counted like the inbox badge: open and not just an FYI. */
const needsDecision = (i: ActionView) => i.status === 'OPEN' && i.severity !== 'INFO'

/** How many items step 2 shows before "ดูทั้งหมด". */
export const REVIEW_INBOX_TOP = 5

type Urgency = 'urgent' | 'normal' | 'later'
const urgencyOf = (i: ActionView): Urgency => (!needsDecision(i) ? 'later' : i.severity === 'CRITICAL' ? 'urgent' : 'normal')

/** Step 2 — pending items grouped by urgency; the top 5 first, the rest folded behind "ดูทั้งหมด". */
function InboxGroups({ items, onOpen }: { items: ActionView[]; onOpen: (id: string) => void }) {
  const t = useT(reviewMessages)
  const locale = useLocale()
  const [all, setAll] = useState(false)
  const order: Urgency[] = ['urgent', 'normal', 'later']
  const sorted = order.flatMap((u) => items.filter((i) => urgencyOf(i) === u))
  // the top 5 come from what needs a decision; FYIs and snoozed items only when unfolded
  const top = sorted.filter((i) => urgencyOf(i) !== 'later').slice(0, REVIEW_INBOX_TOP)
  const shown = all ? sorted : top.length > 0 ? top : sorted.slice(0, REVIEW_INBOX_TOP)
  const hidden = sorted.length - shown.length
  return (
    <Stack spacing={2}>
      {order.map((u) => {
        const group = shown.filter((i) => urgencyOf(i) === u)
        if (group.length === 0) return null
        const total = sorted.filter((i) => urgencyOf(i) === u).length
        return (
          <Box key={u} data-testid={`review-inbox-group-${u}`}>
            <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
              {t.urgency[u]} · {total}
            </Typography>
            <Stack spacing={1}>
              {group.map((i) => {
                const meta = kindMeta(i.kind)
                return (
                  <ButtonBase
                    key={i.id}
                    onClick={() => onOpen(i.id)}
                    sx={{ display: 'flex', justifyContent: 'flex-start', textAlign: 'left', p: 1.25, borderRadius: 3, bgcolor: 'action.hover', gap: 1.5 }}
                    data-testid="review-inbox-item"
                  >
                    <PastelIcon tone={meta.tone} size={36}>
                      <Glyph icon={meta.icon} />
                    </PastelIcon>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {i.title}
                      </Typography>
                      <Stack direction="row" spacing={1} sx={{ mt: 0.25, alignItems: 'center', flexWrap: 'wrap' }}>
                        <SeverityChip severity={i.severity} locale={locale} />
                        {i.status === 'SNOOZED' && i.snoozedUntil && (
                          <Typography variant="caption" color="text.secondary">
                            {t.snoozedUntil(formatDate(i.snoozedUntil, locale, 'medium'))}
                          </Typography>
                        )}
                      </Stack>
                    </Box>
                    <ChevronRightOutlinedIcon color="action" />
                  </ButtonBase>
                )
              })}
            </Stack>
          </Box>
        )
      })}
      {(hidden > 0 || all) && sorted.length > top.length && (
        <Box>
          <Button size="small" onClick={() => setAll((v) => !v)} aria-expanded={all} data-testid="review-inbox-all">
            {all ? t.inboxShowLess : t.inboxShowAll(hidden)}
          </Button>
        </Box>
      )}
    </Stack>
  )
}

/** REV-01 — 5-minute weekly review: result → clear the inbox → AI summary → note → finish. */
export function WeeklyWizard({ data }: { data: WeeklyReviewData }) {
  const t = useT(reviewMessages)
  const locale = useLocale()
  const steps = t.wSteps
  const { period } = data
  const s = useReviewSession('WEEKLY', period.periodKey, data.session?.state, steps.length)
  const [items, setItems] = useState<ActionView[]>(data.inbox)
  const [openId, setOpenId] = useState<string | null>(null)
  const opened = items.find((i) => i.id === openId) ?? null

  const subtitle = t.periodWeek(formatDate(period.start, locale, 'dayMonth'), formatDate(period.end, locale, 'medium'))

  if (data.session?.completedAt) {
    return (
      <>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700, mb: 0.5 }}>
          {t.weeklyTitle}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {subtitle}
        </Typography>
        <ReviewDone
          completedAt={formatDateTime(data.session.completedAt, locale)}
          notePageId={data.session.notePageId}
          noteHref={data.session.notePageId ? routes.note(data.session.notePageId) : null}
          hubHref={routes.review()}
        />
      </>
    )
  }

  const decided = s.state.decided ?? []
  const pending = items.filter((i) => i.status === 'OPEN' || i.status === 'SNOOZED')
  // Same number as the inbox badge (countOpenActions: OPEN, not INFO), minus what was decided here.
  const clearedHere = data.inbox.filter((i) => needsDecision(i) && !items.some((x) => x.id === i.id && needsDecision(x))).length
  const openNow = Math.max(0, data.openCount - clearedHere)

  function recordDecision(item: ActionView, decision: string) {
    if (!['ACCEPT', 'REJECT', 'SNOOZE', 'DONE'].includes(decision)) return
    const rest = decided.filter((d) => d.id !== item.id)
    s.update({ decided: [...rest, { id: item.id, title: item.title.slice(0, 300), decision: decision as InboxDecision }] }, true)
  }

  const body = (() => {
    switch (s.state.step) {
      case 0:
        return (
          <Grid container spacing={2}>
            <Grid size={12}>
              <ResultCard title={t.weekResult} result={data.result} />
            </Grid>
          </Grid>
        )
      case 1:
        return (
          <SectionCard title={t.inboxTitle(openNow)} subtitle={t.inboxHelp}>
            {decided.length > 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                {t.decidedHere(decided.length)}
              </Typography>
            )}
            {pending.length === 0 ? (
              <EmptyState compact icon="✨" title={t.inboxTitle(0)} />
            ) : (
              <InboxGroups items={pending} onOpen={setOpenId} />
            )}
            {decided.length > 0 && (
              <Stack direction="row" useFlexGap spacing={0.75} sx={{ mt: 2, flexWrap: 'wrap', rowGap: 0.75 }}>
                {decided.map((d) => (
                  <PastelChip key={d.id} tone={d.decision === 'REJECT' ? 'grey' : d.decision === 'SNOOZE' ? 'lilac' : 'mint'} size="small">
                    {t.decision[d.decision]} · {d.title.length > 28 ? `${d.title.slice(0, 28)}…` : d.title}
                  </PastelChip>
                ))}
              </Stack>
            )}
          </SectionCard>
        )
      case 2:
        return (
          <SectionCard
            title={t.aiTitle}
            subtitle={data.ai ? t.aiReceived(formatDateTime(data.ai.receivedAt, locale)) : undefined}
            action={
              data.ai ? (
                <LinkButton href={routes.aiReport(data.ai.id)} size="small" endIcon={<ChevronRightOutlinedIcon />}>
                  {t.aiOpen}
                </LinkButton>
              ) : undefined
            }
          >
            {data.ai && data.ai.summary.length > 0 ? (
              <Stack spacing={1.5}>
                <Box component="ul" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.75 } }}>
                  {data.ai.summary.map((line, i) => (
                    <li key={i}>
                      <Typography variant="body2">{line}</Typography>
                    </li>
                  ))}
                </Box>
                <AiDisclaimer locale={locale} dense />
              </Stack>
            ) : (
              <EmptyState compact icon="🤖" title={t.aiEmpty} />
            )}
          </SectionCard>
        )
      case 3:
        return (
          <SectionCard title={t.noteLabel}>
            <TextField
              multiline
              minRows={4}
              fullWidth
              placeholder={t.notePlaceholder}
              value={s.state.note ?? ''}
              onChange={(e) => s.update({ note: e.target.value.slice(0, 5000) })}
              onBlur={() => s.update({}, true)}
              slotProps={{ htmlInput: { 'data-testid': 'review-note' } }}
            />
          </SectionCard>
        )
      default:
        return (
          <SectionCard title={t.finishTitle} subtitle={t.finishBody}>
            <Stack spacing={1}>
              {data.result && data.result.to && (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography variant="body2">{t.weekResult}</Typography>
                  <Money value={data.result.pnlThb} sign colored sx={{ fontWeight: 600 }} />
                  <DeltaChip value={data.result.pct} />
                </Stack>
              )}
              <Typography variant="body2">{t.decidedHere(decided.length)}</Typography>
              {s.state.note?.trim() && (
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>
                  “{s.state.note.trim()}”
                </Typography>
              )}
            </Stack>
          </SectionCard>
        )
    }
  })()

  return (
    <>
      <WizardShell
        title={t.weeklyTitle}
        subtitle={subtitle}
        minutes={5}
        steps={steps}
        step={s.state.step}
        onStep={s.goTo}
        onFinish={() => void s.finish(t.finishedToast)}
        finishing={s.finishing}
      >
        {body}
      </WizardShell>
      <Box sx={{ mt: 1.5 }}>
        <DataAsOf date={data.priceAsOf} locale={locale} />
      </Box>

      <Drawer
        anchor="right"
        open={!!opened}
        onClose={() => setOpenId(null)}
        slotProps={{ paper: { sx: { width: { xs: '100vw', sm: 460 }, maxWidth: '100vw', height: '100dvh' } } }}
      >
        {opened && (
          <ActionDetail
            key={opened.id}
            item={opened}
            onClose={() => setOpenId(null)}
            onDecided={(res, decision, keepOpen) => {
              setItems((list) => list.map((x) => (x.id === res.item.id ? res.item : x)))
              recordDecision(opened, decision)
              if (!keepOpen) setOpenId(null)
            }}
            onItemChanged={(item) => setItems((list) => list.map((x) => (x.id === item.id ? item : x)))}
          />
        )}
      </Drawer>
    </>
  )
}
