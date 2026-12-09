'use client'
/** NOTE-05: the entities a page is linked to, as chips — add (type-ahead over instruments, portfolios, goals,
 *  buckets) and remove. */
import AddLinkOutlinedIcon from '@mui/icons-material/AddLinkOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { NoteLinkEntity } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { addNoteLinkAction, removeNoteLinkAction } from '@/server/notes/actions'
import { pastel, type PastelName } from '@/theme/tokens'
import { FormDialog } from '@/ui'
import type { LinkChip, LookupItem } from '../lib/types'
import { notesMessages } from '../messages'
import { Glyph } from '@/ui/Glyph'

export const ENTITY_TONE: Record<NoteLinkEntity, PastelName> = { INSTRUMENT: 'sky', PORTFOLIO: 'mint', GOAL: 'pink', BUCKET: 'peach', AI_REPORT: 'lilac' }
const ENTITY_ICON: Record<NoteLinkEntity, string> = { INSTRUMENT: '📈', PORTFOLIO: '💼', GOAL: '🎯', BUCKET: '🪙', AI_REPORT: '🤖' }
const KIND_ENTITY = { instrument: 'INSTRUMENT', portfolio: 'PORTFOLIO', goal: 'GOAL', bucket: 'BUCKET' } as const

export function EntityChip({ chip, onRemove, removeLabel }: { chip: LinkChip; onRemove?: () => void; removeLabel?: string }) {
  const tone = pastel[ENTITY_TONE[chip.entityType]]
  const body = (
    <>
      <Glyph icon={chip.entityType === 'GOAL' || chip.entityType === 'BUCKET' ? '' : ENTITY_ICON[chip.entityType]} />
      {chip.label}
    </>
  )
  return (
    <Box component="span" title={chip.sublabel} sx={{ display: 'inline-flex', alignItems: 'center', borderRadius: 999, bgcolor: tone.bg, color: tone.fg, fontSize: '0.78rem', fontWeight: 600, lineHeight: 1.5, whiteSpace: 'nowrap', maxWidth: '100%' }}>
      {chip.href ? (
        <Box component={Link} href={chip.href} sx={{ display: 'inline-flex', gap: 0.5, pl: 1.25, pr: onRemove ? 0.5 : 1.25, py: 0.4, color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
          {body}
        </Box>
      ) : (
        <Box component="span" sx={{ display: 'inline-flex', gap: 0.5, pl: 1.25, pr: onRemove ? 0.5 : 1.25, py: 0.4 }}>
          {body}
        </Box>
      )}
      {onRemove && (
        <ButtonBase aria-label={removeLabel} onClick={onRemove} sx={{ mr: 0.5, p: '2px', borderRadius: '50%', color: 'inherit', opacity: 0.6, '&:hover': { opacity: 1 } }}>
          <CloseOutlinedIcon sx={{ fontSize: 14 }} />
        </ButtonBase>
      )}
    </Box>
  )
}

function AddLinkDialog({ open, onClose, onPick, linked }: { open: boolean; onClose: () => void; onPick: (entityType: NoteLinkEntity, entityId: string) => void; linked: readonly LinkChip[] }) {
  const t = useT(notesMessages)
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 180)
    return () => clearTimeout(timer)
  }, [q])
  useEffect(() => {
    if (!open) setQ('')
  }, [open])
  const { data } = useQuery({
    queryKey: ['notes-lookup', 'entities', debounced],
    queryFn: async ({ signal }) => {
      const r = await fetch(`/api/notes/lookup?kinds=instrument,portfolio,goal,bucket&q=${encodeURIComponent(debounced)}`, { signal })
      if (!r.ok) throw new Error(String(r.status))
      return (await r.json()) as { items: LookupItem[] }
    },
    enabled: open,
    placeholderData: (prev) => prev,
  })
  const has = new Set(linked.map((l) => `${l.entityType}:${l.entityId}`))
  const items = (data?.items ?? []).filter((i): i is Exclude<LookupItem, { kind: 'page' }> => i.kind !== 'page' && !has.has(`${KIND_ENTITY[i.kind]}:${i.id}`))
  return (
    <FormDialog open={open} onClose={onClose} title={t.links.addTitle} hideActions maxWidth="xs">
      <Typography variant="body2" color="text.secondary">
        {t.links.hint}
      </Typography>
      <TextField autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.links.searchPlaceholder} slotProps={{ htmlInput: { 'aria-label': t.links.searchPlaceholder, 'data-testid': 'note-link-search' } }} />
      <List disablePadding sx={{ minHeight: 160, maxHeight: 320, overflowY: 'auto', mx: -1 }}>
        {items.map((item) => {
          const entityType = KIND_ENTITY[item.kind]
          return (
            <ListItemButton key={`${item.kind}:${item.id}`} onClick={() => onPick(entityType, item.id)} sx={{ gap: 1.25, py: 0.75 }}>
              <Box aria-hidden sx={{ width: 30, height: 30, display: 'grid', placeItems: 'center', borderRadius: '10px', bgcolor: pastel[ENTITY_TONE[entityType]].bg, color: pastel[ENTITY_TONE[entityType]].fg, fontSize: 15 }}>
                <Glyph icon={('icon' in item && item.icon) || ENTITY_ICON[entityType]} />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: '0.9rem', fontWeight: 600 }}>
                  {item.title}
                </Typography>
                <Typography noWrap variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {t.entity[entityType]}
                  {item.sublabel ? ` · ${item.sublabel}` : ''}
                </Typography>
              </Box>
            </ListItemButton>
          )
        })}
        {items.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 2 }}>
            {debounced ? t.links.none : t.links.typeToSearchInstrument}
          </Typography>
        )}
        {items.length > 0 && !debounced && (
          <Typography variant="caption" color="text.secondary" sx={{ px: 2, py: 1, display: 'block' }}>
            {t.links.typeToSearchInstrument}
          </Typography>
        )}
      </List>
    </FormDialog>
  )
}

