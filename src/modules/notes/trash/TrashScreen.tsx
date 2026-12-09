'use client'
/** NOTE-12: the trash — one row per delete (a page and its sub-pages go and come back together). Select several to
 *  restore or purge them at once; "empty trash" purges everything. */
import DeleteForeverOutlinedIcon from '@mui/icons-material/DeleteForeverOutlined'
import RestoreOutlinedIcon from '@mui/icons-material/RestoreOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { emptyNoteTrashAction, purgeNoteAction, restoreNoteAction } from '@/server/notes/actions'
import { EmptyState, PageHeader, PastelChip, useConfirm } from '@/ui'
import { NOTE_TYPE_META } from '../lib/templates'
import { timeAgo } from '../lib/time'
import type { TrashItem } from '../lib/types'
import { notesMessages } from '../messages'
import { useNotesWorkspace } from '../workspace/context'
import { NotesMobileNav } from '../workspace/NotesWorkspace'
import { Glyph } from '@/ui/Glyph'

export function TrashScreen({ items }: { items: TrashItem[] }) {
  const t = useT(notesMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const { refreshTree } = useNotesWorkspace()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const chosen = items.filter((i) => selected.has(i.batch))

  const done = (msg: string) => {
    setSelected(new Set())
    refreshTree()
    router.refresh()
    toast.success(msg)
  }
  const restore = async (list: TrashItem[]) => {
    setBusy(true)
    let failed = 0
    for (const i of list) if (!(await restoreNoteAction({ batch: i.batch })).ok) failed++
    setBusy(false)
    if (failed) toast.error(t.failed)
    done(t.toasts.restored)
  }
  const purge = async (list: TrashItem[]) => {
    const title = list.length === 1 ? t.trash.purgeConfirmTitle(list[0]!.title || t.untitled) : t.trash.emptyConfirmTitle
    const ok = await confirm({ title, message: list.length === 1 ? t.trash.purgeConfirmBody : t.trash.emptyConfirmBody(list.length), confirmLabel: t.trash.purge, destructive: true })
    if (!ok) return
    setBusy(true)
    for (const i of list) await purgeNoteAction({ batch: i.batch })
    setBusy(false)
    done(t.toasts.purged)
  }
  const emptyAll = async () => {
    const ok = await confirm({ title: t.trash.emptyConfirmTitle, message: t.trash.emptyConfirmBody(items.length), confirmLabel: t.trash.emptyAll, destructive: true })
    if (!ok) return
    setBusy(true)
    const res = await emptyNoteTrashAction()
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    done(t.toasts.purged)
  }
  const toggle = (batch: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(batch)) n.delete(batch)
      else n.add(batch)
      return n
    })

  return (
    <Box data-testid="notes-trash">
      <NotesMobileNav />
      <PageHeader
        title={`🗑️ ${t.trash.title}`}
        subtitle={t.trash.subtitle}
        actions={
          items.length > 0 ? (
            <Button color="error" variant="outlined" disabled={busy} startIcon={<DeleteForeverOutlinedIcon />} onClick={() => void emptyAll()}>
              {t.trash.emptyAll}
            </Button>
          ) : undefined
        }
      />
      <Paper variant="outlined">
        {items.length === 0 ? (
          <EmptyState icon="🧺" title={t.trash.emptyTitle} description={t.trash.emptyBody} />
        ) : (
          <>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 1, py: 0.75, borderBottom: '1px solid var(--pt-border)', minHeight: 52 }}>
              <Checkbox
                checked={chosen.length === items.length}
                indeterminate={chosen.length > 0 && chosen.length < items.length}
                onChange={(e) => setSelected(e.target.checked ? new Set(items.map((i) => i.batch)) : new Set())}
                slotProps={{ input: { 'aria-label': t.trash.title } }}
              />
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                {chosen.length > 0 ? `${chosen.length} / ${items.length}` : t.home.pagesCount(items.length)}
              </Typography>
              {chosen.length > 0 && (
                <>
                  <Button size="small" variant="contained" disabled={busy} startIcon={<RestoreOutlinedIcon />} onClick={() => void restore(chosen)} data-testid="trash-restore-selected">
                    {t.trash.restore}
                  </Button>
                  <Button size="small" color="error" disabled={busy} onClick={() => void purge(chosen)}>
                    {t.trash.purge}
                  </Button>
                </>
              )}
            </Stack>
            {items.map((i) => (
              <Stack key={i.batch} direction="row" spacing={1} sx={{ alignItems: 'center', px: 1, py: 1, borderBottom: '1px solid var(--pt-border)', '&:last-of-type': { borderBottom: 'none' } }} data-testid="trash-row">
                <Checkbox checked={selected.has(i.batch)} onChange={() => toggle(i.batch)} slotProps={{ input: { 'aria-label': i.title || t.untitled } }} />
                <Box aria-hidden sx={{ fontSize: 20 }}>
                  <Glyph icon={i.icon ?? NOTE_TYPE_META[i.type].icon} />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.title || t.untitled}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    <span suppressHydrationWarning>{t.trash.deletedAt(timeAgo(i.deletedAt, locale))}</span>
                    {i.children > 0 ? ` · ${t.trash.withChildren(i.children)}` : ''}
                  </Typography>
                </Box>
                <PastelChip tone={NOTE_TYPE_META[i.type].tone} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
                  {t.typesShort[i.type]}
                </PastelChip>
                <Tooltip title={t.trash.restore}>
                  <IconButton aria-label={`${t.trash.restore} ${i.title}`} disabled={busy} onClick={() => void restore([i])}>
                    <RestoreOutlinedIcon />
                  </IconButton>
                </Tooltip>
                <Tooltip title={t.trash.purge}>
                  <IconButton aria-label={`${t.trash.purge} ${i.title}`} disabled={busy} onClick={() => void purge([i])} sx={{ color: 'var(--pt-coral-fg)' }}>
                    <DeleteForeverOutlinedIcon />
                  </IconButton>
                </Tooltip>
              </Stack>
            ))}
          </>
        )}
      </Paper>
    </Box>
  )
}
