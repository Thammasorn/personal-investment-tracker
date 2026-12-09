'use client'
/** One page in a list (home "recent", search results, related notes): icon, title, type chip, snippet, when. */
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { ReactNode } from 'react'
import type { NoteType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { PastelChip } from '@/ui'
import { FOLDER_ICON } from '../lib/icons'
import { NOTE_TYPE_META } from '../lib/templates'
import { timeAgo } from '../lib/time'
import { notesMessages } from '../messages'
import { Glyph } from '@/ui/Glyph'

export function NoteRow({
  id,
  title,
  icon,
  type,
  snippet,
  updatedAt,
  trail,
  extra,
  folderCount,
}: {
  id: string
  title: string
  icon: string | null
  type: NoteType
  snippet?: string
  updatedAt: string
  trail?: string[]
  extra?: ReactNode
  /** NOTE-18: set for a folder — how many pages / folders are directly inside it */
  folderCount?: number
}) {
  const t = useT(notesMessages)
  const locale = useLocale()
  const folder = folderCount !== undefined
  const meta = folder ? ({ icon: FOLDER_ICON, tone: 'butter' } as const) : NOTE_TYPE_META[type]
  return (
    <Box
      component={Link}
      href={routes.note(id)}
      data-testid="note-row"
      sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', px: 1.5, py: 1.25, borderRadius: '14px', color: 'inherit', textDecoration: 'none', '&:hover': { bgcolor: 'action.hover' } }}
    >
      <Box aria-hidden sx={{ width: 36, height: 36, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: '11px', bgcolor: `var(--pt-${meta.tone}-bg)`, color: `var(--pt-${meta.tone}-fg)`, fontSize: 18 }}>
        <Glyph icon={icon ?? meta.icon} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: '0.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{title || t.untitled}</Typography>
          <PastelChip tone={meta.tone} sx={{ flexShrink: 0, display: { xs: 'none', sm: 'inline-flex' } }}>
            {folder ? `${t.folder.label} · ${t.folder.count(folderCount)}` : t.typesShort[type]}
          </PastelChip>
        </Stack>
        {trail && trail.length > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {trail.map((x) => x || t.untitled).join(' / ')}
          </Typography>
        )}
        {snippet && (
          <Typography variant="body2" color="text.secondary" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', fontSize: '0.82rem', mt: 0.25 }}>
            {snippet}
          </Typography>
        )}
        {extra}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0, whiteSpace: 'nowrap', pt: 0.25 }}>
        <span suppressHydrationWarning>{timeAgo(updatedAt, locale)}</span>
      </Typography>
    </Box>
  )
}