export function LinkChips({ pageId, links, canEdit, onChange }: { pageId: string; links: LinkChip[]; canEdit: boolean; onChange: (links: LinkChip[]) => void }) {
  const t = useT(notesMessages)
  const [open, setOpen] = useState(false)
  const add = async (entityType: NoteLinkEntity, entityId: string) => {
    setOpen(false)
    const res = await addNoteLinkAction({ pageId, link: { entityType, entityId } })
    if (res.ok) onChange(res.data)
    else toast.error(res.error)
  }
  const remove = async (chip: LinkChip) => {
    onChange(links.filter((l) => l !== chip))
    const res = await removeNoteLinkAction({ pageId, link: { entityType: chip.entityType, entityId: chip.entityId } })
    if (res.ok) onChange(res.data)
    else (toast.error(res.error), onChange(links))
  }
  return (
    <>
      {links.map((chip) => (
        <EntityChip key={`${chip.entityType}:${chip.entityId}`} chip={chip} onRemove={canEdit ? () => void remove(chip) : undefined} removeLabel={t.links.remove(chip.label)} />
      ))}
      {canEdit && (
        <ButtonBase onClick={() => setOpen(true)} data-testid="note-add-link" sx={{ gap: 0.5, px: 1.25, py: 0.4, borderRadius: 999, border: '1px dashed var(--pt-border)', color: 'text.secondary', fontSize: '0.78rem', fontWeight: 500, '&:hover': { bgcolor: 'action.hover' } }}>
          <AddLinkOutlinedIcon sx={{ fontSize: 15 }} />
          {t.links.add}
        </ButtonBase>
      )}
      <AddLinkDialog open={open} onClose={() => setOpen(false)} onPick={(type, id) => void add(type, id)} linked={links} />
    </>
  )
}
