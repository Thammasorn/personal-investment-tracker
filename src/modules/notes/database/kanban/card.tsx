'use client'
/**
 * What kanban and calendar cards share (NOTE-17): the card shell (pastel surface, title button, hover tools), its
 * content (title + 📄 + the view's card properties, empty values omitted), the ⋯ "ข้อมูลบนการ์ด" menu items, a
 * one-line quick-add input and the "missing column" empty state.
 */
import CheckRounded from '@mui/icons-material/CheckRounded'
import DragIndicator from '@mui/icons-material/DragIndicator'
import MoreHoriz from '@mui/icons-material/MoreHoriz'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import IconButton from '@mui/material/IconButton'
import InputBase from '@mui/material/InputBase'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import ListSubheader from '@mui/material/ListSubheader'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import type { SxProps, Theme } from '@mui/material/styles'
import {
  type CSSProperties,
  type HTMLAttributes,
  type JSX,
  type MouseEvent,
  type ReactNode,
  useMemo,
  useState,
} from 'react'
import { liveConfig, makeCollator, rowValue } from '@/domain/note-db'
import type { DbCtx } from '@/domain/note-db/types'
import { DB_LIMITS } from '@/domain/note-db/limits'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { EmptyState } from '@/ui'
import { BodyMark, CellDisplay } from '../cells'
import type { DbColumnDTO, DbRowDTO, DbViewDTO } from '../contract'
import { type DbApi, useDbApi } from '../data/api'
import { sameDbId } from '../data/optimistic'
import { dbMessages } from '../messages'

/** The viewer's domain context (Thai collator, today, instrument names) — the same values the block builds. */
export function useDbCtx(api: DbApi): DbCtx {
  return useMemo<DbCtx>(() => ({ today: api.today, instruments: api.instruments, collator: makeCollator() }), [api.today, api.instruments])
}

