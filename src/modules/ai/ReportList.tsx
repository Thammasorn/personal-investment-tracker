'use client'
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined'
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined'
import MarkEmailUnreadOutlinedIcon from '@mui/icons-material/MarkEmailUnreadOutlined'
import Box from '@mui/material/Box'
import CardActionArea from '@mui/material/CardActionArea'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { Locale } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { ReportListItem } from '@/server/ai/reports'
import { AiDisclaimer, EmptyState, LinkButton, PageHeader, PastelChip, PastelIcon, SectionCard, StatCard } from '@/ui'
import { aiHubMessages } from './hub-messages'
import { TYPE_ICON, TYPE_TONE, typeLabel } from './labels'
import { aiMessages, type AiMessages } from './messages'

export function periodText(r: Pick<ReportListItem, 'periodStart' | 'periodEnd' | 'received'>, locale: Locale): string {
  if (r.periodStart && r.periodEnd && r.periodStart !== r.periodEnd) {
    return `${formatDate(r.periodStart, locale, 'dayMonth')} – ${formatDate(r.periodEnd, locale)}`
  }
  return formatDate(r.periodEnd ?? r.periodStart ?? r.received, locale)
}

function ReportCard({ r, t, locale }: { r: ReportListItem; t: AiMessages; locale: Locale }) {
  return (
    // unread is the dot chip only — no outline (cards stay borderless); a repeat of a newer report is dimmed
    <Paper variant="outlined" sx={{ overflow: 'hidden', opacity: r.supersededBy ? 0.72 : 1 }} data-superseded={r.supersededBy ? 'true' : undefined}>
      <CardActionArea component={Link} href={routes.aiReport(r.id)} sx={{ p: 2.25, display: 'block' }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <PastelIcon tone={TYPE_TONE[r.type]} size={40}>
            {TYPE_ICON[r.type]}
          </PastelIcon>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1, rowGap: 0.5 }}>
              <PastelChip tone={TYPE_TONE[r.type]}>{typeLabel(r.type, locale)}</PastelChip>
              {r.unread && !r.supersededBy && <PastelChip tone="coral">● {t.unread}</PastelChip>}
              {r.supersededBy && <PastelChip tone="grey">{t.superseded}</PastelChip>}
              <Typography variant="caption" color="text.secondary" className="tnum">
                {periodText(r, locale)}
              </Typography>
            </Stack>
            <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.25, '& li': { mb: 0.25 } }}>
              {r.summary.slice(0, r.supersededBy ? 1 : 3).map((s, i) => (
                <li key={i}>
                  <Typography variant="body2" sx={{ fontWeight: i === 0 && r.unread && !r.supersededBy ? 600 : 400, ...(r.supersededBy ? { display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {}) }}>
                    {s}
                  </Typography>
                </li>
              ))}
            </Box>
            <Stack direction="row" sx={{ mt: 1.25, flexWrap: 'wrap', columnGap: 1, rowGap: 0.5, alignItems: 'center' }}>
              <PastelChip tone="grey">{t.recs(r.recCount)}</PastelChip>
              {r.openActions > 0 && <PastelChip tone="butter">{t.openActions(r.openActions)}</PastelChip>}
              <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
                {t.received} {formatDate(r.received, locale)}
              </Typography>
            </Stack>
          </Box>
        </Stack>
      </CardActionArea>
    </Paper>
  )
}

export function ReportList({ reports, openAiActions }: { reports: ReportListItem[]; openAiActions: number }) {
  const t = useT(aiMessages)
  const th = useT(aiHubMessages)
  const locale = useLocale()
  const unread = reports.filter((r) => r.unread).length
  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <Stack spacing={2}>
        <AiDisclaimer locale={locale} />
        <Typography variant="caption" color="text.secondary" sx={{ px: 0.5 }}>
          {th.status.neverOrders}
        </Typography>
        {reports.length === 0 ? (
          <SectionCard>
            <EmptyState
              icon="🤖"
              title={t.emptyTitle}
              description={t.emptyBody}
              action={
                <LinkButton href={routes.aiPrompts()} variant="contained">
                  {t.emptyCta}
                </LinkButton>
              }
            />
          </SectionCard>
        ) : (
          <>
            <Grid container spacing={2}>
              <Grid size={{ xs: 6, md: 4 }}>
                <StatCard tone="accent" icon={<ArticleOutlinedIcon />} label={t.statReports} value={reports.length} />
              </Grid>
              <Grid size={{ xs: 6, md: 4 }}>
                <StatCard tone="coral" icon={<MarkEmailUnreadOutlinedIcon />} label={t.statUnread} value={unread} />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <StatCard
                  tone="butter"
                  icon={<InboxOutlinedIcon />}
                  label={t.statOpen}
                  value={openAiActions}
                  footer={
                    <Link href={routes.inbox()} style={{ color: 'inherit' }}>
                      {t.statOpenHint} →
                    </Link>
                  }
                />
              </Grid>
            </Grid>
            <Grid container spacing={2}>
              {reports.map((r) => (
                <Grid key={r.id} size={{ xs: 12, lg: 6 }}>
                  <ReportCard r={r} t={t} locale={locale} />
                </Grid>
              ))}
            </Grid>
          </>
        )}
      </Stack>
    </>
  )
}
