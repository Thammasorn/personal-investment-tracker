'use client'
/**
 * The row side panel (NOTE-17), opened by `?db=<databaseId>&row=<rowId>` in the block of that database: ˄ / ˅ follow
 * the open view's order, the title (📄 when the row has a body), every column (RowProperties), the row body — an
 * ordinary note page edited with the page editor (`variant="row"`) — "เปิดเป็นหน้า", delete (undo toast), created /
 * edited times. A Drawer on the right from md, full screen below; Esc closes (not while typing).
 */
import Close from '@mui/icons-material/Close'
import DeleteOutlined from '@mui/icons-material/DeleteOutlined'
import KeyboardArrowDown from '@mui/icons-material/KeyboardArrowDown'
import KeyboardArrowUp from '@mui/icons-material/KeyboardArrowUp'
import OpenInFullOutlined from '@mui/icons-material/OpenInFullOutlined'
import Box from '@mui/material/Box'
import Divider from '@mui/material/Divider'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import InputBase from '@mui/material/InputBase'
import Skeleton from '@mui/material/Skeleton'
import { useTheme } from '@mui/material/styles'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { type JSX, useEffect, useRef, useState } from 'react'
import { DB_LIMITS } from '@/domain/note-db/limits'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import { ensureRowBodyAction } from '@/server/notes/databases/actions'
import { EditorClient } from '../../editor/EditorClient'
import type { PageView } from '../../lib/types'
import { BodyMark } from '../cells'
import type { DbRowDTO } from '../contract'
import { isTempId } from '../data/action'
import { useDbApi } from '../data/api'
import { findById, sameDbId } from '../data/optimistic'
import { dbMessages } from '../messages'
import { RowProperties } from './RowProperties'

export interface RowPanelProps {
  rowId: string
  /** Row ids in the open view's order (˄ / ˅). */
  order: string[]
  onNavigate: (rowId: string) => void
  onClose: () => void
  /** The view whose settings the column menu edits. */
  viewId?: string
}

const PANEL_WIDTH = 560

export function RowPanel(p: RowPanelProps): JSX.Element | null {
  const api = useDbApi()
  const t = useT(dbMessages)
  const sheet = useMediaQuery(useTheme().breakpoints.down('md'))
  const row = findById(api.db.rows, p.rowId)
  const { onClose } = p
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const el = e.target as Element | null
      if (el?.closest('input,textarea,[contenteditable="true"],[role="menu"],[role="listbox"],[role="dialog"]:not([data-row-panel])')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <Drawer
      anchor="right"
      open
      onClose={onClose}
      variant="temporary"
      sx={{ '& .MuiDrawer-paper': { width: sheet ? '100%' : PANEL_WIDTH, maxWidth: '100vw', boxSizing: 'border-box' } }}
      slotProps={{ paper: { component: 'aside', 'aria-label': t.panel.label, 'data-testid': 'db-row-panel', 'data-row-panel': '' } as object }}
    >
      {row ? (
        <PanelBody key={row.id} row={row} {...p} />
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', p: 1.5, gap: 1 }}>
          <Typography sx={{ flex: 1, color: 'text.secondary' }}>{t.notFound}</Typography>
          <IconButton aria-label={t.panel.close} onClick={onClose}>
            <Close />
          </IconButton>
        </Box>
      )}
    </Drawer>
  )
}

