'use client'
/**
 * The /notes layout (NOTE-01 / NOTE-16): a two-pane workspace inside the app shell — the page-tree panel on the
 * left, the page on the right. On phones the tree is a drawer (and the body of the /notes screen itself).
 * Also hosts what every notes screen shares: the tree query, the Ctrl/⌘+K switcher and the "new page" dialog.
 */
import MenuOpenOutlinedIcon from '@mui/icons-material/MenuOpenOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import Box from '@mui/material/Box'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useT } from '@/i18n/client'
import { FormDialog } from '@/ui'
import { USER_NOTE_TYPES } from '../lib/templates'
import type { TreeNode } from '../lib/types'
import { notesMessages } from '../messages'
import { NotesWorkspaceContext, TREE_KEY, useNotesWorkspace, type NewPageRequest, type NotesWorkspaceValue } from './context'
import { QuickSwitcher } from './QuickSwitcher'
import { TreePanel } from './TreePanel'
import { TypeCards } from './TypeCards'
import { usePageActions } from './usePageActions'

const PANEL_W = 284

function NewPageDialog({ request, onClose }: { request: NewPageRequest | null; onClose: () => void }) {
  const t = useT(notesMessages)
  const { create } = usePageActions()
  const [busy, setBusy] = useState(false)
  return (
    <FormDialog open={!!request} onClose={onClose} title={request?.parentId ? t.newSubpage : t.templates.newTitle} hideActions busy={busy}>
      <Typography variant="body2" color="text.secondary">
        {t.templates.newHint}
      </Typography>
      <TypeCards
        types={USER_NOTE_TYPES}
        busy={busy}
        onPick={async (type) => {
          setBusy(true)
          const id = await create({ ...request, type })
          setBusy(false)
          if (id) onClose()
        }}
      />
    </FormDialog>
  )
}

/** Buttons for screen headers on phones: open the page list, open search. Hidden on desktop (the panel is there). */
export function NotesMobileNav() {
  const t = useT(notesMessages)
  const { openDrawer, openSwitcher } = useNotesWorkspace()
  return (
    <Box sx={{ display: { xs: 'flex', md: 'none' }, alignItems: 'center' }}>
      <IconButton aria-label={t.tree.open} onClick={openDrawer} data-testid="notes-open-drawer" sx={{ ml: -1 }}>
        <MenuOpenOutlinedIcon sx={{ transform: 'scaleX(-1)' }} />
      </IconButton>
      <IconButton aria-label={t.tree.search} onClick={openSwitcher}>
        <SearchOutlinedIcon />
      </IconButton>
    </Box>
  )
}

export function NotesWorkspace({ initialTree, children }: { initialTree: TreeNode[]; children: ReactNode }) {
  const qc = useQueryClient()
  const [drawer, setDrawer] = useState(false)
  const [switcher, setSwitcher] = useState(false)
  const [request, setRequest] = useState<NewPageRequest | null>(null)
  const tree = useQuery({
    queryKey: TREE_KEY,
    queryFn: async ({ signal }) => {
      const r = await fetch('/api/notes/tree', { signal })
      if (!r.ok) throw new Error(String(r.status))
      return ((await r.json()) as { nodes: TreeNode[] }).nodes
    },
    initialData: initialTree,
    staleTime: 20_000,
    refetchOnWindowFocus: true,
  })

  // Ctrl/⌘+K anywhere in the notes workspace (NOTE-10)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        setSwitcher((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey, true) // capture: before the editor's own Mod+K (link)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const refreshTree = useCallback(() => void qc.invalidateQueries({ queryKey: TREE_KEY }), [qc])
  const patchNode = useCallback(
    (id: string, patch: Partial<TreeNode>) => qc.setQueryData<TreeNode[]>(TREE_KEY, (prev) => prev?.map((n) => (n.id === id ? { ...n, ...patch } : n))),
    [qc],
  )
  const value = useMemo<NotesWorkspaceValue>(
    () => ({
      nodes: tree.data,
      refreshTree,
      patchNode,
      openDrawer: () => setDrawer(true),
      closeDrawer: () => setDrawer(false),
      openSwitcher: () => setSwitcher(true),
      newPage: (req = {}) => setRequest(req),
    }),
    [tree.data, refreshTree, patchNode],
  )

  return (
    <NotesWorkspaceContext.Provider value={value}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2.5 }}>
        <Paper
          component="aside"
          variant="outlined"
          className="no-print"
          sx={{ display: { xs: 'none', md: 'block' }, width: PANEL_W, flexShrink: 0, position: 'sticky', top: 64, height: 'calc(100dvh - 64px - 20px)', overflow: 'hidden' }}
        >
          <TreePanel />
        </Paper>
        <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
      </Box>
      <Drawer open={drawer} onClose={() => setDrawer(false)} sx={{ display: { md: 'none' } }} slotProps={{ paper: { sx: { width: 'min(88vw, 340px)', borderTopRightRadius: 20, borderBottomRightRadius: 20, pb: 'env(safe-area-inset-bottom)' } } }}>
        <TreePanel onNavigate={() => setDrawer(false)} />
      </Drawer>
      <QuickSwitcher open={switcher} onClose={() => setSwitcher(false)} />
      <NewPageDialog request={request} onClose={() => setRequest(null)} />
    </NotesWorkspaceContext.Provider>
  )
}
