'use client'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import Box from '@mui/material/Box'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import { useTheme } from '@mui/material/styles'
import Typography from '@mui/material/Typography'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useRouter } from 'next/navigation'
import { useCallback, useRef } from 'react'
import { useT } from '@/i18n/client'
import type { EditorHandle } from '@/modules/notes/editor/PageEditor' // type-only
import type { ThesisView } from '@/server/watch/thesis'
import { watchMessages } from './messages'
import { ThesisNote } from './ThesisNote'

const PANEL_WIDTH = 760

/**
 * NOTE-07: the thesis note of one instrument in a side panel (a drawer on the right from md, full screen on
 * phones), so it can be written from a list without leaving it. Closing saves what is pending and refreshes the
 * list when something was written.
 */
export function ThesisNotePanel({ view, onClose }: { view: ThesisView; onClose: () => void }) {
  const t = useT(watchMessages).thesis.note
  const router = useRouter()
  const sheet = useMediaQuery(useTheme().breakpoints.down('md'))
  const editor = useRef<EditorHandle | null>(null)
  const changed = useRef(false)
  const onChanged = useCallback(() => {
    changed.current = true
  }, [])

  const close = async () => {
    try {
      await editor.current?.flush()
    } catch {
      // the editor keeps retrying on its own; closing must not wait for the network
    }
    onClose()
    if (changed.current) router.refresh()
  }

  return (
    <Drawer
      anchor="right"
      open
      variant="temporary"
      onClose={(event, reason) => {
        // Esc inside the note closes the editor's own menus, not the panel
        const target = 'target' in event ? (event.target as Element | null) : null
        if (reason === 'escapeKeyDown' && target?.closest?.('[contenteditable="true"]')) return
        void close()
      }}
      sx={{ '& .MuiDrawer-paper': { width: sheet ? '100%' : PANEL_WIDTH, maxWidth: '100vw', boxSizing: 'border-box' } }}
      slotProps={{ paper: { component: 'aside', 'aria-label': t.panelLabel(view.symbol), 'data-testid': 'thesis-note-panel' } as object }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: { xs: 2, sm: 3 }, pr: 1, py: 1, position: 'sticky', top: 0, zIndex: 2, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700 }} noWrap>
            {view.symbol}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap component="div">
            {view.name}
          </Typography>
        </Box>
        <IconButton aria-label={t.close} onClick={() => void close()} data-testid="thesis-note-close">
          <CloseOutlinedIcon />
        </IconButton>
      </Box>
      <Box sx={{ px: { xs: 2, sm: 3 }, pt: 1.5, pb: 6, '--thesis-pad': { xs: '16px', sm: '24px' } }}>
        <ThesisNote instrumentId={view.instrumentId} note={view.note} autoStart handle={editor} onChanged={onChanged} />
      </Box>
    </Drawer>
  )
}
