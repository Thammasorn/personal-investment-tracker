'use client'
/**
 * One note page (NOTE-01…05, 11, 13, 16): breadcrumb + save status + actions in a slim header row, then the
 * reading column — icon, title, type chip, entity-link chips, idea properties (IDEA), the template chooser on a
 * blank page and the block editor. Header fields are local state seeded from the RSC view and saved through
 * server actions (they never bump the content version, so they cannot conflict with the editor).
 */
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined'
import DriveFileMoveOutlinedIcon from '@mui/icons-material/DriveFileMoveOutlined'
import FileCopyOutlinedIcon from '@mui/icons-material/FileCopyOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import MoreHorizOutlinedIcon from '@mui/icons-material/MoreHorizOutlined'
import NavigateNextOutlinedIcon from '@mui/icons-material/NavigateNextOutlined'
import OpenInFullOutlinedIcon from '@mui/icons-material/OpenInFullOutlined'
import CloseFullscreenOutlinedIcon from '@mui/icons-material/CloseFullscreenOutlined'
import StarBorderOutlinedIcon from '@mui/icons-material/StarBorderOutlined'
import StarOutlinedIcon from '@mui/icons-material/StarOutlined'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Breadcrumbs from '@mui/material/Breadcrumbs'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import InputBase from '@mui/material/InputBase'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { NoteProps } from '@/db/schema'
import type { NoteType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { applyNoteTemplateAction, importMarkdownAction, updateNoteMetaAction } from '@/server/notes/actions'
import { EmptyState, LinkButton, PastelChip, useConfirm } from '@/ui'
import { AddToBuyPlanButton } from '@/modules/watch/AddToBuyPlanButton'
import { pastel } from '@/theme/tokens'
import { RowPageHeader } from '../database/panel/RowPageHeader'
import { EditorClient } from '../editor/EditorClient'
import { isBlankContent } from '../lib/blank'
import { DEFAULT_PAGE_ICON } from '../lib/icons'
import { NOTE_TYPE_META, TEMPLATE_KEYS, USER_NOTE_TYPES } from '../lib/templates'
import { timeAgo } from '../lib/time'
import { PAGE_MAX_DEPTH_INDEX } from '../lib/tree'
import type { LinkChip, PageCrumb, PageMeta, PageView } from '../lib/types'
import { notesMessages } from '../messages'
import { NotesMobileNav } from '../workspace/NotesWorkspace'
import { useNotesWorkspace } from '../workspace/context'
import { FolderDialogs, type FolderDialogState } from '../workspace/FolderDialogs'
import { usePageActions } from '../workspace/usePageActions'
import { IconPicker } from './IconPicker'
import { IdeaProps } from './IdeaProps'
import { LinkChips } from './LinkChips'
import { Glyph } from '@/ui/Glyph'

const TITLE_DEBOUNCE_MS = 600
const GUTTER = { xs: '28px', sm: '48px', md: '56px' }

type MetaPatch = Omit<Parameters<typeof updateNoteMetaAction>[0], 'pageId'>

export function useMetaSaver(pageId: string) {
  const t = useT(notesMessages)
  return async (patch: MetaPatch): Promise<PageMeta | null> => {
    const res = await updateNoteMetaAction({ pageId, ...patch })
    if (!res.ok) {
      toast.error(res.error || t.failed)
      return null
    }
    return res.data
  }
}

/** Borderless title: saves 600 ms after typing stops, on blur and on Enter (IME-safe for Thai). */
export function PageTitle({ pageId, value, canEdit, onChange, onEnter, placeholder }: { pageId: string; value: string; canEdit: boolean; onChange: (v: string) => void; onEnter: () => void; placeholder?: string }) {
  const t = useT(notesMessages)
  const save = useMetaSaver(pageId)
  const { patchNode } = useNotesWorkspace()
  const saved = useRef(value)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commit = async (raw: string) => {
    if (timer.current) clearTimeout(timer.current)
    const title = raw.trim()
    if (title === saved.current) return
    const prev = saved.current
    saved.current = title
    const meta = await save({ title })
    if (meta) saved.current = meta.title
    else {
      saved.current = prev
      onChange(prev)
      patchNode(pageId, { title: prev })
    }
  }
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  return (
    <InputBase
      value={value}
      readOnly={!canEdit}
      placeholder={placeholder ?? t.page.titlePlaceholder}
      fullWidth
      multiline
      onChange={(e) => {
        const next = e.target.value.replace(/\n/g, '')
        onChange(next)
        patchNode(pageId, { title: next.trim() })
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => void commit(next), TITLE_DEBOUNCE_MS)
      }}
      onBlur={() => void commit(value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
        e.preventDefault()
        void commit(value)
        onEnter()
      }}
      slotProps={{ input: { 'aria-label': t.page.titleLabel, maxLength: 400, 'data-testid': 'note-title' } as object }}
      sx={{ fontSize: { xs: '1.6rem', sm: '2rem' }, fontWeight: 700, lineHeight: 1.25, p: 0, '& textarea::placeholder': { color: 'text.disabled', opacity: 1 } }}
    />
  )
}

