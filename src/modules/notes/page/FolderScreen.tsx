'use client'
/**
 * NOTE-18: a folder. It has a name and an icon but no content of its own — instead of the editor the screen lists
 * what is inside (live from the page tree) with "new page here" / "new sub-folder". Same header row as a note page.
 */
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined'
import DriveFileMoveOutlinedIcon from '@mui/icons-material/DriveFileMoveOutlined'
import FileCopyOutlinedIcon from '@mui/icons-material/FileCopyOutlined'
import MoreHorizOutlinedIcon from '@mui/icons-material/MoreHorizOutlined'
import StarBorderOutlinedIcon from '@mui/icons-material/StarBorderOutlined'
import StarOutlinedIcon from '@mui/icons-material/StarOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { EmptyState, PastelChip, useConfirm } from '@/ui'
import { FOLDER_ICON } from '../lib/icons'
import { PAGE_MAX_DEPTH_INDEX } from '../lib/tree'
import type { PageView } from '../lib/types'
import { notesMessages } from '../messages'
import { useNotesWorkspace } from '../workspace/context'
import { FolderDialogs, type FolderDialogState } from '../workspace/FolderDialogs'
import { NoteRow } from '../workspace/NoteRow'
import { NotesMobileNav } from '../workspace/NotesWorkspace'
import { usePageActions } from '../workspace/usePageActions'
import { IconPicker } from './IconPicker'
import { PageCrumbs, PageTitle, useMetaSaver } from './NotePageScreen'
import { Glyph } from '@/ui/Glyph'

const GUTTER = { xs: '20px', sm: '48px', md: '56px' }

