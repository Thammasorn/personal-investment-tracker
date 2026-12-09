'use client'
/** NOTE-10: Ctrl/⌘+K quick switcher — recent pages when empty, title + content search while typing. */
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import Box from '@mui/material/Box'
import Dialog from '@mui/material/Dialog'
import InputBase from '@mui/material/InputBase'
import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { PastelChip } from '@/ui'
import { DEFAULT_PAGE_ICON } from '../lib/icons'
import { NOTE_TYPE_META } from '../lib/templates'
import type { LookupItem } from '../lib/types'
import { notesMessages } from '../messages'
import { Glyph } from '@/ui/Glyph'

export function QuickSwitcher({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(notesMessages)
  const router = useRouter()
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [cursor, setCursor] = useState(0)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 160)
    return () => clearTimeout(timer)
  }, [q])
  useEffect(() => {
    if (!open) setQ('')
  }, [open])
  const { data, isFetching } = useQuery({
    queryKey: ['notes-lookup', 'page', debounced],
    queryFn: async ({ signal }) => {
      const r = await fetch(`/api/notes/lookup?kinds=page&q=${encodeURIComponent(debounced)}`, { signal })
      if (!r.ok) throw new Error(String(r.status))
      return (await r.json()) as { items: LookupItem[] }
    },
    enabled: open,
    staleTime: 5_000,
    placeholderData: (prev) => prev,
  })
  const items = (data?.items ?? []).filter((i) => i.kind === 'page')
  useEffect(() => setCursor(0), [debounced])

  const go = (href: string) => {
    onClose()
    router.push(href)
  }
  const total = items.length + (debounced ? 1 : 0)
  const activate = (index: number) => {
    const item = items[index]
    if (item) go(routes.note(item.id))
    else if (debounced) go(routes.noteSearch(debounced))
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-label={t.switcher.title} slotProps={{ paper: { sx: { position: 'fixed', top: { xs: 12, sm: '12vh' }, m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, borderBottom: '1px solid var(--pt-border)' }}>
        <SearchOutlinedIcon sx={{ color: 'text.secondary' }} />
        <InputBase
          autoFocus
          fullWidth
          value={q}
          placeholder={t.switcher.placeholder}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown') (e.preventDefault(), setCursor((c) => Math.min(total - 1, c + 1)))
            else if (e.key === 'ArrowUp') (e.preventDefault(), setCursor((c) => Math.max(0, c - 1)))
            else if (e.key === 'Enter') (e.preventDefault(), activate(cursor))
          }}
          slotProps={{ input: { 'aria-label': t.switcher.title, 'data-testid': 'notes-switcher-input' } as object }}
          sx={{ fontSize: '1rem' }}
        />
      </Stack>
      <Box sx={{ maxHeight: { xs: '60dvh', sm: 420 }, overflowY: 'auto', opacity: isFetching && !data ? 0.5 : 1 }}>
        <Typography variant="overline" color="text.secondary" sx={{ px: 2, pt: 1.25, display: 'block' }}>
          {debounced ? t.switcher.results : t.switcher.recent}
        </Typography>
        <List disablePadding sx={{ px: 1, pb: 1 }}>
          {items.map((item, i) =>
            item.kind !== 'page' ? null : (
              <ListItemButton key={item.id} selected={i === cursor} onMouseEnter={() => setCursor(i)} onClick={() => activate(i)} sx={{ gap: 1.25, py: 0.75 }}>
                <Box aria-hidden sx={{ width: 24, textAlign: 'center', fontSize: 17 }}>
                  <Glyph icon={item.icon ?? (item.type === 'GENERAL' ? DEFAULT_PAGE_ICON : NOTE_TYPE_META[item.type].icon)} />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: '0.92rem', fontWeight: 500 }}>
                    {item.title || t.untitled}
                  </Typography>
                  {item.sublabel && (
                    <Typography noWrap variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {item.sublabel}
                    </Typography>
                  )}
                </Box>
                {item.type !== 'GENERAL' && <PastelChip tone={NOTE_TYPE_META[item.type].tone}>{t.typesShort[item.type]}</PastelChip>}
              </ListItemButton>
            ),
          )}
          {debounced && items.length === 0 && !isFetching && (
            <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 1.5 }}>
              {t.switcher.empty(debounced)}
            </Typography>
          )}
          {debounced && (
            <ListItemButton selected={cursor === items.length} onMouseEnter={() => setCursor(items.length)} onClick={() => activate(items.length)} sx={{ gap: 1.25, color: 'primary.main' }}>
              <SearchOutlinedIcon sx={{ fontSize: 20 }} />
              <Typography sx={{ fontSize: '0.88rem' }}>{t.switcher.seeAll(debounced)}</Typography>
            </ListItemButton>
          )}
        </List>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' }, px: 2, py: 1, borderTop: '1px solid var(--pt-border)' }}>
        {t.switcher.hint}
      </Typography>
    </Dialog>
  )
}
