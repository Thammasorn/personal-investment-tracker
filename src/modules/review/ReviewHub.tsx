import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { Locale } from '@/domain/enums'
import { getLocale, getT } from '@/i18n/server'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { JournalEntryView } from '@/server/review/journal'
import { periodFromKey } from '@/server/review/periods'
import type { ReviewHistoryItem, ReviewStatus, ReviewStatusItem } from '@/server/review/sessions'
import type { PastelName } from '@/theme/tokens'
import { EmptyState, LinkButton, PageHeader, PastelChip, PastelIcon, SectionCard } from '@/ui'
import { reviewMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

type T = (typeof reviewMessages)['th']

/** '2026-W49' → "สัปดาห์ 30 พ.ย.–6 ธ.ค." · '2026-11' → "พ.ย. 2026" (never the raw key). */
export function historyLabel(h: Pick<ReviewHistoryItem, 'kind' | 'periodKey'>, t: T, locale: Locale): string {
  const kind = h.kind === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY'
  const p = periodFromKey(kind, h.periodKey)
  if (!p) return h.periodKey
  if (kind === 'WEEKLY') return t.periodWeekShort(formatDate(p.start, locale, 'dayMonth'), formatDate(p.end, locale, 'dayMonth'))
  return formatDate(p.start, locale, 'monthYear')
}

const TIMING_TONE: Record<ReviewStatusItem['timing'], PastelName> = { DONE: 'mint', DUE: 'butter', OVERDUE: 'coral', UPCOMING: 'grey' }

function StatusCard({ item, t, locale }: { item: ReviewStatusItem; t: T; locale: Locale }) {
  const weekly = item.kind === 'WEEKLY'
  const period =
    weekly
      ? t.periodWeek(formatDate(item.start, locale, 'dayMonth'), formatDate(item.end, locale, 'dayMonth'))
      : t.periodMonth(formatDate(item.start, locale, 'monthYear'))
  const done = item.timing === 'DONE'
  return (
    <SectionCard sx={{ height: '100%' }} id={`review-status-${item.kind.toLowerCase()}`}>
      <Stack spacing={1.5} sx={{ height: '100%' }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <PastelIcon tone={weekly ? 'sky' : 'lilac'} size={44}>
            <span aria-hidden style={{ fontSize: 20 }}>
              <Glyph icon={weekly ? '🗓️' : '📅'} />
            </span>
          </PastelIcon>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {weekly ? t.weeklyTitle : t.monthlyTitle}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {period} · {t.minutes(weekly ? 5 : 15)}
            </Typography>
          </Box>
          <PastelChip tone={item.started && !done ? 'sky' : TIMING_TONE[item.timing]}>
            {item.started && !done ? t.inProgress : t.timing[item.timing]}
          </PastelChip>
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {weekly ? t.weeklyBlurb : t.monthlyBlurb}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {done
            ? t.doneOn(formatDate(item.completedAt, locale, 'medium'))
            : item.timing === 'UPCOMING'
              ? `${t.dueBy(formatDate(item.dueDate, locale, 'long'))} · ${t.startEarly}`
              : t.dueBy(formatDate(item.dueDate, locale, 'long'))}
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" spacing={1}>
          {done ? (
            item.notePageId && (
              <LinkButton href={routes.note(item.notePageId)} variant="outlined">
                {t.viewNote}
              </LinkButton>
            )
          ) : (
            <LinkButton href={item.href} variant={item.timing === 'UPCOMING' ? 'outlined' : 'contained'} data-testid={`start-${item.kind.toLowerCase()}`}>
              {item.started ? t.resume : t.start}
            </LinkButton>
          )}
        </Stack>
      </Stack>
    </SectionCard>
  )
}

export async function ReviewHub({
  status,
  history,
  journal,
}: {
  status: ReviewStatus
  history: ReviewHistoryItem[]
  journal: JournalEntryView[]
}) {
  const t = await getT(reviewMessages)
  const locale = await getLocale()
  return (
    <>
      <PageHeader title={t.hubTitle} subtitle={t.hubSubtitle} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <StatusCard item={status.weekly} t={t} locale={locale} />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <StatusCard item={status.monthly} t={t} locale={locale} />
        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>
          <SectionCard
            title={t.journalTitle}
            subtitle={t.journalBlurb}
            action={
              <LinkButton href={routes.journal()} size="small" endIcon={<ChevronRightOutlinedIcon />}>
                {t.openJournal}
              </LinkButton>
            }
            sx={{ height: '100%' }}
          >
            {journal.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t.jEmpty}
              </Typography>
            ) : (
              <Stack spacing={1.25}>
                {journal.map((j) => (
                  <Stack key={j.id} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                    <PastelChip tone="accent" size="small">
                      {t.kinds[j.kind] ?? j.kind}
                    </PastelChip>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {j.note}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {formatDate(j.createdAt, locale, 'medium')}
                        {j.instrument ? ` · ${j.instrument.symbol}` : ''}
                      </Typography>
                    </Box>
                  </Stack>
                ))}
              </Stack>
            )}
          </SectionCard>
        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>
          <SectionCard title={t.historyTitle} sx={{ height: '100%' }}>
            {history.length === 0 ? (
              <EmptyState compact icon="🌱" title={t.historyEmpty} />
            ) : (
              <Stack spacing={0.5}>
                {history.map((h) => {
                  const inner = (
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 1, px: 1, borderRadius: 2, '&:hover': h.notePageId ? { bgcolor: 'action.hover' } : undefined }}>
                      <PastelChip tone={h.kind === 'WEEKLY' ? 'sky' : 'lilac'} size="small">
                        {t.kindShort[h.kind]}
                      </PastelChip>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>
                          {historyLabel(h, t, locale)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {t.doneOn(formatDate(h.completedAt, locale, 'medium'))}
                          {h.decisions ? ` · ${t.decisions(h.decisions)}` : ''}
                        </Typography>
                      </Box>
                      {h.notePageId && <ChevronRightOutlinedIcon color="action" fontSize="small" />}
                    </Stack>
                  )
                  return h.notePageId ? (
                    <Link key={h.id} href={routes.note(h.notePageId)} style={{ color: 'inherit', textDecoration: 'none' }}>
                      {inner}
                    </Link>
                  ) : (
                    <Box key={h.id}>{inner}</Box>
                  )
                })}
              </Stack>
            )}
          </SectionCard>
        </Grid>
      </Grid>
    </>
  )
}
