'use client'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { AiOverview } from '@/server/ai/reports'
import { AiDisclaimer, LinkButton, PastelChip, PastelIcon, SectionCard } from '@/ui'
import { TYPE_TONE, typeLabel } from './labels'
import { aiMessages } from './messages'
import { periodText } from './ReportList'

export function DashboardCardBody({ overview }: { overview: AiOverview }) {
  const t = useT(aiMessages)
  const locale = useLocale()
  const r = overview.latest!
  return (
    <SectionCard
      title={t.cardTitle}
      action={
        <LinkButton href={routes.aiReport(r.id)} size="small">
          {t.cardRead}
        </LinkButton>
      }
      sx={{ height: '100%' }}
    >
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <PastelIcon tone="lilac">
          <AutoAwesomeOutlinedIcon />
        </PastelIcon>
        <Box sx={{ minWidth: 0 }}>
          <Typography component="div" sx={{ fontSize: '1.35rem', fontWeight: 700, lineHeight: 1.3 }} className="tnum">
            {t.cardOpen(overview.openAiActions)}
          </Typography>
          <Stack direction="row" sx={{ mt: 0.75, flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
            <PastelChip tone={TYPE_TONE[r.type]}>{typeLabel(r.type, locale)}</PastelChip>
            {r.unread && <PastelChip tone="coral">● {t.unread}</PastelChip>}
            <Typography variant="caption" color="text.secondary">
              {periodText(r, locale)}
            </Typography>
          </Stack>
          {r.summary[0] && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {r.summary[0]}
            </Typography>
          )}
        </Box>
      </Stack>
      <Box sx={{ mt: 1.5 }}>
        <AiDisclaimer dense locale={locale} />
      </Box>
    </SectionCard>
  )
}