function PanelBody(p: RowPanelProps & { row: DbRowDTO }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).panel
  const locale = useLocale()
  const router = useRouter()
  const { row } = p
  const i = p.order.findIndex((id) => sameDbId(id, row.id))
  const prev = i > 0 ? p.order[i - 1] : undefined
  const next = i >= 0 && i < p.order.length - 1 ? p.order[i + 1] : undefined
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null)
  const body = useRowBody(isTempId(row.id) ? null : row.id)
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.75, position: 'sticky', top: 0, zIndex: 2, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
        <Tooltip title={t.prev}>
          <span>
            <IconButton aria-label={t.prev} disabled={!prev} onClick={() => prev && p.onNavigate(prev)}>
              <KeyboardArrowUp />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t.next}>
          <span>
            <IconButton aria-label={t.next} disabled={!next} onClick={() => next && p.onNavigate(next)}>
              <KeyboardArrowDown />
            </IconButton>
          </span>
        </Tooltip>
        <Box sx={{ flex: 1 }} />
        <Tooltip title={t.openAsPage}>
          <span>
            <IconButton aria-label={t.openAsPage} disabled={!body.data} onClick={() => body.data && router.push(routes.note(body.data.page.id))}>
              <OpenInFullOutlined fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        {api.canEdit ? (
          <Tooltip title={t.deleteRow}>
            <IconButton
              aria-label={t.deleteRow}
              onClick={() => {
                api.deleteRows([row.id])
                p.onClose()
              }}
            >
              <DeleteOutlined fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
        <IconButton aria-label={t.close} onClick={p.onClose}>
          <Close />
        </IconButton>
      </Box>
      <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1 }}>
        <PanelTitle row={row} />
        <RowProperties row={row} {...(p.viewId ? { viewId: p.viewId } : {})} />
      </Box>
      <Divider />
      <Box component="section" aria-label={t.body} sx={{ flex: 1, pt: 1.5, pb: 4, '--note-gutter': { xs: '16px', sm: '24px' } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', px: { xs: 2, sm: 3 }, mb: 0.5, gap: 1 }}>
          <Typography variant="subtitle2" sx={{ flex: 1, color: 'text.secondary' }}>
            {t.body}
          </Typography>
          <Box ref={setStatusSlot} component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary' }} />
        </Box>
        {body.data ? (
          <>
            {body.data.page.content.length === 0 && api.canEdit ? (
              <Typography variant="caption" sx={{ display: 'block', px: { xs: 2, sm: 3 }, color: 'text.disabled' }}>
                {t.bodyHint}
              </Typography>
            ) : null}
            <EditorClient
              pageId={body.data.page.id}
              initialContent={body.data.page.content}
              version={body.data.page.version}
              depth={body.data.page.depth}
              canEdit={api.canEdit}
              variant="row"
              saveStatusSlot={statusSlot}
            />
          </>
        ) : (
          <Box sx={{ px: { xs: 2, sm: 3 } }} aria-busy="true">
            <Skeleton variant="text" width="80%" />
            <Skeleton variant="text" width="60%" />
          </Box>
        )}
      </Box>
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 1.5, display: 'flex', flexWrap: 'wrap', columnGap: 2, color: 'text.secondary', fontSize: '0.75rem', borderTop: 1, borderColor: 'divider' }}>
        <span>{t.created(formatDateTime(row.createdAt, locale))}</span>
        <span>{t.updated(formatDateTime(row.updatedAt, locale))}</span>
      </Box>
    </Box>
  )
}

/** The row's body page: created on first open (server), then loaded like any note page. */
function useRowBody(rowId: string | null) {
  return useQuery({
    queryKey: ['note-db-row-body', rowId],
    enabled: rowId !== null,
    staleTime: 0,
    gcTime: 0, // the editor keeps its own state; a fresh copy on every open
    queryFn: async (): Promise<PageView> => {
      const res = await ensureRowBodyAction({ rowId: rowId! })
      if (!res.ok) throw new Error(res.error)
      const page = await fetch(`/api/notes/${res.data.pageId}`, { cache: 'no-store' })
      if (!page.ok) throw new Error(String(page.status))
      return (await page.json()) as PageView
    },
  })
}

export function PanelTitle({ row }: { row: DbRowDTO }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const [draft, setDraft] = useState(row.title)
  const [prev, setPrev] = useState(row.title)
  if (prev !== row.title) {
    setPrev(row.title)
    setDraft(row.title)
  }
  const cancelled = useRef(false)
  const titleSx = { fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.35 } as const
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
      {api.canEdit ? (
        <InputBase
          multiline
          value={draft}
          placeholder={t.table.untitledRow}
          sx={{ flex: 1, ...titleSx, '& textarea::placeholder': { color: 'text.disabled', opacity: 1 } }}
          slotProps={{ input: { maxLength: DB_LIMITS.rowTitle, 'aria-label': t.types.TITLE } }}
          onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
          onBlur={() => {
            if (cancelled.current) {
              cancelled.current = false
              return
            }
            const next = draft.trim()
            if (next !== row.title) api.updateRow(row.id, { title: next })
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const el = e.target as HTMLTextAreaElement
            if (e.key === 'Enter') {
              e.preventDefault()
              el.blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancelled.current = true
              setDraft(row.title)
              el.blur()
            }
          }}
        />
      ) : (
        <Typography component="h2" sx={{ flex: 1, ...titleSx }}>
          {row.title || t.table.untitledRow}
        </Typography>
      )}
      {row.hasBody ? <BodyMark /> : null}
    </Box>
  )
}
