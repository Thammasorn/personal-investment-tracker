'use client'
/** NOTE-10: full-notebook search (title + body, Thai works) with type and "linked to" filters. Results are
 *  rendered on the server from the URL (`q`, `type`, `entityType`, `entityId`); this component edits the URL. */
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import InputAdornment from '@mui/material/InputAdornment'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { NOTE_TYPES, type NoteType } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { EmptyState, PageHeader } from '@/ui'
import type { LinkChip, SearchHit } from '../lib/types'
import { notesMessages } from '../messages'
import { NotesMobileNav } from '../workspace/NotesWorkspace'
import { NoteRow } from '../workspace/NoteRow'

export type SearchFilters = { q: string; type: NoteType | null; link: LinkChip | null }

export function SearchScreen({ filters, hits }: { filters: SearchFilters; hits: SearchHit[] }) {
  const t = useT(notesMessages)
  const router = useRouter()
  const pathname = usePathname()
  const [q, setQ] = useState(filters.q)
  const [pending, startTransition] = useTransition()

  const go = (next: Partial<{ q: string; type: NoteType | null; link: LinkChip | null }>) => {
    const f = { ...filters, q, ...next }
    const p = new URLSearchParams()
    if (f.q.trim()) p.set('q', f.q.trim())
    if (f.type) p.set('type', f.type)
    if (f.link) (p.set('entityType', f.link.entityType), p.set('entityId', f.link.entityId))
    startTransition(() => router.replace(`${pathname}${p.size ? `?${p}` : ''}`))
  }

  return (
    <Box data-testid="notes-search">
      <NotesMobileNav />
      <PageHeader title={`🔎 ${t.search.title}`} subtitle={t.search.subtitle} />
      <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, mb: 2 }}>
        <Stack
          component="form"
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.25}
          onSubmit={(e) => {
            e.preventDefault()
            go({})
          }}
        >
          <TextField
            autoFocus
            fullWidth
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.search.placeholder}
            slotProps={{
              htmlInput: { 'aria-label': t.search.title, 'data-testid': 'notes-search-input', maxLength: 200 },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlinedIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <TextField select value={filters.type ?? ''} onChange={(e) => go({ type: (e.target.value || null) as NoteType | null })} sx={{ minWidth: { sm: 190 } }} slotProps={{ htmlInput: { 'aria-label': t.page.type }, select: { displayEmpty: true } }}>
            <MenuItem value="">{t.search.allTypes}</MenuItem>
            {NOTE_TYPES.map((k) => (
              <MenuItem key={k} value={k}>
                {t.types[k]}
              </MenuItem>
            ))}
          </TextField>
          <Button type="submit" variant="contained" loading={pending} sx={{ flexShrink: 0, px: 3 }}>
            {t.search.submit}
          </Button>
        </Stack>
        {filters.link && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 1.5 }}>
            <Typography variant="caption" color="text.secondary">
              {t.search.linkedTo}
            </Typography>
            <Chip size="small" label={`${t.entity[filters.link.entityType]}: ${filters.link.label || '—'}`} onDelete={() => go({ link: null })} deleteIcon={<CloseOutlinedIcon aria-label={t.search.clearLink} />} />
          </Stack>
        )}
      </Paper>
      <Typography variant="overline" color="text.secondary" sx={{ px: 0.5 }}>
        {filters.q.trim() || filters.type || filters.link ? t.search.count(hits.length) : t.search.latest}
      </Typography>
      <Paper variant="outlined" sx={{ p: 1, opacity: pending ? 0.6 : 1, transition: 'opacity .15s' }}>
        {hits.length === 0 ? (
          <EmptyState compact icon="🔍" title={t.search.empty} description={t.search.emptyHint} />
        ) : (
          hits.map((h) => (
            <NoteRow
              key={h.id}
              id={h.id}
              title={h.title}
              icon={h.icon}
              type={h.type}
              trail={h.trail}
              snippet={h.snippet}
              updatedAt={h.updatedAt}
              extra={
                h.matchedInTitle && filters.q.trim() ? (
                  <Typography variant="caption" sx={{ color: 'var(--pt-mint-fg)' }}>
                    {t.search.inTitle}
                  </Typography>
                ) : undefined
              }
            />
          ))
        )}
      </Paper>
    </Box>
  )
}
