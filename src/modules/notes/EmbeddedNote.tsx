'use client'
/**
 * NOTE-07 slot — one note page edited in place on another module's screen (the thesis of a holding): the notebook's
 * block editor (tables, pictures pasted from the clipboard, the "/" menu, autosave) without the page chrome. The
 * host sets `--note-gutter` (inline padding of the text) and `--editor-pad-end` (room under the last block).
 */
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import { type JSX, type ReactNode, type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useT } from '@/i18n/client'
import { EditorClient } from './editor/EditorClient'
import type { EditorHandle } from './editor/PageEditor' // type-only: the editor stays in its own chunk
import { isBlankContent } from './lib/blank'
import type { PageView } from './lib/types'
import { notesMessages } from './messages'

/** The page is in the trash or was deleted for good. */
class PageGone extends Error {}

export interface EmbeddedNoteProps {
  pageId: string
  /** put the caret in the note once it has loaded (a note the user just started) */
  autoFocus?: boolean
  /** element the save status is portalled into; shown above the note when left out */
  saveStatusSlot?: HTMLElement | null
  /** shown under a note that is still empty */
  blankHint?: ReactNode
  onGone?: () => void
  /** after every successful save */
  onSaved?: () => void
  handle?: Ref<EditorHandle>
}

export function EmbeddedNote(p: EmbeddedNoteProps): JSX.Element | null {
  const t = useT(notesMessages)
  const { pageId, onGone } = p
  const q = useQuery({
    queryKey: ['note-embed', pageId],
    staleTime: 0,
    gcTime: 0, // the editor keeps its own state; a fresh copy on every mount
    refetchOnWindowFocus: true, // Claude or another tab may have written to the page meanwhile
    retry: (failures, err) => !(err instanceof PageGone) && failures < 2,
    queryFn: async ({ signal }): Promise<PageView> => {
      const res = await fetch(`/api/notes/${pageId}`, { signal, cache: 'no-store' })
      if (res.status === 404) throw new PageGone()
      if (!res.ok) throw new Error(String(res.status))
      const view = (await res.json()) as PageView
      if (view.page.deletedAt !== null) throw new PageGone()
      return view
    },
  })
  const gone = q.error instanceof PageGone
  useEffect(() => {
    if (gone) onGone?.()
  }, [gone, onGone])

  // null = not edited yet → what the loaded page says
  const [blankNow, setBlankNow] = useState<boolean | null>(null)

  // the editor arrives with its lazy chunk: hand the host a stable handle that forwards to it
  const inner = useRef<EditorHandle | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const focused = useRef(false)
  const { autoFocus } = p
  const setInner = useCallback(
    (h: EditorHandle | null) => {
      inner.current = h
      if (!h || !autoFocus || focused.current) return
      focused.current = true
      // the handle exists a few frames before BlockNote has mounted its view (and is re-made on every editor
      // render): ask the current one until the caret is in the note
      let tries = 0
      const tick = (): void => {
        const editor = inner.current
        if (!editor || root.current?.contains(document.activeElement)) return
        editor.focus()
        if (++tries < 30) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
    [autoFocus],
  )
  useImperativeHandle(
    p.handle,
    () => ({
      focus: () => inner.current?.focus(),
      openSlashMenu: () => inner.current?.openSlashMenu(),
      flush: () => inner.current?.flush() ?? Promise.resolve(),
    }),
    [],
  )

  if (gone) return null
  if (!q.data) {
    return q.isError ? (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 'var(--note-gutter, 0px)', py: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {t.failed}
        </Typography>
        <Button size="small" onClick={() => void q.refetch()}>
          {t.editor.crashed.reload}
        </Button>
      </Stack>
    ) : (
      <Stack spacing={1} sx={{ px: 'var(--note-gutter, 0px)', py: 1 }} aria-busy="true">
        <Skeleton variant="text" width="72%" height={28} />
        <Skeleton variant="text" width="48%" height={28} />
      </Stack>
    )
  }
  const page = q.data.page
  const blank = blankNow ?? isBlankContent(page.content)
  return (
    <Box ref={root} data-testid="embedded-note" data-page-id={pageId}>
      <EditorClient
        pageId={pageId}
        initialContent={page.content}
        version={page.version}
        depth={page.depth}
        canEdit
        remoteVersion={page.version}
        saveStatusSlot={p.saveStatusSlot}
        onBlankChange={setBlankNow}
        onSaved={p.onSaved}
        handle={setInner}
      />
      {blank && p.blankHint}
    </Box>
  )
}
