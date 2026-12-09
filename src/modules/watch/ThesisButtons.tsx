'use client'
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { deleteThesisAction, markThesisReviewedAction } from '@/server/watch/actions'
import type { ThesisView } from '@/server/watch/thesis'
import { useConfirm } from '@/ui/ConfirmDialog'
import { watchMessages } from './messages'
import { ThesisDialog } from './ThesisDialog'
import { ThesisNotePanel } from './ThesisNotePanel'

/**
 * WATCH-01 / NOTE-07 actions for one thesis: edit · "ทบทวนแล้ว" · the note (opens in a side panel) · delete.
 * `noteButton={false}` where the note is already on the screen (the instrument page).
 */
export function ThesisButtons({
  view,
  showDelete = true,
  noteButton = true,
  addVariant = 'contained',
}: {
  view: ThesisView
  showDelete?: boolean
  noteButton?: boolean
  addVariant?: 'contained' | 'outlined'
}) {
  const t = useT(watchMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [busy, setBusy] = useState<'review' | 'delete' | null>(null)
  const target = { instrumentId: view.instrumentId, symbol: view.symbol, currency: view.currency }

  const review = async () => {
    setBusy('review')
    const res = await markThesisReviewedAction({ instrumentId: view.instrumentId })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.thesis.reviewedToast(formatDate(res.data.nextReviewDate, locale)))
    router.refresh()
  }

  const remove = async () => {
    if (!(await confirm({ title: t.thesis.deleteTitle, message: t.thesis.deleteBody, confirmLabel: t.delete, destructive: true }))) return
    setBusy('delete')
    const res = await deleteThesisAction({ instrumentId: view.instrumentId })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.removed)
    router.refresh()
  }

  if (!view.thesis) {
    return (
      <>
        <Button size="small" variant={addVariant} startIcon={<EditOutlinedIcon />} onClick={() => setOpen(true)} data-testid="thesis-add">
          {t.thesis.add}
        </Button>
        {open && <ThesisDialog open onClose={() => setOpen(false)} target={target} thesis={null} />}
      </>
    )
  }

  return (
    <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75, alignItems: 'center' }}>
      <Button
        size="small"
        variant={view.reviewDue || view.stale ? 'contained' : 'outlined'}
        startIcon={<TaskAltOutlinedIcon />}
        onClick={review}
        loading={busy === 'review'}
        data-testid="thesis-reviewed"
      >
        {t.thesis.reviewed}
      </Button>
      {noteButton && (
        <Button size="small" variant="outlined" startIcon={<ArticleOutlinedIcon />} onClick={() => setNoteOpen(true)} data-testid="thesis-note-button">
          {view.note ? t.thesis.openNote : t.thesis.fullNote}
        </Button>
      )}
      <Tooltip title={t.edit}>
        <IconButton size="small" aria-label={`${t.edit} ${view.symbol}`} onClick={() => setOpen(true)}>
          <EditOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      {showDelete && (
        <Tooltip title={t.delete}>
          <IconButton size="small" aria-label={`${t.delete} ${view.symbol}`} onClick={remove} disabled={busy === 'delete'}>
            <DeleteOutlineOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      {open && <ThesisDialog open onClose={() => setOpen(false)} target={target} thesis={view.thesis} />}
      {noteOpen && <ThesisNotePanel view={view} onClose={() => setNoteOpen(false)} />}
    </Stack>
  )
}
