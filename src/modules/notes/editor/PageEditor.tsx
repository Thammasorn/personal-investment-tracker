'use client'
/**
 * The BlockNote page editor (NOTE-02 / NOTE-03 / NOTE-15 / NOTE-16). Loaded only through EditorClient's
 * next/dynamic({ ssr: false }) chunk. Single-user port of planner-system `components/editor/PageEditor.tsx` in its
 * "JSON autosave" mode: no collaboration, no edit lease — optimistic `version` only.
 */
import './editor-theme.css' // before BlockNote's CSS (doubled selectors win regardless of order)
import '@blocknote/mantine/style.css' // never BlockNote's bundled Inter font CSS (Thai font stack)
import { SuggestionMenu } from '@blocknote/core/extensions'
import { BlockNoteView } from '@blocknote/mantine'
import { FilePanelController, GridSuggestionMenuController, useCreateBlockNote } from '@blocknote/react'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import { useColorScheme } from '@mui/material/styles'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { type JSX, type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { createDatabaseAction } from '@/server/notes/databases/actions'
import { createNoteAction } from '@/server/notes/actions'
import { dbQueryKey } from '../database/data/useDatabase'
import { adoptInsertedDatabases } from '../database/paste-flow'
import { isBlankContent } from '../lib/blank'
import { resolveLinkTarget } from '../lib/links'
import { blockSchema, isSafeHref, validateContent, type BlockInput } from '../lib/page-content'
import { extractContentText } from '../lib/content-text'
import { atWordStart } from '../lib/suggest'
import { PAGE_MAX_DEPTH_INDEX } from '../lib/tree'
import type { PageView } from '../lib/types'
import { DEFAULT_UPLOAD_LIMITS, FILE_URL_RE } from '../lib/upload-rules'
import { notesMessages } from '../messages'
import { dictionaryFor } from './dictionary'
import { numberedListMarkers } from './list-marker'
import { PageEditorContext, type PageEditorCtx } from './PageEditorContext'
import { MentionMenu } from './mention-menu'
import { makePasteHandler } from './paste'
import { SaveStatus } from './SaveStatus'
import { type AppEditor, type AppPartialBlock, schema } from './schema'
import { AppSideMenuController } from './side-menu'
import { SlashMenu, type SlashCtx } from './slash-menu'
import { makeUploadFile, registerUploadEditor } from './upload'
import { UploadOnlyFilePanel } from './UploadOnlyFilePanel'
import { useAutosave } from './useAutosave'

export interface EditorHandle {
  focus(): void
  /** opens the "/" block menu at the caret (the touch alternative to typing "/") */
  openSlashMenu(): void
  /** saves pending changes now */
  flush(): Promise<void>
}

export interface PageEditorProps {
  pageId: string
  initialContent: unknown[]
  version: number
  /** page depth 0..9 — a page at depth 9 cannot get sub-pages */
  depth: number
  canEdit: boolean
  /** bumped by the shell after it changed the content on the server (template applied) → reload once per token */
  reloadToken?: number
  /** latest version the shell knows from the server; newer than ours and nothing unsaved → silent reload */
  remoteVersion?: number
  /** page-header element the save status is portalled into; inline when absent */
  saveStatusSlot?: HTMLElement | null
  /** after every local document change: whether the document is still blank (template chooser) */
  onBlankChange?: (blank: boolean) => void
  /** after every successful save */
  onSaved?: (r: { content: unknown[]; version: number }) => void
  /** a sub-page was created from the slash menu (the shell refreshes the tree) */
  onStructureChange?: () => void
  handle?: Ref<EditorHandle>
  /** 'row' = the body of a database row (NOTE-17): no sub-pages, no databases inside */
  variant?: 'page' | 'row'
}

const notify = (message: string): void => {
  toast.error(message)
}

/** Stored content → BlockNote `initialContent`. BlockNote throws on `[]` and on unknown block types, so stored JSON
 *  is validated; blocks that fail become a paragraph with their text instead of losing the page. */
function prepareInitialContent(raw: unknown): AppPartialBlock[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const parsed = validateContent(raw)
  let blocks: BlockInput[]
  if (parsed.ok) blocks = parsed.content
  else {
    blocks = raw.map((b): BlockInput => {
      const one = blockSchema.safeParse(b)
      return one.success ? one.data : { type: 'paragraph', content: extractContentText([b]) }
    })
  }
  return blocks.length === 0 ? undefined : (blocks as unknown as AppPartialBlock[])
}

/** Image / file blocks with an external url (e.g. an image dragged from another tab bypasses the paste handler)
 *  become link paragraphs, mirroring the server sanitiser (BR-N2: no hot-linking). */
function fixForeignMedia(editor: AppEditor, fallback: string): void {
  editor.forEachBlock((block) => {
    if (block.type !== 'image' && block.type !== 'file') return true
    const url = block.props.url
    if (url === '' || FILE_URL_RE.test(url)) return true
    const name = block.props.name || fallback
    editor.replaceBlocks([block.id], [{ type: 'paragraph', content: /^https?:\/\//i.test(url) ? [{ type: 'link', href: url, content: name }] : name }])
    return true
  })
}

export default function PageEditor(props: PageEditorProps): JSX.Element {
  const { pageId, canEdit } = props
  const variant = props.variant ?? 'page'
  const m = useT(notesMessages)
  const t = m.editor
  const locale = useLocale()
  const router = useRouter()
  const qc = useQueryClient()
  const { mode, systemMode } = useColorScheme()
  const scheme: 'light' | 'dark' = (mode === 'system' ? systemMode : mode) === 'dark' ? 'dark' : 'light'

  // Re-created (never replaceBlocks) on reload so undo history cannot go back into a stale version.
  const [doc, setDoc] = useState({ content: props.initialContent, version: props.version, load: 0 })
  const initialContent = useMemo(() => prepareInitialContent(doc.content), [doc.content])

  const editor = useCreateBlockNote(
    {
      schema,
      dictionary: dictionaryFor(locale, t.placeholder),
      initialContent,
      extensions: [numberedListMarkers], // numbered lists: 1. → a. → i. by nesting level
      uploadFile: makeUploadFile({ pageId, notify, limits: DEFAULT_UPLOAD_LIMITS, messages: t.upload }),
      pasteHandler: makePasteHandler({ notify, limits: DEFAULT_UPLOAD_LIMITS, messages: t.upload, externalImageLabel: t.externalImage }),
      tables: { headers: true, cellBackgroundColor: true, cellTextColor: false, splitCells: false },
      links: {
        isValidLink: isSafeHref, // the same rule the server enforces on save
        onClick: (event: MouseEvent) => {
          const a = event.target instanceof Element ? event.target.closest('a') : null
          const target = resolveLinkTarget(a?.getAttribute('href') ?? '', window.location.origin)
          if (target?.kind === 'internal') router.push(target.path)
          else if (target?.kind === 'external') window.open(target.href, '_blank', 'noopener')
          return true
        },
      },
    },
    [pageId, doc.load, locale],
  )
  useEffect(() => registerUploadEditor(pageId, editor), [pageId, editor])

  const save = useAutosave({ editor, pageId, version: doc.version, enabled: canEdit, onSaved: props.onSaved })
  const editable = canEdit && save.blocked === false

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch(`/api/notes/${pageId}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      const view = (await res.json()) as PageView
      setDoc((d) => ({ content: view.page.content, version: view.page.version, load: d.load + 1 }))
      props.onBlankChange?.(isBlankContent(view.page.content))
    } catch {
      notify(m.failed)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onBlankChange is a stable shell callback
  }, [pageId, m.failed])

  // After the shell changed the content on the server (template): fetch fresh content once per token.
  const handledToken = useRef(props.reloadToken ?? 0)
  const { reloadToken = 0, remoteVersion } = props
  useEffect(() => {
    if (reloadToken <= handledToken.current) return
    handledToken.current = reloadToken
    const timer = setTimeout(() => void reload(), 0)
    return () => clearTimeout(timer)
  }, [reloadToken, reload])

  // The server has a newer version (Claude appended, another tab, a stale page restored by the Back button) and
  // nothing is unsaved here → take it silently. With unsaved work the next save reports the conflict instead.
  useEffect(() => {
    if (remoteVersion === undefined || remoteVersion <= save.getVersion() || save.isDirty() || save.pending) return
    const timer = setTimeout(() => void reload(), 0)
    return () => clearTimeout(timer)
  }, [remoteVersion, reload, save])

  useImperativeHandle(
    props.handle,
    () => ({
      focus: () => editor.focus(),
      openSlashMenu: () => {
        editor.focus()
        editor.getExtension(SuggestionMenu)?.openSuggestionMenu('/')
      },
      flush: () => save.flush(),
    }),
    [editor, save],
  )

  const onStructureChange = props.onStructureChange
  const slashCtx = useMemo<SlashCtx>(
    () => ({
      canCreateSubpage: canEdit && variant === 'page' && props.depth < PAGE_MAX_DEPTH_INDEX,
      canCreateDatabase: canEdit && variant === 'page',
      createDatabase: async (view) => {
        const res = await createDatabaseAction({ pageId, view })
        if (!res.ok) {
          notify(res.error)
          return null
        }
        // the block renders from the cache at once (no second request)
        qc.setQueryData(dbQueryKey(pageId, res.data.databaseId), res.data.database)
        return res.data.databaseId
      },
      createSubpage: async () => {
        const res = await createNoteAction({ parentId: pageId })
        if (!res.ok) {
          notify(res.error)
          return null
        }
        void qc.invalidateQueries({ queryKey: ['notes-tree'] })
        onStructureChange?.()
        return res.data.id
      },
    }),
    [canEdit, variant, props.depth, pageId, qc, onStructureChange],
  )
  const pageCtx = useMemo<PageEditorCtx>(() => ({ pageId, canEdit, variant }), [pageId, canEdit, variant])

  const status = <SaveStatus state={save.status} pending={save.pending} />
  return (
    <Box className="app-editor" data-testid="page-editor" data-editable={editable} data-version={save.getVersion()}>
      {save.blocked && (
        <Alert
          severity={save.blocked === 'conflict' ? 'warning' : 'info'}
          sx={{ mx: 'var(--editor-gutter)', mb: 1.5 }}
          data-testid="editor-blocked"
          action={
            save.blocked === 'conflict' ? (
              <Button color="inherit" size="small" onClick={() => void reload()}>
                {t.reload}
              </Button>
            ) : undefined
          }
        >
          {save.blocked === 'conflict' ? t.conflict : t.deleted}
        </Alert>
      )}
      {canEdit && (props.saveStatusSlot ? createPortal(status, props.saveStatusSlot) : props.saveStatusSlot === undefined ? status : null)}
      <PageEditorContext value={pageCtx}>
        <BlockNoteView
          editor={editor}
          editable={editable}
          theme={scheme}
          aria-label={t.label}
          slashMenu={false}
          formattingToolbar
          sideMenu={false}
          emojiPicker={false}
          filePanel={false}
          comments={false}
          onChange={(_editor, change) => {
            // the post-fix walks the whole document: only when this change can bring such a block in (paste, drop)
            const media = change.getChanges().some((c) => c.type !== 'delete' && (c.block.type === 'image' || c.block.type === 'file'))
            if (editor.isEditable && media) fixForeignMedia(editor, t.externalImage)
            // NOTE-17: a pasted / dropped / restored database block → keep it or copy it for this page
            if (editor.isEditable) adoptInsertedDatabases(editor, pageId, change.getChanges(), notify)
            save.schedule()
            // `editor.document` serialises everything: ask only while the document is still tiny
            props.onBlankChange?.(editor.prosemirrorState.doc.content.size < 400 ? isBlankContent(editor.document) : false)
          }}
        >
          <SlashMenu editor={editor} ctx={slashCtx} />
          <AppSideMenuController />
          <GridSuggestionMenuController triggerCharacter=":" columns={10} minQueryLength={2} shouldOpen={atWordStart} />
          <MentionMenu editor={editor} pageId={pageId} />
          <FilePanelController filePanel={UploadOnlyFilePanel} />
        </BlockNoteView>
      </PageEditorContext>
    </Box>
  )
}
