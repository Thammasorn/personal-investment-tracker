'use client'
/** /notes — the notebook home (NOTE-04 / 06 / 11 / 16): recent + pinned pages and the idea pipeline first, then
 *  (desktop) the templates to start a page from. On phones the page tree opens as a drawer from here and the
 *  templates are in the "หน้าใหม่" dialog. */
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useState } from 'react'
import { IDEA_STATUSES, type IdeaStatus, type NoteType } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { EmptyState, LinkButton, PageHeader, SectionCard } from '@/ui'
import { pastel } from '@/theme/tokens'
import { DEFAULT_PAGE_ICON } from '../lib/icons'
import { IDEA_STATUS_TONE, USER_NOTE_TYPES } from '../lib/templates'
import { notesMessages } from '../messages'
import { useNotesWorkspace } from './context'
import { NotesMobileNav } from './NotesWorkspace'
import { NoteRow } from './NoteRow'
import { TypeCards } from './TypeCards'
import { usePageActions } from './usePageActions'
import { Glyph } from '@/ui/Glyph'

export type HomeRecent = { id: string; title: string; icon: string | null; type: NoteType; excerpt: string; updatedAt: string }

export function NotesHome({ recent, ideaCounts }: { recent: HomeRecent[]; ideaCounts: Record<IdeaStatus, number> }) {
  const t = useT(notesMessages)
  const { nodes, openDrawer, newPage } = useNotesWorkspace()
  const { create } = usePageActions()
  const [busy, setBusy] = useState(false)
  const favorites = nodes.filter((n) => n.isFavorite)
  const pageCount = nodes.filter((n) => !n.system && !n.folder).length
  const activeIdeas = ideaCounts.NEW + ideaCounts.RESEARCHING + ideaCounts.READY

  return (
    <Box data-testid="notes-home">
      <NotesMobileNav />
      <PageHeader
        title={`📒 ${t.title}`}
        subtitle={t.subtitle}
        actions={
          <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => newPage()} data-testid="notes-home-new">
            {t.newPage}
          </Button>
        }
      />
      <Grid container spacing={2}>
        <Grid size={12} sx={{ display: { md: 'none' } }}>
          <Button fullWidth variant="outlined" color="inherit" startIcon={<AccountTreeOutlinedIcon />} onClick={openDrawer} sx={{ justifyContent: 'flex-start', borderColor: 'var(--pt-border)', py: 1.25 }}>
            {t.home.allPages} · {t.home.pagesCount(pageCount)}
          </Button>
        </Grid>
        <Grid size={{ xs: 12, md: 7 }}>
          <SectionCard title={t.home.recent} dense>
            {recent.length === 0 ? (
              <EmptyState compact icon="📝" title={t.home.emptyTitle} description={t.home.emptyBody} action={<Button variant="contained" onClick={() => newPage()}>{t.newPage}</Button>} />
            ) : (
              <Box sx={{ px: 1, pb: 1 }}>
                {recent.map((r) => (
                  <NoteRow key={r.id} id={r.id} title={r.title} icon={r.icon} type={r.type} snippet={r.excerpt} updatedAt={r.updatedAt} />
                ))}
              </Box>
            )}
          </SectionCard>
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Stack spacing={2}>
            <SectionCard title={t.home.pipeline} subtitle={activeIdeas > 0 ? t.home.ideasActive(activeIdeas) : undefined} action={<LinkButton href={routes.noteIdeas()} size="small">{t.home.openBoard}</LinkButton>}>
              {IDEA_STATUSES.every((s) => ideaCounts[s] === 0) ? (
                <Typography variant="body2" color="text.secondary">
                  {t.home.noIdeas}
                </Typography>
              ) : (
                <Stack spacing={0.75} data-testid="notes-home-pipeline">
                  {IDEA_STATUSES.map((s) => (
                    <Box key={s} component={Link} href={routes.noteIdeas()} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.25, py: 0.75, borderRadius: '12px', bgcolor: pastel[IDEA_STATUS_TONE[s]].bg, color: 'inherit', textDecoration: 'none' }}>
                      <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: pastel[IDEA_STATUS_TONE[s]].main, flexShrink: 0 }} />
                      <Typography sx={{ flex: 1, fontSize: '0.88rem', color: pastel[IDEA_STATUS_TONE[s]].fg, fontWeight: 500 }}>{t.ideaStatus[s]}</Typography>
                      <Typography className="tnum" sx={{ fontWeight: 700 }}>
                        {ideaCounts[s]}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              )}
            </SectionCard>
            {favorites.length > 0 && (
              <SectionCard title={`⭐ ${t.home.favorites}`} dense>
                <Box sx={{ px: 1, pb: 1 }}>
                  {favorites.map((f) => (
                    <Box key={f.id} component={Link} href={routes.note(f.id)} sx={{ display: 'flex', gap: 1, alignItems: 'center', px: 1.5, py: 1, borderRadius: '12px', color: 'inherit', textDecoration: 'none', '&:hover': { bgcolor: 'action.hover' } }}>
                      <Glyph icon={f.icon ?? DEFAULT_PAGE_ICON} />
                      <Typography sx={{ fontSize: '0.9rem', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.title || t.untitled}</Typography>
                    </Box>
                  ))}
                </Box>
              </SectionCard>
            )}
          </Stack>
        </Grid>
        {/* desktop: templates one click away; phones: recent first, templates live in the "หน้าใหม่" dialog */}
        <Grid size={12} sx={{ display: { xs: 'none', md: 'block' } }}>
          <SectionCard title={t.home.startWith} subtitle={t.templates.newHint}>
            <TypeCards
              compact
              busy={busy}
              types={USER_NOTE_TYPES}
              onPick={async (type) => {
                setBusy(true)
                await create({ type })
                setBusy(false)
              }}
            />
          </SectionCard>
        </Grid>
      </Grid>
    </Box>
  )
}