/** Title (or "ไม่มีชื่อ"), 📄 when the row has a body, then one line per card property that has a value. */
export function CardContent({ row, view, compact }: { row: DbRowDTO; view: DbViewDTO; compact?: boolean }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const ids = liveConfig(view.config, api.db.columns).cardColumnIds ?? []
  const cols = ids
    .map((id) => api.db.columns.find((c) => c.id === id))
    .filter((c): c is DbColumnDTO => c !== undefined && c.type !== 'TITLE')
  return (
    <>
      <Box
        component="span"
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 0.5,
          fontSize: '0.875rem',
          fontWeight: 600,
          lineHeight: 1.4,
          color: row.title === '' ? 'text.secondary' : 'text.primary',
          overflowWrap: 'anywhere',
        }}
      >
        <Box component="span" sx={compact ? { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : { minWidth: 0 }}>
          {row.title || t.table.untitledRow}
        </Box>
        {row.hasBody ? (
          <Box component="span" title={t.rows.hasBody} sx={{ flex: 'none', fontSize: '0.8rem' }}>
            <BodyMark />
          </Box>
        ) : null}
      </Box>
      {cols.map((c) =>
        rowValue(row, c) === null ? null : (
          <Box
            key={c.id}
            component="span"
            title={c.name}
            sx={{
              display: 'block',
              mt: 0.5,
              fontSize: '0.8rem',
              color: 'text.secondary',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <CellDisplay column={c} row={row} layout="line" />
          </Box>
        ),
      )}
    </>
  )
}

/** The card's surface: quiet outline, soft lift on hover, a lavender ring while dragged over / focused. */
export const cardSurfaceSx = {
  position: 'relative',
  bgcolor: 'background.paper',
  border: 1,
  borderColor: 'divider',
  borderRadius: 2,
  boxShadow: 'none',
  transition: 'box-shadow 120ms, border-color 120ms',
  '&:hover': { borderColor: pastel.lavender.main },
  '&:focus-within': { borderColor: pastel.lavender.main },
} satisfies SxProps<Theme>

export interface CardShellProps {
  row: DbRowDTO
  view: DbViewDTO
  /** Accessible name of the open button. */
  openLabel: string
  onOpen: (rowId: string) => void
  /** ⋯ menu (edit mode only). */
  menuLabel?: string
  menuOpen?: boolean
  onMenu?: (el: HTMLElement) => void
  /** The drag handle (keyboard drag); absent = no handle. */
  handle?: { label: string; setNode: (el: HTMLElement | null) => void; props: Record<string, unknown> }
  /** Root element: node setter / style / pointer listeners from dnd-kit. */
  setRoot?: (el: HTMLElement | null) => void
  rootStyle?: CSSProperties
  rootProps?: HTMLAttributes<HTMLDivElement>
  dragging?: boolean
  compact?: boolean
  testId?: string
}

/**
 * One card. The whole card opens the row (click / tap); the title is the keyboard button. Drag handle and ⋯ sit in
 * the top-right corner — always visible on touch screens, on hover / focus with a mouse.
 */
export function CardShell({ setRoot, handle, ...p }: CardShellProps): JSX.Element {
  const setHandle = handle?.setNode
  const handleLabel = handle?.label
  const handleProps = handle?.props
  const toolsVisible = p.menuOpen === true
  const open = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as Element
    // links inside card properties and the card tools keep their own click
    if (target.closest('a[href], [data-card-tool]')) return
    p.onOpen(p.row.id)
  }
  return (
    <Box
      ref={setRoot}
      data-testid={p.testId ?? 'db-card'}
      data-row-id={p.row.id}
      data-dragging={p.dragging || undefined}
      style={p.rootStyle}
      {...p.rootProps}
      onClick={open}
      sx={[
        cardSurfaceSx,
        {
          cursor: 'pointer',
          opacity: p.dragging ? 0.4 : 1,
          // touch: long-press drags (touch sensor), a swipe still scrolls
          touchAction: 'manipulation',
          WebkitTouchCallout: 'none',
          userSelect: 'none',
          '@media (hover: hover)': {
            '& [data-card-tools]': { opacity: toolsVisible ? 1 : 0 },
            '&:hover [data-card-tools], &:focus-within [data-card-tools]': { opacity: 1 },
          },
        },
      ]}
    >
      <ButtonBase
        component="div"
        role="button"
        tabIndex={0}
        aria-label={p.openLabel}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            p.onOpen(p.row.id)
          }
        }}
        sx={{
          display: 'block',
          width: '100%',
          textAlign: 'left',
          borderRadius: 2,
          py: p.compact ? 0.75 : 1,
          // compact cards (calendar days) are narrow: the hover tools overlay the text instead of reserving room
          pr: (p.onMenu || handle) && !p.compact ? 5.5 : p.compact ? 0.75 : 1.25,
          px: p.compact ? 0.75 : 1.25,
          '&.Mui-focusVisible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 },
        }}
      >
        <CardContent row={p.row} view={p.view} compact={p.compact === true} />
      </ButtonBase>
      {p.onMenu || handle ? (
        <Stack
          direction="row"
          data-card-tools=""
          sx={{ position: 'absolute', top: 2, right: 2, transition: 'opacity 120ms', bgcolor: 'background.paper', borderRadius: 1 }}
        >
          {handle ? (
            <IconButton
              ref={setHandle}
              size="small"
              data-card-tool=""
              aria-label={handleLabel}
              {...handleProps}
              onClick={(e) => e.stopPropagation()}
              sx={{ p: 0.5, cursor: 'grab', color: 'text.secondary', touchAction: 'none' }}
            >
              <DragIndicator sx={{ fontSize: 16 }} aria-hidden="true" />
            </IconButton>
          ) : null}
          {p.onMenu ? (
            <IconButton
              size="small"
              data-card-tool=""
              aria-label={p.menuLabel}
              aria-haspopup="menu"
              aria-expanded={p.menuOpen === true}
              onClick={(e) => {
                e.stopPropagation()
                p.onMenu?.(e.currentTarget)
              }}
              sx={{ p: 0.5, color: 'text.secondary' }}
            >
              <MoreHoriz sx={{ fontSize: 16 }} aria-hidden="true" />
            </IconButton>
          ) : null}
        </Stack>
      ) : null}
    </Box>
  )
}

/** The floating copy of a card while it is dragged. */
export function CardOverlay({ row, view }: { row: DbRowDTO; view: DbViewDTO }): JSX.Element {
  return (
    <Box
      data-testid="db-card-overlay"
      sx={[cardSurfaceSx, { px: 1.25, py: 1, cursor: 'grabbing', boxShadow: 'var(--pt-shadow)', borderColor: pastel.lavender.main, transform: 'rotate(1.5deg)' }]}
    >
      <CardContent row={row} view={view} />
    </Box>
  )
}

