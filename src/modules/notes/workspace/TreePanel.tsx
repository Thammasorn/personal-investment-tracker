'use client'
/**
 * The notebook sidebar (NOTE-01 / NOTE-11): search, "new page", pinned pages, recently edited pages and the page
 * tree with drag-and-drop reorder / nest. On phones it is the content of a drawer (and of the /notes screen).
 */
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined'
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import MoreHorizOutlinedIcon from '@mui/icons-material/MoreHorizOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { importMarkdownAction } from '@/server/notes/actions'
import { DEFAULT_PAGE_ICON, FOLDER_ICON, FOLDER_OPEN_ICON } from '../lib/icons'
import { NOTE_TYPE_META } from '../lib/templates'
import { PAGE_MAX_DEPTH_INDEX, indentTarget, moveDownTarget, moveUpTarget, outdentTarget, type FlatItem } from '../lib/tree'
import type { TreeNode } from '../lib/types'
import { notesMessages } from '../messages'
import { useNotesWorkspace } from './context'
import { FolderDialogs, type FolderDialogState } from './FolderDialogs'
import { SortableTree, TREE_INDENT, type TreeRowState } from './SortableTree'
import { usePageActions } from './usePageActions'
import { Glyph } from '@/ui/Glyph'

const EXPANDED_KEY = 'pt-notes-expanded'

type Row = TreeNode & FlatItem & { hasChildren: boolean }

function useExpanded(nodes: readonly TreeNode[], activeId: string | null) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const loaded = useRef(false)
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]') as unknown
      if (Array.isArray(raw)) setExpanded(new Set(raw.filter((x): x is string => typeof x === 'string')))
    } catch {
      /* a broken value just means "all collapsed" */
    }
    loaded.current = true
  }, [])
  // the open page is always reachable: its ancestors are expanded
  useEffect(() => {
    if (!activeId) return
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const chain: string[] = []
    for (let p = byId.get(activeId)?.parentId ?? null; p; p = byId.get(p)?.parentId ?? null) chain.push(p)
    if (chain.length === 0) return
    setExpanded((prev) => (chain.every((id) => prev.has(id)) ? prev : new Set([...prev, ...chain])))
  }, [activeId, nodes])
  useEffect(() => {
    if (loaded.current) localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded].slice(-300)))
  }, [expanded])
  const toggle = (id: string, open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  return { expanded, toggle }
}

function PageLabel({ node, dense, open }: { node: Pick<TreeNode, 'title' | 'icon' | 'type' | 'folder'>; dense?: boolean; open?: boolean }) {
  const t = useT(notesMessages)
  const icon = node.icon ?? (node.folder ? FOLDER_ICON : node.type === 'GENERAL' ? DEFAULT_PAGE_ICON : NOTE_TYPE_META[node.type].icon)
  return (
    <>
      <Box component="span" aria-hidden sx={{ width: 22, textAlign: 'center', flexShrink: 0, fontSize: dense ? 14 : 15, lineHeight: 1 }}>
        <Glyph icon={node.folder && open && icon === FOLDER_ICON ? FOLDER_OPEN_ICON : icon} />
      </Box>
      <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: node.title ? 'inherit' : 'text.disabled' }}>
        {node.title || t.untitled}
      </Box>
    </>
  )
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Typography variant="overline" color="text.secondary" sx={{ px: 1.5, pt: 1.5, pb: 0.25, display: 'block' }}>
      {children}
    </Typography>
  )
}

const rowSx = {
  display: 'flex',
  alignItems: 'center',
  gap: 0.5,
  minHeight: 34,
  borderRadius: '10px',
  fontSize: '0.875rem',
  color: 'text.primary',
  textDecoration: 'none',
  '&:hover': { bgcolor: 'action.hover' },
} as const