/** Where the page sits: notebook › ancestors › the page itself (on phones only the page). */
export function PageCrumbs({ trail, current }: { trail: PageCrumb[]; current: { title: string; icon: string | null } }) {
  const t = useT(notesMessages)
  const crumbLabel = (c: { title: string; icon: string | null }) => (
    <>
      {c.icon ? <Glyph icon={c.icon} sx={{ mr: 0.5 }} /> : null}
      {c.title || t.untitled}
    </>
  )
  return (
    <Breadcrumbs aria-label={t.page.breadcrumb} separator={<NavigateNextOutlinedIcon sx={{ fontSize: 16 }} />} sx={{ flex: 1, minWidth: 0, fontSize: '0.85rem', '& ol': { flexWrap: 'nowrap' }, '& li': { minWidth: 0 }, '& li:not(:last-of-type)': { display: { xs: 'none', sm: 'flex' } } }}>
      <Box component={Link} href={routes.notes()} sx={{ color: 'text.secondary', textDecoration: 'none', whiteSpace: 'nowrap', '&:hover': { textDecoration: 'underline' } }}>
        {t.page.root}
      </Box>
      {trail.map((c) => (
        <Box key={c.id} component={Link} href={routes.note(c.id)} sx={{ color: 'text.secondary', textDecoration: 'none', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200, '&:hover': { textDecoration: 'underline' } }}>
          {crumbLabel(c)}
        </Box>
      ))}
      <Typography component="span" sx={{ fontSize: 'inherit', color: 'text.primary', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {crumbLabel(current)}
      </Typography>
    </Breadcrumbs>
  )
}

function TypeChip({ type, canEdit, onChange }: { type: NoteType; canEdit: boolean; onChange: (t: NoteType) => void }) {
  const t = useT(notesMessages)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const meta = NOTE_TYPE_META[type]
  const chip = (
    <PastelChip tone={meta.tone} size="medium">
      <Glyph icon={meta.icon} />
      {t.types[type]}
    </PastelChip>
  )
  if (!canEdit || type === 'AI_RESEARCH') return chip
  return (
    <>
      <Tooltip title={t.page.changeType}>
        <ButtonBase aria-label={`${t.page.type}: ${t.types[type]}`} aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)} sx={{ borderRadius: 999 }} data-testid="note-type-chip">
          {chip}
        </ButtonBase>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {USER_NOTE_TYPES.map((k) => (
          <MenuItem key={k} selected={k === type} onClick={() => (setAnchor(null), k !== type && onChange(k))}>
            <ListItemIcon sx={{ fontSize: 18 }}>{NOTE_TYPE_META[k].icon}</ListItemIcon>
            <ListItemText primary={t.types[k]} secondary={t.typeHints[k]} slotProps={{ secondary: { sx: { whiteSpace: 'normal', maxWidth: 300 } } }} />
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function NotePageScreen({ view }: { view: PageView }) {
  const t = useT(notesMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const ws = useNotesWorkspace()
  const actions = usePageActions()
  const save = useMetaSaver(view.page.id)
  const page = view.page
  const trashed = page.deletedAt !== null
  const canEdit = !trashed
  /** NOTE-17: the body of a database row — title and properties belong to the row, not the page */
  const dbRow = view.dbRow

  const [title, setTitle] = useState(page.title)
  const [icon, setIcon] = useState(page.icon)
  const [type, setType] = useState(page.type)
  const [props, setProps] = useState<NoteProps>(page.props)
  const [links, setLinks] = useState<LinkChip[]>(view.links)
  const [favorite, setFavorite] = useState(page.isFavorite)
  const [fullWidth, setFullWidth] = useState(page.fullWidth)
  const [editedBy, setEditedBy] = useState(page.lastEditedBy)
  const [updatedAt, setUpdatedAt] = useState(page.updatedAt)
  const [blank, setBlank] = useState(() => isBlankContent(page.content))
  const [chooserDismissed, setChooserDismissed] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [folderDialog, setFolderDialog] = useState<FolderDialogState>(null)
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null)
  const editorBox = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // Claude (Notes API) or another tab may have appended: a cheap freshness check when the tab regains focus.
  const fresh = useQuery({
    queryKey: ['note-meta', page.id],
    queryFn: async ({ signal }) => {
      const r = await fetch(`/api/notes/${page.id}?meta=1`, { signal, cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      return ((await r.json()) as { page: PageMeta }).page
    },
    enabled: canEdit,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  })

  const focusEditor = () => editorBox.current?.querySelector<HTMLElement>('.bn-editor[contenteditable="true"]')?.focus()
  const fallbackIcon = type === 'GENERAL' ? DEFAULT_PAGE_ICON : NOTE_TYPE_META[type].icon
  const showChooser = canEdit && blank && !chooserDismissed && type !== 'AI_RESEARCH' && !dbRow

  const applyMeta = (meta: PageMeta | null) => {
    if (!meta) return
    setIcon(meta.icon)
    setType(meta.type)
    setProps(meta.props)
    ws.patchNode(meta.id, { icon: meta.icon, type: meta.type, title: meta.title })
  }

  const changeType = async (next: NoteType) => {
    setType(next)
    applyMeta(await save({ type: next }))
  }
  const changeProps = async (patch: NoteProps) => {
    setProps((p) => ({ ...p, ...patch }))
    applyMeta(await save({ props: patch }))
  }
  const toggleFavorite = async () => {
    const next = !favorite
    setFavorite(next)
    if (!(await actions.setFavorite(page.id, next))) setFavorite(!next)
  }
  const toggleWidth = async () => {
    setMenu(null)
    const next = !fullWidth
    setFullWidth(next)
    if (!(await save({ fullWidth: next }))) setFullWidth(!next)
  }
  const applyTemplate = async (key: string) => {
    const res = await applyNoteTemplateAction({ pageId: page.id, templateKey: key })
    if (!res.ok) return void toast.error(res.error)
    applyMeta(res.data.meta)
    setChooserDismissed(true)
    setBlank(false)
    setReloadToken((n) => n + 1)
    toast.success(t.toasts.templateApplied)
  }
  const fetchMarkdown = async (): Promise<string | null> => {
    const r = await fetch(`/api/notes/${page.id}/markdown`, { cache: 'no-store' })
    if (!r.ok) {
      toast.error(t.failed)
      return null
    }
    return r.text()
  }
  const copyMarkdown = async () => {
    setMenu(null)
    const md = await fetchMarkdown()
    if (md === null) return
    try {
      await navigator.clipboard.writeText(md)
      toast.success(t.page.copiedMd)
    } catch {
      download(`${title || t.untitled}.md`, md)
    }
  }
  const downloadMarkdown = async () => {
    setMenu(null)
    const md = await fetchMarkdown()
    if (md !== null) download(`${(title || t.untitled).replace(/[\\/:*?"<>|]+/g, ' ').trim()}.md`, md)
  }
  const importChild = async (file: File | undefined) => {
    if (!file) return
    try {
      const res = await importMarkdownAction({ markdown: await file.text(), fileName: file.name, parentId: page.id })
      if (!res.ok) return void toast.error(res.error)
      ws.refreshTree()
      toast.success(t.toasts.imported)
      router.push(routes.note(res.data.id))
    } catch {
      toast.error(t.toasts.importFailed)
    }
  }
  const remove = async () => {
    setMenu(null)
    const ok = await confirm({ title: t.page.deleteConfirmTitle(title || t.untitled), message: t.page.deleteConfirmBody, confirmLabel: t.page.delete, destructive: true })
    if (ok) await actions.remove({ id: page.id, title })
  }

  return (
    <Box data-testid="note-page" data-page-id={page.id}>
      {/* header row: breadcrumb · save status · favourite · ⋯ */}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minHeight: 44, mb: 1.5 }}>
        <NotesMobileNav />
        <PageCrumbs trail={view.breadcrumb} current={{ title, icon: icon ?? fallbackIcon }} />
        <Box ref={setStatusSlot} sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }} />
        {canEdit && (
          <Tooltip title={favorite ? t.page.unfavorite : t.page.favorite}>
            <IconButton aria-label={favorite ? t.page.unfavorite : t.page.favorite} aria-pressed={favorite} onClick={() => void toggleFavorite()} data-testid="note-favorite">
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
          <MenuItem onClick={() => void copyMarkdown()}>
            <ListItemIcon>
              <ContentCopyOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.page.copyMd}
          </MenuItem>
          <MenuItem onClick={() => void downloadMarkdown()}>
            <ListItemIcon>
              <DownloadOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.page.exportMd}
          </MenuItem>
          {page.depth < PAGE_MAX_DEPTH_INDEX && !dbRow && (
            <MenuItem onClick={() => (setMenu(null), fileInput.current?.click())}>
              <ListItemIcon>
                <UploadFileOutlinedIcon fontSize="small" />
              </ListItemIcon>
              {t.page.importHere}
            </MenuItem>
          )}
          {!dbRow && <Divider />}
          {!dbRow && (
            <MenuItem onClick={() => (setMenu(null), setFolderDialog({ kind: 'move', id: page.id }))}>
              <ListItemIcon>
                <DriveFileMoveOutlinedIcon fontSize="small" />
              </ListItemIcon>
              {t.folder.moveTo}
            </MenuItem>
          )}
          {/* NOTE-18: only a still-blank page can become a folder — a folder shows no content */}
          {showChooser && !page.props.systemKey && (
            <MenuItem onClick={() => (setMenu(null), void actions.setFolder(page.id, true))}>
              <ListItemIcon>
                <FolderOutlinedIcon fontSize="small" />
              </ListItemIcon>
              {t.folder.toFolder}
            </MenuItem>
          )}
          {!dbRow && (
          <MenuItem onClick={() => (setMenu(null), void actions.duplicate({ id: page.id, title }))}>
            <ListItemIcon>
              <FileCopyOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.page.duplicate}
          </MenuItem>
          )}
          <MenuItem onClick={() => void toggleWidth()} sx={{ display: { xs: 'none', md: 'flex' } }}>
            <ListItemIcon>{fullWidth ? <CloseFullscreenOutlinedIcon fontSize="small" /> : <OpenInFullOutlinedIcon fontSize="small" />}</ListItemIcon>
            {fullWidth ? t.page.normalWidth : t.page.fullWidth}
          </MenuItem>
          {!dbRow && <Divider />}
          {!dbRow && (
          <MenuItem onClick={() => void remove()} sx={{ color: 'var(--pt-coral-fg)' }}>
            <ListItemIcon sx={{ color: 'inherit' }}>
              <DeleteOutlineOutlinedIcon fontSize="small" />
            </ListItemIcon>
            {t.page.delete}
          </MenuItem>
          )}
        </Menu>
        <input
          ref={fileInput}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          hidden
          onChange={(e) => {
            void importChild(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <FolderDialogs state={folderDialog} onChange={setFolderDialog} />
      </Stack>

      <Paper variant="outlined" sx={{ py: { xs: 2.5, sm: 4 }, minHeight: { md: 'calc(100dvh - 160px)' }, '--note-gutter': GUTTER }}>
        <Box sx={{ maxWidth: fullWidth ? 'none' : 860, mx: 'auto' }}>
          <Stack spacing={1.25} sx={{ px: 'var(--note-gutter)', pb: 1.5 }}>
            {trashed && (
              <Alert
                severity="warning"
                data-testid="note-trashed"
                action={
                  page.deletedBatch ? (
                    <Button color="inherit" size="small" onClick={() => void actions.restore(page.deletedBatch!, page.id)}>
                      {t.page.restore}
                    </Button>
                  ) : undefined
                }
              >
                <strong>{t.page.inTrash}</strong> — {t.page.inTrashHint}
              </Alert>
            )}
            {type === 'AI_RESEARCH' && (
              <Alert
                severity="info"
                icon={<Glyph icon="🤖" />}
                sx={{ bgcolor: pastel.lilac.bg, color: 'text.primary' }}
                action={
                  page.aiReportId ? (
                    <LinkButton href={routes.aiReport(page.aiReportId)} size="small" color="inherit">
                      {t.page.openReport}
                    </LinkButton>
                  ) : undefined
                }
              >
                {t.page.aiNote}
              </Alert>
            )}
            <Box>
              <IconPicker
                icon={icon}
                fallback={fallbackIcon}
                canEdit={canEdit}
                onPick={async (next) => {
                  setIcon(next)
                  ws.patchNode(page.id, { icon: next })
                  applyMeta(await save({ icon: next }))
                }}
              />
            </Box>
            {dbRow ? (
              <RowPageHeader dbRow={dbRow} canEdit={canEdit} pageTitle={title} />
            ) : (
              <>
                <Box component="h1" sx={{ m: 0, font: 'inherit' }}>
                  <PageTitle pageId={page.id} value={title} canEdit={canEdit} onChange={setTitle} onEnter={focusEditor} />
                </Box>
                <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                  <TypeChip type={type} canEdit={canEdit} onChange={(k) => void changeType(k)} />
                  <LinkChips pageId={page.id} links={links} canEdit={canEdit} onChange={setLinks} />
                </Stack>
              </>
            )}
            <Typography variant="caption" color="text.secondary" data-testid="note-edited">
              <span suppressHydrationWarning>{t.page.editedBy[editedBy]} · {t.page.updated(timeAgo(updatedAt, locale))}</span>
            </Typography>
            {type === 'IDEA' && (
              <>
                <IdeaProps props={props} canEdit={canEdit} onChange={(patch) => void changeProps(patch)} />
                {/* WATCH-16 slot: turn the idea into a conditional buy plan (null until WATCH fills it) */}
                {canEdit && (
                  <Box sx={{ display: 'flex', '&:empty': { display: 'none' } }}>
                    <AddToBuyPlanButton notePageId={page.id} instrumentId={links.find((l) => l.entityType === 'INSTRUMENT')?.entityId} size="small" />
                  </Box>
                )}
              </>
            )}
            {showChooser && (
              <Box sx={{ pt: 1 }} data-testid="note-template-chooser">
                <Typography variant="subtitle2" sx={{ mb: 0.25 }}>
                  {t.templates.heading}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                  {t.templates.hint}
                </Typography>
                <TemplateRow onPick={(k) => void applyTemplate(k)} />
              </Box>
            )}
          </Stack>
          <Box ref={editorBox} sx={{ pt: 1 }}>
            <EditorClient
              pageId={page.id}
              initialContent={page.content}
              version={page.version}
              depth={page.depth}
              canEdit={canEdit}
              {...(dbRow ? { variant: 'row' as const } : {})}
              reloadToken={reloadToken}
              remoteVersion={fresh.data?.version}
              saveStatusSlot={statusSlot}
              onBlankChange={showChooser ? (b) => !b && setBlank(false) : undefined}
              onSaved={() => {
                setEditedBy('USER')
                setUpdatedAt(new Date().toISOString())
              }}
              onStructureChange={ws.refreshTree}
            />
          </Box>
          {view.children.length > 0 && (
            <Box sx={{ px: 'var(--note-gutter)', pt: 1 }}>
              <Divider sx={{ mb: 1.5 }} />
              <Typography variant="overline" color="text.secondary">
                {t.page.subpages}
              </Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, mt: 0.5 }}>
                {view.children.map((c) => (
                  <ButtonBase key={c.id} component={Link} href={routes.note(c.id)} sx={{ gap: 0.75, px: 1.25, py: 0.75, borderRadius: '12px', border: '1px solid var(--pt-border)', fontSize: '0.85rem', '&:hover': { bgcolor: 'action.hover' } }}>
                    <Glyph icon={c.icon ?? DEFAULT_PAGE_ICON} />
                    {c.title || t.untitled}
                  </ButtonBase>
                ))}
              </Stack>
            </Box>
          )}
        </Box>
      </Paper>
    </Box>
  )
}

function TemplateRow({ onPick }: { onPick: (key: string) => void }) {
  const t = useT(notesMessages)
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
      {TEMPLATE_KEYS.map((k) => (
        <Button key={k} variant="outlined" color="inherit" size="small" onClick={() => onPick(k)} data-testid={`note-template-${k}`} sx={{ borderColor: 'var(--pt-border)', bgcolor: pastel[NOTE_TYPE_META[k].tone].bg, '&:hover': { borderColor: 'var(--pt-border)' } }}>
          <Box component="span" aria-hidden sx={{ mr: 0.75 }}>
            <Glyph icon={NOTE_TYPE_META[k].icon} />
          </Box>
          {t.typesShort[k]}
        </Button>
      ))}
    </Stack>
  )
}

/** Unknown / permanently deleted page. */
export function NotePageMissing() {
  const t = useT(notesMessages)
  return (
    <Box>
      <Box sx={{ mb: 1 }}>
        <NotesMobileNav />
      </Box>
      <Paper variant="outlined">
        <EmptyState icon="🗂️" title={t.page.notFoundTitle} description={t.page.notFoundBody} action={<LinkButton href={routes.notes()} variant="contained">{t.page.backHome}</LinkButton>} />
      </Paper>
    </Box>
  )
}