/** A heading inside a menu ("จัดกลุ่มตาม", "ข้อมูลบนการ์ด"). */
export function MenuHeading({ children }: { children: ReactNode }): JSX.Element {
  return (
    <ListSubheader sx={{ lineHeight: 2.25, fontSize: '0.75rem', fontWeight: 700, color: 'text.secondary', bgcolor: 'transparent' }}>
      {children}
    </ListSubheader>
  )
}

/** A menu item with a ✓ slot (radio / checkbox semantics). */
export function CheckItem(p: { on: boolean; role: 'menuitemradio' | 'menuitemcheckbox'; onClick: () => void; children: ReactNode }): JSX.Element {
  return (
    <MenuItem role={p.role} aria-checked={p.on} onClick={p.onClick} dense>
      <ListItemIcon>{p.on ? <CheckRounded fontSize="small" aria-hidden="true" /> : null}</ListItemIcon>
      <ListItemText>{p.children}</ListItemText>
    </MenuItem>
  )
}

/** View ⋯ items "ข้อมูลบนการ์ด": one checkbox item per non-title column (default none). */
export function CardPropertyItems({ view }: { view: DbViewDTO }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const chosen = view.config.cardColumnIds ?? []
  const cols = api.db.columns.filter((c) => c.type !== 'TITLE')
  const isOn = (id: string) => chosen.some((x) => sameDbId(x, id))
  const toggle = (id: string) => {
    const next = isOn(id) ? chosen.filter((x) => !sameDbId(x, id)) : [...chosen, id]
    api.updateView(view.id, { config: { ...view.config, cardColumnIds: next } })
  }
  return (
    <>
      <MenuHeading>{t.kanban.cardProps}</MenuHeading>
      {cols.map((c) => (
        <CheckItem key={c.id} role="menuitemcheckbox" on={isOn(c.id)} onClick={() => toggle(c.id)}>
          {c.name}
        </CheckItem>
      ))}
    </>
  )
}

/**
 * A one-line name input: Enter creates (and stays open for the next one when `keepOpen`), Esc closes, blur creates
 * what was typed and closes.
 */
export function QuickAddInput(p: {
  label: string
  placeholder: string
  onSubmit: (title: string) => void
  onClose: () => void
  keepOpen?: boolean
  maxLength?: number
}): JSX.Element {
  const [value, setValue] = useState('')
  const submit = () => {
    const title = value.trim()
    if (title !== '') p.onSubmit(title)
    setValue('')
  }
  return (
    <InputBase
      autoFocus
      value={value}
      placeholder={p.placeholder}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => {
        submit()
        p.onClose()
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          submit()
          if (!p.keepOpen) p.onClose()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setValue('')
          p.onClose()
        }
      }}
      slotProps={{ input: { 'aria-label': p.label, maxLength: p.maxLength ?? DB_LIMITS.rowTitle } }}
      sx={{
        width: '100%',
        fontSize: '0.875rem',
        px: 1.25,
        py: 0.5,
        borderRadius: 2,
        bgcolor: 'background.paper',
        border: 1,
        borderColor: pastel.lavender.main,
      }}
    />
  )
}

/**
 * The view has no usable column (never chosen / deleted): pick one of the candidates, or create a new column of
 * `createType` and use it.
 */
export function MissingColumnState(p: {
  icon: string
  title: string
  body: string
  candidates: readonly DbColumnDTO[]
  createLabel: string
  onPick: (columnId: string) => void
  onCreate: () => void
  testId: string
}): JSX.Element {
  const api = useDbApi()
  return (
    <Box data-testid={p.testId} sx={{ border: 1, borderColor: 'divider', borderStyle: 'dashed', borderRadius: 3 }}>
      <EmptyState
        compact
        icon={p.icon}
        title={p.title}
        description={p.body}
        action={
          api.canEdit ? (
            <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, justifyContent: 'center' }}>
              {p.candidates.map((c) => (
                <Button key={c.id} size="small" variant="outlined" onClick={() => p.onPick(c.id)}>
                  {c.name}
                </Button>
              ))}
              <Button size="small" variant={p.candidates.length === 0 ? 'contained' : 'text'} onClick={p.onCreate}>
                {p.createLabel}
              </Button>
            </Stack>
          ) : undefined
        }
      />
    </Box>
  )
}
