'use client'
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined'
import OpenInFullOutlinedIcon from '@mui/icons-material/OpenInFullOutlined'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import CircularProgress from '@mui/material/CircularProgress'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { type Ref, useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { EditorHandle } from '@/modules/notes/editor/PageEditor' // type-only
import { EmbeddedNote } from '@/modules/notes/EmbeddedNote'
import { openThesisNoteAction } from '@/server/watch/actions'
import type { ThesisNote as ThesisNoteRef } from '@/server/watch/thesis'
import { pastel } from '@/theme/tokens'
import { PastelIcon } from '@/ui/Cards'
import { watchMessages } from './messages'

/**
 * NOTE-07: the thesis written like a note and edited in place — free text, tables, charts pasted from the
 * clipboard, saved as it is typed. Without a note yet it is one tap: the page is created (or the THESIS note
 * already linked to the instrument is taken) and the editor opens right here.
 *
 * The host sets `--thesis-pad` to its own inline padding: the text lines up with the host's content and the
 * editor's block handles get that padding to sit in.
 */
export function ThesisNote({
  instrumentId,
  note,
  autoStart = false,
  handle,
  onChanged,
}: {
  instrumentId: string
  note: ThesisNoteRef | null
  /** the user already asked to write (the note panel): no second tap */
  autoStart?: boolean
  handle?: Ref<EditorHandle>
  /** a note was started or saved — the host's summary of it is out of date */
  onChanged?: () => void
}) {
  const t = useT(watchMessages).thesis.note
  const [started, setStarted] = useState<string | null>(null)
  const [gone, setGone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null)
  const current = started ?? note?.pageId ?? null
  const pageId = current !== gone ? current : null

  const start = useCallback(async () => {
    setBusy(true)
    const res = await openThesisNoteAction({ instrumentId })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    setStarted(res.data.pageId)
    onChanged?.()
  }, [instrumentId, onChanged])

  const autoStarted = useRef(false)
  useEffect(() => {
    if (!autoStart || pageId !== null || autoStarted.current) return
    autoStarted.current = true // once per mount, also when the effect runs twice (strict mode)
    setTimeout(() => void start(), 0)
  }, [autoStart, pageId, start])

  const onGone = useCallback(() => setGone(pageId), [pageId])

  return (
    <Box data-testid="thesis-note">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minHeight: 32 }}>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          {t.title}
        </Typography>
        <Box ref={setStatusSlot} sx={{ display: 'flex', alignItems: 'center' }} />
        {pageId && (
          <Tooltip title={t.openPage}>
            <IconButton component={Link} href={routes.note(pageId)} size="small" aria-label={t.openPage} data-testid="thesis-note-open">
              <OpenInFullOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
      {pageId ? (
        <Box sx={{ mx: 'calc(var(--thesis-pad, 0px) * -1)', mt: 0.5, '--note-gutter': 'var(--thesis-pad, 0px)', '--editor-pad-end': '12px' }}>
          <EmbeddedNote
            key={pageId}
            pageId={pageId}
            autoFocus={started === pageId}
            saveStatusSlot={statusSlot}
            onGone={onGone}
            onSaved={onChanged}
            handle={handle}
            blankHint={
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 'var(--note-gutter)', pb: 0.5 }}>
                {t.hint}
              </Typography>
            }
          />
        </Box>
      ) : (
        <ButtonBase
          onClick={() => void start()}
          disabled={busy}
          data-testid="thesis-note-start"
          sx={{ mt: 0.5, width: '100%', justifyContent: 'flex-start', textAlign: 'left', gap: 1.5, p: 1.75, borderRadius: 4, bgcolor: pastel.grey.bg, '&:hover': { bgcolor: 'action.hover' } }}
        >
          <PastelIcon tone="accent" size={36}>
            {busy ? <CircularProgress size={18} color="inherit" /> : <EditNoteOutlinedIcon fontSize="small" />}
          </PastelIcon>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t.startTitle}
            </Typography>
            <Typography variant="caption" color="text.secondary" component="div">
              {t.startBody}
            </Typography>
          </Box>
        </ButtonBase>
      )}
    </Box>
  )
}
