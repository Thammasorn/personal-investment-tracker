'use client'
import AccountTreeRoundedIcon from '@mui/icons-material/AccountTreeRounded'
import ArticleRoundedIcon from '@mui/icons-material/ArticleRounded'
import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded'
import InboxRoundedIcon from '@mui/icons-material/InboxRounded'
import KeyRoundedIcon from '@mui/icons-material/KeyRounded'
import MarkEmailUnreadRoundedIcon from '@mui/icons-material/MarkEmailUnreadRounded'
import WbSunnyRoundedIcon from '@mui/icons-material/WbSunnyRounded'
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
import { TYPE_ICON, TYPE_TONE, typeLabel } from './labels'
import { aiMessages, type AiMessages } from './messages'
import { researchMessages } from './research-messages'

export function periodText(r: Pick<ReportListItem, 'periodStart' | 'periodEnd' | 'received'>, locale: Locale): string {
  if (r.periodStart && r.periodEnd && r.periodStart !== r.periodEnd) {
    return `${formatDate(r.periodStart, locale, 'dayMonth')} – ${formatDate(r.periodEnd, locale)}`
  }
  return formatDate(r.periodEnd ?? r.periodStart ?? r.received, locale)
}

function ReportCard({ r, t, locale }: { r: ReportListItem; t: AiMessages; locale: Locale }) {
  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden', borderColor: r.unread ? 'primary.light' : undefined }}>
      <CardActionArea component={Link} href={routes.aiReport(r.id)} sx={{ p: 2.25, display: 'block' }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <PastelIcon tone={TYPE_TONE[r.type]} size={40}>
            {TYPE_ICON[r.type]}
          </PastelIcon>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1, rowGap: 0.5 }}>
              <PastelChip tone={TYPE_TONE[r.type]}>{typeLabel(r.type, locale)}</PastelChip>
              {r.unread && <PastelChip tone="coral">● {t.unread}</PastelChip>}
              <Typography variant="caption" color="text.secondary" className="tnum">
                {periodText(r, locale)}
              </Typography>
            </Stack>
            <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.25, '& li': { mb: 0.25 } }}>
              {r.summary.slice(0, 3).map((s, i) => (
                <li key={i}>
                  <Typography variant="body2" sx={{ fontWeight: i === 0 && r.unread ? 600 : 400 }}>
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
  const tr = useT(researchMessages)
  const locale = useLocale()
  const actions = (
    <>
      <LinkButton href={routes.aiAssets()} variant="contained" startIcon={<WbSunnyRoundedIcon />}>
        {tr.assetsNav}
      </LinkButton>
      <LinkButton href={routes.aiPortfolio()} variant="outlined" startIcon={<AccountTreeRoundedIcon />}>
        {tr.portfolioNav}
      </LinkButton>
      <LinkButton href={routes.aiPrompts()} variant="outlined" startIcon={<AutoAwesomeRoundedIcon />}>
        {t.promptsButton}
      </LinkButton>
      <LinkButton href={routes.settingsTokens()} variant="text" startIcon={<KeyRoundedIcon />}>
        {t.tokensButton}
      </LinkButton>
    </>
  )
  const unread = reports.filter((r) => r.unread).length
  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} actions={actions} />
      <Stack spacing={2}>
        <AiDisclaimer locale={locale} />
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
                <StatCard tone="lavender" icon={<ArticleRoundedIcon />} label={t.statReports} value={reports.length} />
              </Grid>
              <Grid size={{ xs: 6, md: 4 }}>
                <StatCard tone="coral" icon={<MarkEmailUnreadRoundedIcon />} label={t.statUnread} value={unread} />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <StatCard
                  tone="butter"
                  icon={<InboxRoundedIcon />}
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