export function TreePanel({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT(notesMessages)
  const { nodes, openSwitcher, newPage, refreshTree } = useNotesWorkspace()
  const actions = usePageActions()
  const pathname = usePathname()
  const router = useRouter()
  const activeId = /^\/notes\/[0-9a-f-]{36}$/.test(pathname) ? pathname.slice('/notes/'.length) : null
  const { expanded, toggle } = useExpanded(nodes, activeId)
  const [menu, setMenu] = useState<{ anchor: HTMLElement; row: Row } | null>(null)
  const [dialog, setDialog] = useState<FolderDialogState>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const all = useMemo<Row[]>(() => {
    const parents = new Set(nodes.map((n) => n.parentId))
    return nodes.map((n) => ({ ...n, hasChildren: parents.has(n.id) }))
  }, [nodes])
  const visible = useMemo(() => {
    const out: Row[] = []
    const hidden = new Set<string>()
    for (const r of all) {
      if (r.parentId !== null && (hidden.has(r.parentId) || !expanded.has(r.parentId))) {
        hidden.add(r.id)
        continue
      }
      out.push(r)
    }
    return out
  }, [all, expanded])
  const favorites = useMemo(() => nodes.filter((n) => n.isFavorite), [nodes])
  const recent = useMemo(() => [...nodes].filter((n) => !n.system && !n.folder).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, 4), [nodes])

  const importFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const res = await importMarkdownAction({ markdown: await file.text(), fileName: file.name })
      if (!res.ok) return void toast.error(res.error)
      refreshTree()
      toast.success(t.toasts.imported)
      onNavigate?.()
      router.push(routes.note(res.data.id))
    } catch {
      toast.error(t.toasts.importFailed)
    }
  }

  const shortcut = (node: TreeNode) => (
    <Box key={node.id} component={Link} href={routes.note(node.id)} onClick={onNavigate} sx={{ ...rowSx, px: 1.5, ...(activeId === node.id ? { bgcolor: 'var(--pt-butter-bg)' } : {}) }}>
      <PageLabel node={node} dense />
    </Box>
  )

  const renderRow = (row: Row, s: TreeRowState) => {
    const title = row.title || t.untitled
    const open = expanded.has(row.id)
    const active = activeId === row.id
    return (
      <Box
        role="treeitem"
        aria-level={s.depth + 1}
        aria-expanded={row.hasChildren ? open : undefined}
        aria-selected={active}
        data-page-id={row.id}
        sx={{
          ...rowSx,
          pl: `${4 + s.depth * TREE_INDENT}px`,
          pr: 0.5,
          cursor: s.dragging ? 'grabbing' : 'pointer',
          ...(active ? { bgcolor: 'var(--pt-butter-bg)', color: 'var(--pt-butter-fg)', fontWeight: 600, '&:hover': { bgcolor: 'var(--pt-butter-bg)' } } : {}),
          ...(s.overlay ? { bgcolor: 'background.paper', boxShadow: 'var(--pt-shadow)', border: '1px solid var(--pt-border)', pr: 2 } : {}),
          ...(s.invalid ? { outline: '2px dashed var(--pt-coral)' } : {}),
          '& .row-actions': { display: { xs: 'flex', md: 'none' } },
          '&:hover .row-actions, &:focus-within .row-actions': { display: 'flex' },
        }}
      >
        {row.hasChildren ? (
          <IconButton
            size="small"
            aria-label={open ? t.tree.collapse(title) : t.tree.expand(title)}
            onClick={(e) => {
              e.preventDefault()
              toggle(row.id, !open)
            }}
            sx={{ p: 0.25, borderRadius: '6px', color: 'text.secondary' }}
          >
            <ChevronRightOutlinedIcon sx={{ fontSize: 18, transition: 'transform .15s', transform: open ? 'rotate(90deg)' : 'none' }} />
          </IconButton>
        ) : (
          <Box sx={{ width: 22, flexShrink: 0 }} />
        )}
        <Box
          component={Link}
          href={routes.note(row.id)}
          onClick={() => {
            if (row.folder) toggle(row.id, true) // opening a folder also shows what is inside it
            onNavigate?.()
          }}
          draggable={false}
          aria-current={active ? 'page' : undefined}
          sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flex: 1, minWidth: 0, py: 0.75, color: 'inherit', textDecoration: 'none' }}
        >
          <PageLabel node={row} open={open && row.hasChildren} />
        </Box>
        {s.invalid && (
          <Tooltip title={t.tree.dropInvalid} open>
            <BlockOutlinedIcon role="img" aria-label={t.tree.dropInvalid} sx={{ fontSize: 16, color: 'var(--pt-coral-fg)' }} />
          </Tooltip>
        )}
        {!s.overlay && (
          <Stack direction="row" className="row-actions" sx={{ flexShrink: 0 }}>
            {row.depth < PAGE_MAX_DEPTH_INDEX && (
              <IconButton
                size="small"
                aria-label={row.folder ? t.folder.addPage(title) : t.tree.addChild(title)}
                onClick={() => {
                  toggle(row.id, true)
                  newPage({ parentId: row.id })
                }}
                sx={{ p: 0.25, borderRadius: '6px', color: 'text.secondary' }}
              >
                <AddOutlinedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            )}
            <IconButton size="small" aria-label={t.tree.menu(title)} onClick={(e) => setMenu({ anchor: e.currentTarget, row })} sx={{ p: 0.25, borderRadius: '6px', color: 'text.secondary' }}>
              <MoreHorizOutlinedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Stack>
        )}
      </Box>
    )
  }

  const m = menu?.row
  const moves = m
    ? { up: moveUpTarget(all, m.id), down: moveDownTarget(all, m.id), indent: indentTarget(all, m.id, PAGE_MAX_DEPTH_INDEX), outdent: outdentTarget(all, m.id) }
    : null
  const closeMenu = () => setMenu(null)

  return (
    <Stack sx={{ height: '100%', minHeight: 0 }} data-testid="notes-tree-panel">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 1.5, pt: 1.5, pb: 1 }}>
        <Typography component={Link} href={routes.notes()} onClick={onNavigate} sx={{ flex: 1, fontWeight: 700, fontSize: '1rem', color: 'text.primary', textDecoration: 'none' }}>
          <Glyph icon="📒" /> {t.title}
        </Typography>
        {/* the notebook home has its own "หน้าใหม่" in the page header — one button per screen */}
        {pathname !== routes.notes() && (
          <Button size="small" variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => newPage()} data-testid="notes-new-page">
            {t.newPage}
          </Button>
        )}
      </Stack>
      <Box sx={{ px: 1.5, pb: 0.5 }}>
        <ButtonBase
          onClick={openSwitcher}
          data-testid="notes-open-search"
          sx={{ width: '100%', justifyContent: 'flex-start', gap: 1, px: 1.25, height: 36, borderRadius: '12px', bgcolor: 'var(--pt-grey-bg)', color: 'text.secondary', fontSize: '0.85rem' }}
        >
          <SearchOutlinedIcon sx={{ fontSize: 18 }} />
          <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>
            {t.tree.search}
          </Box>
          <Box component="kbd" sx={{ display: { xs: 'none', md: 'inline' }, fontFamily: 'inherit', fontSize: '0.7rem', px: 0.75, borderRadius: '6px', bgcolor: 'background.paper', border: '1px solid var(--pt-border)' }}>
            {t.tree.searchHint}
          </Box>
        </ButtonBase>
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 0.75, pb: 1 }}>
        <Box component={Link} href={routes.noteIdeas()} onClick={onNavigate} sx={{ ...rowSx, px: 1.5, mt: 0.5, ...(pathname === routes.noteIdeas() ? { bgcolor: 'var(--pt-butter-bg)' } : {}) }}>
          <LightbulbOutlinedIcon sx={{ fontSize: 18, color: 'var(--pt-butter-fg)', mr: 0.25 }} />
          {t.tree.ideas}
        </Box>
        {favorites.length > 0 && (
          <>
            <SectionLabel>{t.tree.favorites}</SectionLabel>
            {favorites.map(shortcut)}
          </>
        )}
        {recent.length > 0 && nodes.length > 6 && (
          <>
            <SectionLabel>{t.tree.recent}</SectionLabel>
            {recent.map(shortcut)}
          </>
        )}
        <Stack direction="row" sx={{ alignItems: 'flex-end', justifyContent: 'space-between', pr: 0.5 }}>
          <SectionLabel>{t.tree.pages}</SectionLabel>
          <Button size="small" color="inherit" startIcon={<CreateNewFolderOutlinedIcon />} onClick={() => setDialog({ kind: 'create', parentId: null })} data-testid="notes-new-folder" sx={{ color: 'text.secondary', minHeight: 28, py: 0 }}>
            {t.newFolder}
          </Button>
        </Stack>
        {all.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 1 }}>
            {t.tree.empty}
          </Typography>
        ) : (
          <Box role="tree" aria-label={t.tree.label}>
            <SortableTree<Row> items={visible} fullItems={all} maxDepthIndex={PAGE_MAX_DEPTH_INDEX} onMove={(mv) => void actions.move(mv.id, { parentId: mv.parentId, afterId: mv.afterId })} renderRow={renderRow} />
          </Box>
        )}
      </Box>

      <Divider />
      <Stack direction="row" sx={{ px: 0.75, py: 0.5, justifyContent: 'space-between' }}>
        <Button size="small" color="inherit" component={Link} href={routes.noteTrash()} onClick={onNavigate} startIcon={<DeleteOutlineOutlinedIcon />} sx={{ color: 'text.secondary' }}>
          {t.tree.trash}
        </Button>
        <Button size="small" color="inherit" startIcon={<UploadFileOutlinedIcon />} onClick={() => fileInput.current?.click()} sx={{ color: 'text.secondary' }}>
          {t.tree.importMd}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          hidden
          onChange={(e) => {
            void importFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </Stack>

      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={closeMenu} slotProps={{ paper: { sx: { minWidth: 220 } } }}>
        {m && moves && [
          m.depth < PAGE_MAX_DEPTH_INDEX && (
            <MenuItem key="sub" onClick={() => (closeMenu(), toggle(m.id, true), newPage({ parentId: m.id }))}>
              <ListItemIcon>
                <AddOutlinedIcon fontSize="small" />
              </ListItemIcon>
              {m.folder ? t.folder.newPageIn : t.newSubpage}
            </MenuItem>
          ),
          m.folder && m.depth < PAGE_MAX_DEPTH_INDEX && (
            <MenuItem key="subfolder" onClick={() => (closeMenu(), toggle(m.id, true), setDialog({ kind: 'create', parentId: m.id }))}>
              <ListItemIcon>
                <CreateNewFolderOutlinedIcon fontSize="small" />
              </ListItemIcon>
              {t.folder.newSubfolder}
            </MenuItem>
          ),
          m.folder && (
            <MenuItem key="rename" onClick={() => (closeMenu(), setDialog({ kind: 'rename', id: m.id }))}>
              {t.folder.rename}
            </MenuItem>
          ),
          <MenuItem key="fav" onClick={() => (closeMenu(), void actions.setFavorite(m.id, !m.isFavorite))}>
            {m.isFavorite ? t.page.unfavorite : t.page.favorite}
          </MenuItem>,
          <MenuItem key="dup" onClick={() => (closeMenu(), void actions.duplicate(m))}>
            {t.page.duplicate}
          </MenuItem>,
          <Divider key="d1" />,
          <MenuItem key="moveTo" onClick={() => (closeMenu(), setDialog({ kind: 'move', id: m.id }))}>
            {t.folder.moveTo}
          </MenuItem>,
          <MenuItem key="up" disabled={!moves.up} onClick={() => (closeMenu(), moves.up && void actions.move(m.id, moves.up))}>
            {t.tree.moveUp}
          </MenuItem>,
          <MenuItem key="down" disabled={!moves.down} onClick={() => (closeMenu(), moves.down && void actions.move(m.id, moves.down))}>
            {t.tree.moveDown}
          </MenuItem>,
          <MenuItem key="in" disabled={!moves.indent} onClick={() => (closeMenu(), moves.indent && (toggle(moves.indent.parentId!, true), void actions.move(m.id, moves.indent)))}>
            {t.tree.indent}
          </MenuItem>,
          <MenuItem key="out" disabled={!moves.outdent} onClick={() => (closeMenu(), moves.outdent && void actions.move(m.id, moves.outdent))}>
            {t.tree.outdent}
          </MenuItem>,
          <Divider key="d2" />,
          <MenuItem key="del" onClick={() => (closeMenu(), void actions.remove(m))} sx={{ color: 'error.main' }}>
            {t.page.delete}
          </MenuItem>,
        ]}
      </Menu>
      <FolderDialogs state={dialog} onChange={setDialog} onDone={(folderId) => folderId && toggle(folderId, true)} />
    </Stack>
  )
}
