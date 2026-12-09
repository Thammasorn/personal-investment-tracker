'use client'
/**
 * NOTE-18: the two folder dialogs — name a folder (new / rename) and "move to folder" (pick a destination, or make
 * a new folder on the spot). Rendered by whoever opens them (tree panel, folder screen, page header), which holds
 * the state; `onDone` names the folder whose contents changed so the tree can open it.
 */
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { useT } from '@/i18n/client'
import { FormDialog, PastelChip } from '@/ui'
import { FOLDER_ICON } from '../lib/icons'
import { PAGE_MAX_DEPTH_INDEX, folderTargets } from '../lib/tree'
import { notesMessages } from '../messages'
import { useNotesWorkspace } from './context'
import { usePageActions } from './usePageActions'
import { Glyph } from '@/ui/Glyph'

export type FolderDialogState =
  | { kind: 'create'; parentId: string | null; /** the row to put into the new folder */ moveId?: string }
  | { kind: 'rename'; id: string }
  | { kind: 'move'; id: string }
  | null

type Naming = Extract<FolderDialogState, { kind: 'create' | 'rename' }>

export function FolderDialogs({ state, onChange, onDone }: { state: FolderDialogState; onChange: (next: FolderDialogState) => void; onDone?: (folderId: string | null) => void }) {
  const t = useT(notesMessages)
  const { nodes } = useNotesWorkspace()
  const actions = usePageActions()
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const titleOf = (id: string | null | undefined): string => (id ? nodes.find((n) => n.id === id)?.title || t.untitled : '')

  // the dialogs stay mounted (close animation): what they show is kept from the last open state
  const [naming, setNaming] = useState<Naming | null>(null)
  const [moving, setMoving] = useState<string | null>(null)
  const [seen, setSeen] = useState<FolderDialogState>(null)
  if (state !== seen) {
    setSeen(state)
    if (state?.kind === 'move') setMoving(state.id)
    else if (state) {
      setNaming(state)
      setName(state.kind === 'rename' ? (nodes.find((n) => n.id === state.id)?.title ?? '') : '')
    }
  }
  const close = () => onChange(null)

  const submitName = async () => {
    const title = name.replace(/\s+/g, ' ').trim()
    if (!naming || title === '') return
    setBusy(true)
    if (naming.kind === 'rename') {
      if (await actions.rename(naming.id, title)) close()
    } else {
      const id = await actions.createFolder({ parentId: naming.parentId, title, moveId: naming.moveId })
      if (id) {
        close()
        onDone?.(naming.moveId ? id : naming.parentId)
      }
    }
    setBusy(false)
  }

  const moved = moving ? nodes.find((n) => n.id === moving) : undefined
  const targets = moving ? folderTargets(nodes, moving, PAGE_MAX_DEPTH_INDEX) : []
  const moveTo = async (dest: { id: string; title: string } | null) => {
    if (!moved) return
    setBusy(true)
    if (await actions.moveTo(moved, dest)) {
      close()
      onDone?.(dest?.id ?? null)
    }
    setBusy(false)
  }
  const destSx = { width: '100%', justifyContent: 'flex-start', gap: 1, px: 1.5, py: 1.25, minHeight: 44, borderRadius: '12px', fontSize: '0.92rem', textAlign: 'left', '&:hover': { bgcolor: 'action.hover' }, '&.Mui-disabled': { bgcolor: 'var(--pt-grey-bg)' } } as const
  const here = <PastelChip tone="grey" sx={{ flexShrink: 0 }}>{t.folder.moveHere}</PastelChip>

  return (
    <>
      <FormDialog
        open={state?.kind === 'create' || state?.kind === 'rename'}
        onClose={close}
        title={naming?.kind === 'rename' ? t.folder.renameTitle : naming?.parentId ? t.folder.newInTitle(titleOf(naming.parentId)) : t.folder.newTitle}
        onSubmit={submitName}
        submitLabel={naming?.kind === 'rename' ? t.folder.save : t.folder.create}
        cancelLabel={t.cancel}
        busy={busy}
        disabled={name.trim() === ''}
        maxWidth="xs"
      >
        <TextField
          autoFocus
          fullWidth
          label={t.folder.nameLabel}
          placeholder={t.folder.namePlaceholder}
          value={name}
          onChange={(e) => setName(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 200, 'data-testid': 'notes-folder-name' }, inputLabel: { shrink: true } }}
        />
        {naming?.kind === 'create' && (
          <Typography variant="body2" color="text.secondary">
            {naming.moveId ? t.folder.newForHint(titleOf(naming.moveId)) : t.folder.newHint}
          </Typography>
        )}
      </FormDialog>

      <FormDialog open={state?.kind === 'move'} onClose={close} title={t.folder.moveTitle(titleOf(moving))} hideActions busy={busy} maxWidth="xs">
        <Stack spacing={0.25} data-testid="notes-move-targets">
          <ButtonBase disabled={busy || moved?.parentId === null} onClick={() => void moveTo(null)} sx={destSx}>
            <Box component="span" aria-hidden sx={{ width: 22, textAlign: 'center' }}>
              <Glyph icon="📒" />
            </Box>
            <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
              {t.folder.moveTop}
            </Box>
            {moved?.parentId === null && here}
          </ButtonBase>
          {targets.map((f) => (
            <ButtonBase key={f.id} disabled={busy || moved?.parentId === f.id} onClick={() => void moveTo(f)} sx={{ ...destSx, pl: 1.5 + Math.min(f.depth, 6) * 2 }}>
              <Box component="span" aria-hidden sx={{ width: 22, textAlign: 'center' }}>
                <Glyph icon={f.icon ?? FOLDER_ICON} />
              </Box>
              <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {f.title || t.untitled}
              </Box>
              {moved?.parentId === f.id && here}
            </ButtonBase>
          ))}
        </Stack>
        {targets.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            {t.folder.moveNone}
          </Typography>
        )}
        <Button variant="outlined" color="inherit" startIcon={<AddOutlinedIcon />} disabled={busy || !moved} onClick={() => moved && onChange({ kind: 'create', parentId: null, moveId: moved.id })} sx={{ alignSelf: 'flex-start', borderColor: 'var(--pt-border)' }}>
          {t.folder.moveNew}
        </Button>
      </FormDialog>
    </>
  )
}