export function FolderScreen({ view }: { view: PageView }) {
  const t = useT(notesMessages)
  const confirm = useConfirm()
  const ws = useNotesWorkspace()
  const actions = usePageActions()
  const save = useMetaSaver(view.page.id)
  const page = view.page
  const canEdit = page.deletedAt === null
  const canAdd = canEdit && page.depth < PAGE_MAX_DEPTH_INDEX

  const [title, setTitle] = useState(page.title)
  const [icon, setIcon] = useState(page.icon)
  const [favorite, setFavorite] = useState(page.isFavorite)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [dialog, setDialog] = useState<FolderDialogState>(null)

  // renamed from the tree menu while this screen is open: follow the tree
  const nodeTitle = ws.nodes.find((n) => n.id === page.id)?.title
  const [seenTitle, setSeenTitle] = useState(nodeTitle)
  if (nodeTitle !== seenTitle) {
    setSeenTitle(nodeTitle)
    if (nodeTitle !== undefined && nodeTitle !== title.trim()) setTitle(nodeTitle)
  }

  const kids = ws.nodes.filter((n) => n.parentId === page.id)
  const countIn = (id: string) => ws.nodes.filter((n) => n.parentId === id).length

  const toggleFavorite = async () => {
    const next = !favorite
    setFavorite(next)
    if (!(await actions.setFavorite(page.id, next))) setFavorite(!next)
  }
  const remove = async () => {
    setMenu(null)
    const ok = await confirm({ title: t.page.deleteConfirmTitle(title || t.untitled), message: t.folder.deleteConfirmBody, confirmLabel: t.page.delete, destructive: true })
    if (ok) await actions.remove({ id: page.id, title })
  }
  const newPage = () => ws.newPage({ parentId: page.id })
  const newFolder = () => setDialog({ kind: 'create', parentId: page.id })

  return (
    <Box data-testid="note-folder" data-page-id={page.id}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minHeight: 44, mb: 1.5 }}>
        <NotesMobileNav />
        <PageCrumbs trail={view.breadcrumb} current={{ title, icon: icon ?? FOLDER_ICON }} />
        {canEdit && (
          <Tooltip title={favorite ? t.page.unfavorite : t.page.favorite}>
            <IconButton aria-label={favorite ? t.page.unfavorite : t.page.favorite} aria-pressed={favorite} onClick={() => void toggleFavorite()}>
              {favorite ? <StarOutlinedIcon sx={{ color: pastel.butter.main }} /> : <StarBorderOutlinedIcon />}
            </IconButton>
          </Tooltip>
        )}
        {canEdit && (
          <IconButton aria-label={t.page.actions} aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)} data-testid="note-actions">
            <MoreHorizOutlinedIcon />
          </IconButton>
        )}
        <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} slotProps={{ paper: { sx: { minWidth: 250 } } }}>
          <MenuItem onClick={() => (setMenu(null), setDialog({ kind: 'move', id: page.id }))}>
            <ListItemIcon>
              <DriveFileMoveOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.folder.moveTo}
          </MenuItem>
          <MenuItem onClick={() => (setMenu(null), void actions.duplicate({ id: page.id, title }))}>
            <ListItemIcon>
              <FileCopyOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.page.duplicate}
          </MenuItem>
          <MenuItem onClick={() => (setMenu(null), void actions.setFolder(page.id, false))}>
            <ListItemIcon>
              <DescriptionOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.folder.toPage}
          </MenuItem>
          <Divider />
          <MenuItem onClick={() => void remove()} sx={{ color: 'var(--pt-coral-fg)' }}>
            <ListItemIcon sx={{ color: 'inherit' }}>
              <DeleteOutlineOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.page.delete}
          </MenuItem>
        </Menu>
      </Stack>

      <Paper variant="outlined" sx={{ py: { xs: 2.5, sm: 4 }, minHeight: { md: 'calc(100dvh - 160px)' }, '--note-gutter': GUTTER }}>
        <Box sx={{ maxWidth: 860, mx: 'auto' }}>
          <Stack spacing={1.25} sx={{ px: 'var(--note-gutter)', pb: 2 }}>
            {!canEdit && (
              <Alert
                severity="warning"
                action={
                  page.deletedBatch ? (
                    <Button color="inherit" size="small" onClick={() => void actions.restore(page.deletedBatch!, page.id)}>
                      {t.page.restore}
                    </Button>
                  ) : undefined
                }
              >
                <strong>{t.folder.inTrash}</strong> — {t.folder.inTrashHint}
              </Alert>
            )}
            <Box>
              <IconPicker
                icon={icon}
                fallback={FOLDER_ICON}
                canEdit={canEdit}
                onPick={async (next) => {
                  setIcon(next)
                  ws.patchNode(page.id, { icon: next })
                  const meta = await save({ icon: next })
                  if (meta) setIcon(meta.icon)
                }}
              />
            </Box>
            <Box component="h1" sx={{ m: 0, font: 'inherit' }}>
              <PageTitle pageId={page.id} value={title} canEdit={canEdit} onChange={setTitle} onEnter={() => (document.activeElement as HTMLElement | null)?.blur()} placeholder={t.folder.titlePlaceholder} />
            </Box>
            <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
              <PastelChip tone="butter" size="medium">
                <Glyph icon={FOLDER_ICON} />
                {t.folder.label}
              </PastelChip>
              {canEdit && (
                <Typography variant="caption" color="text.secondary" className="tnum" data-testid="note-folder-count">
                  {t.folder.count(kids.length)}
                </Typography>
              )}
            </Stack>
            {canAdd && kids.length > 0 && (
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, pt: 0.5 }}>
                <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={newPage} data-testid="note-folder-new-page">
                  {t.folder.newPageIn}
                </Button>
                <Button variant="outlined" color="inherit" startIcon={<CreateNewFolderOutlinedIcon />} onClick={newFolder} sx={{ borderColor: 'var(--pt-border)' }}>
                  {t.folder.newSubfolder}
                </Button>
              </Stack>
            )}
          </Stack>

          {canEdit && kids.length === 0 && (
            <EmptyState
              icon="📂"
              title={t.folder.emptyTitle}
              description={t.folder.emptyBody}
              action={
                canAdd ? (
                  <Stack direction="row" sx={{ flexWrap: 'wrap', justifyContent: 'center', gap: 1 }}>
                    <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={newPage} data-testid="note-folder-new-page">
                      {t.folder.newPageIn}
                    </Button>
                    <Button variant="outlined" color="inherit" startIcon={<CreateNewFolderOutlinedIcon />} onClick={newFolder} sx={{ borderColor: 'var(--pt-border)' }}>
                      {t.folder.newSubfolder}
                    </Button>
                  </Stack>
                ) : undefined
              }
            />
          )}
          {kids.length > 0 && (
            <Box sx={{ px: { xs: 1, sm: 'calc(var(--note-gutter) - 12px)' } }}>
              <Divider sx={{ mb: 1.5, mx: 1.5 }} />
              <Typography variant="overline" color="text.secondary" sx={{ px: 1.5 }}>
                {t.folder.inside}
              </Typography>
              <Box data-testid="note-folder-items">
                {kids.map((k) => (
                  <NoteRow key={k.id} id={k.id} title={k.title} icon={k.icon} type={k.type} updatedAt={k.updatedAt} {...(k.folder ? { folderCount: countIn(k.id) } : {})} />
                ))}
              </Box>
            </Box>
          )}
        </Box>
      </Paper>
      <FolderDialogs state={dialog} onChange={setDialog} />
    </Box>
  )
}
