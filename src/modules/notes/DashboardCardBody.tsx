'use client'
/** Client body of the notes dashboard card (links need a client boundary when rendered as MUI `component`). */
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { NoteType } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { LinkButton, SectionCard } from '@/ui'
import { DEFAULT_PAGE_ICON } from './lib/icons'
import { NOTE_TYPE_META } from './lib/templates'
import { notesMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

export type DashboardNote = { id: string; title: string; icon: string | null; type: NoteType }

export function DashboardCardBody({ open, ready, latestAi, recent }: { open: number; ready: number; latestAi: DashboardNote | null; recent: DashboardNote[] }) {
  const t = useT(notesMessages)
  const row = (r: DashboardNote) => (
    <Box key={r.id} component={Link} href={routes.note(r.id)} sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 0.5, color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
      <Glyph icon={r.icon ?? (r.type === 'GENERAL' ? DEFAULT_PAGE_ICON : NOTE_TYPE_META[r.type].icon)} />
      <Typography variant="body2" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {r.title || t.untitled}
      </Typography>
    </Box>
  )
  return (
    <SectionCard title={`📒 ${t.dashboard.title}`} action={<LinkButton href={routes.notes()} size="small">{t.dashboard.open}</LinkButton>}>
      <Stack spacing={1.5} data-testid="notes-dashboard-card">
        <Box component={Link} href={routes.noteIdeas()} sx={{ color: 'inherit', textDecoration: 'none' }}>
          <Typography className="tnum" sx={{ fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.2 }}>
            {open}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {t.home.ideasActive(open)}
            {ready > 0 ? ` · ${t.ideaStatus.READY} ${ready}` : ''}
          </Typography>
        </Box>
        {latestAi && (
          <Box>
            <Typography variant="overline" color="text.secondary">
              {t.dashboard.latestAi}
            </Typography>
            {row(latestAi)}
          </Box>
        )}
        <Box>
          <Typography variant="overline" color="text.secondary">
            {t.dashboard.recent}
          </Typography>
          {recent.map(row)}
        </Box>
      </Stack>
    </SectionCard>
  )
}
