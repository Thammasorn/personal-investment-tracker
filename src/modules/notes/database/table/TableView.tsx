'use client'
/**
 * TABLE view (NOTE-17): a `role="grid"` of plain elements (one styled root, no MUI component per cell) with roving
 * focus. Horizontal (and long-table vertical) scroll stays inside the block; the header row is sticky; the lead column
 * (drag handle + checkbox) and the title column are pinned left. In-cell editing (click / Enter / type-to-replace) in a
 * popper over the cell; full keyboard (keyboard.ts); row checkboxes + Shift range + "ลบ" (immediate, undo toast from
 * the data layer); row drag by the ⠿ handle when the view has no sorts (Alt+↑/↓ too); header drag reorders columns for
 * the whole database (ColumnMenu has move left / right); widths 80–600 saved on pointer-up (arrow keys on the resize
 * handle too); "+ แถวใหม่" inherits the view's "is" filters; footer "N แถว" / "N จาก M แถว". LIVE cells are read-only.
 * Read-only: no editing, checkboxes, handles, menus or "+".
 */
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core'
import { horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import Add from '@mui/icons-material/Add'
import DeleteOutline from '@mui/icons-material/DeleteOutlined'
import DragIndicator from '@mui/icons-material/DragIndicator'
import OpenInFull from '@mui/icons-material/OpenInFull'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Popper from '@mui/material/Popper'
import {
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  memo,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { DB_LIMITS, isFilterComplete, liveConfig, liveConfigOf, rowValue, valuesFromFilters, visibleColumns } from '@/domain/note-db'
import type { DbCtx } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { CellDisplay, CellEditor, type EditorDone, PRIVATE_LIVE_FIELDS, TypeIcon } from '../cells'
import type { CellValue, DbColumnDTO, DbRowDTO } from '../contract'
import { useDbApi } from '../data/api'
import { previousId, sameDbId, stableDbKeys } from '../data/optimistic'
import { dndAccessibility, horizontalOnly, useDbSensors, verticalOnly } from '../dnd'
import { AddColumnMenu } from '../menus/AddColumnMenu'
import { ColumnMenu } from '../menus/ColumnMenu'
import { useRowMenu } from '../menus/RowMenu'
import { dbMessages } from '../messages'
import type { DatabaseViewProps } from '../views'
import { afterTab, type CellPos, isEditableType, tableKeyAction } from './keyboard'
import { useRowSelection } from './useRowSelection'

export interface TableViewProps extends DatabaseViewProps {
  /** The column menu's "กรอง": add a filter on this column (the toolbar opens its filter menu). */
  onFilterColumn: (columnId: string) => void
}

const TITLE_W = 260
const TITLE_W_NARROW = 180
const DEFAULT_W = 180
/** Editors that are typed into: Enter in the last row adds a row. */
const TEXT_EDITORS = new Set(['TITLE', 'TEXT', 'NUMBER', 'URL', 'DATE'])

interface Editing {
  rowId: string
  colId: string
  initialText?: string
}

interface ColMeta {
  col: DbColumnDTO
  editable: boolean
  /** A LIVE column revealing amounts (privacy mode blurs it). */
  private: boolean
}

const clampWidth = (w: number) => Math.max(DB_LIMITS.widthMin, Math.min(DB_LIMITS.widthMax, Math.round(w)))
/** The CSS variable on the grid that holds the width of the column at index `i`. */
const colVar = (i: number): string => `--dbt-col-${i}`
const colWidth = (i: number): string => `var(${colVar(i)})`

/** A callback with one identity for the component's lifetime that always runs the latest render's function. */
function useStable<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const ref = useRef(fn)
  useLayoutEffect(() => {
    ref.current = fn
  })
  return useCallback((...a: A) => ref.current(...a), [])
}

const HOVER = 'linear-gradient(var(--mui-palette-action-hover), var(--mui-palette-action-hover))'
const SELECTED = 'linear-gradient(var(--mui-palette-action-selected), var(--mui-palette-action-selected))'
const FOCUS_RING = 'inset 0 0 0 2px var(--mui-palette-primary-main)'

/** The whole grid's styles on one root (plain elements inside, state in data-* / aria-* attributes). */
function tableSx(narrow: boolean, lead: number, rowH: number) {
  const iconBtn = narrow ? 40 : 26
  return {
    '--dbt-lead': `${lead}px`,
    display: 'flex',
    flexDirection: 'column',
    gap: 0.5,
    minWidth: 0,
    fontSize: '0.875rem',
    '& .dbt-scroller': {
      position: 'relative',
      minWidth: 0,
      maxHeight: '70vh',
      overflow: 'auto',
      overscrollBehaviorX: 'contain',
      borderTop: 1,
      borderColor: 'divider',
      scrollbarWidth: 'thin',
    },
    '& .dbt-grid': { display: 'flex', flexDirection: 'column', minWidth: '100%', outline: 'none' },
    '& .dbt-row': {
      display: 'flex',
      alignItems: 'stretch',
      minHeight: rowH,
      borderBottom: 1,
      borderColor: 'divider',
      bgcolor: 'background.paper',
    },
    '& .dbt-body .dbt-row:hover, & .dbt-body .dbt-row:focus-within': { backgroundImage: HOVER },
    '& .dbt-row[aria-selected="true"]': { backgroundImage: SELECTED },
    '& .dbt-row[data-dragging]': { position: 'relative', zIndex: 3, opacity: 0.9, boxShadow: 6 },
    '& .dbt-header': { position: 'sticky', top: 0, zIndex: 4, color: 'text.secondary' },
    '& .dbt-lead': {
      position: narrow ? 'static' : 'sticky',
      left: 0,
      zIndex: 2,
      display: 'flex',
      flex: 'none',
      alignItems: 'center',
      justifyContent: 'flex-end',
      width: 'var(--dbt-lead)',
      px: narrow ? 0 : 0.5,
      background: 'inherit',
    },
    '& .dbt-cell, & .dbt-head': {
      position: 'relative',
      display: 'flex',
      flex: 'none',
      alignItems: 'center',
      gap: 0.5,
      minWidth: 0,
      borderRight: 1,
      borderColor: 'divider',
      outline: 'none',
    },
    '& .dbt-cell': { px: 1, py: 0.5, overflow: 'hidden', cursor: 'default' },
    '& .dbt-cell[data-editable]': { cursor: 'text' },
    '& .dbt-cell[data-type="CHECKBOX"]': { justifyContent: 'center', cursor: 'pointer' },
    '& .dbt-cell[data-type="NUMBER"], & .dbt-cell[data-type="LIVE"]': { justifyContent: 'flex-end' },
    '& .dbt-cell[data-active]': { boxShadow: FOCUS_RING },
    '& .dbt-cell:focus-visible': { boxShadow: FOCUS_RING },
    '& .dbt-title': { position: 'sticky', left: narrow ? 0 : 'var(--dbt-lead)', zIndex: 1, background: 'inherit' },
    '& .dbt-head.dbt-title': { zIndex: 3 },
    '& .dbt-titleText': { display: 'flex', alignItems: 'center', gap: 0.5, flex: 1, minWidth: 0, overflow: 'hidden', fontWeight: 500 },
    '& .dbt-rowActions': { display: narrow ? 'inline-flex' : 'none', flex: 'none', alignItems: 'center' },
    '& .dbt-row:hover .dbt-rowActions, & .dbt-title:focus-within .dbt-rowActions, & .dbt-title[data-active] .dbt-rowActions': {
      display: 'inline-flex',
    },
    '& .dbt-headButton': {
      display: 'flex',
      flex: 1,
      alignItems: 'center',
      gap: 0.75,
      minWidth: 0,
      minHeight: rowH,
      px: 1,
      border: 0,
      bgcolor: 'transparent',
      color: 'inherit',
      font: 'inherit',
      fontSize: '0.8rem',
      fontWeight: 600,
      textAlign: 'left',
      cursor: 'pointer',
      userSelect: 'none',
      WebkitTouchCallout: 'none',
      '&:hover': { bgcolor: 'action.hover' },
      '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 },
      '&:disabled': { cursor: 'default', '&:hover': { bgcolor: 'transparent' } },
    },
    '& .dbt-headIcon': { display: 'inline-flex', flex: 'none', fontSize: '1rem' },
    '& .dbt-headLabel': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    '& .dbt-resize': {
      position: 'absolute',
      top: 0,
      right: narrow ? -6 : -3,
      bottom: 0,
      zIndex: 2,
      width: narrow ? 12 : 6,
      p: 0,
      border: 0,
      bgcolor: 'transparent',
      cursor: 'col-resize',
      touchAction: 'none',
      '&:hover, &:focus-visible, &[data-active]': { bgcolor: 'primary.main' },
      '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: 1 },
    },
    '& .dbt-iconBtn': {
      display: 'inline-flex',
      flex: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      width: iconBtn,
      height: iconBtn,
      p: 0,
      border: 0,
      borderRadius: 1,
      bgcolor: 'transparent',
      color: 'text.secondary',
      fontSize: '1.05rem',
      cursor: 'pointer',
      '&:hover': { bgcolor: 'action.hover', color: 'text.primary' },
      '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 },
    },
    '& .dbt-handle': { cursor: 'grab', touchAction: 'none' },
    '& .dbt-handle:not([data-drag])': { cursor: 'pointer' },
    '& .dbt-selectWrap': { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: iconBtn, height: iconBtn, cursor: 'pointer' },
    '& .dbt-select': { width: 16, height: 16, m: 0, accentColor: 'var(--mui-palette-primary-main)', cursor: 'pointer' },
    ...(narrow
      ? {}
      : {
          '& .dbt-body .dbt-lead .dbt-handle, & .dbt-body .dbt-lead .dbt-selectWrap': { opacity: 0 },
          '& .dbt-row:hover .dbt-lead .dbt-handle, & .dbt-row:hover .dbt-lead .dbt-selectWrap, & .dbt-row:focus-within .dbt-lead .dbt-handle, & .dbt-row:focus-within .dbt-lead .dbt-selectWrap, & .dbt-lead .dbt-selectWrap[data-checked]':
            { opacity: 1 },
        }),
    '& .dbt-addColumn': { display: 'flex', flex: 'none', alignItems: 'center', px: 0.5 },
    '& .dbt-newRow': { display: 'flex', alignItems: 'center', minHeight: rowH, borderBottom: 1, borderColor: 'divider' },
    '& .dbt-newRowButton': {
      position: 'sticky',
      left: narrow ? 0 : 'var(--dbt-lead)',
      display: 'inline-flex',
      alignItems: 'center',
      minHeight: narrow ? 40 : 32,
      ml: narrow ? 0 : 'var(--dbt-lead)',
      px: 1.5,
      border: 0,
      borderRadius: 1,
      bgcolor: 'transparent',
      color: 'text.secondary',
      font: 'inherit',
      cursor: 'pointer',
      '&:hover': { bgcolor: 'action.hover', color: 'primary.main' },
      '&:focus-visible, &[data-active]': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 },
      '&:disabled': { cursor: 'default', opacity: 0.5 },
    },
    '& .dbt-empty': { py: 2, pr: 1, pl: narrow ? 1.5 : 'calc(var(--dbt-lead) + 12px)', color: 'text.secondary' },
  } as const
}

export function TableView(p: TableViewProps): JSX.Element {
  const api = useDbApi()
  const all = useT(dbMessages)
  const t = all.table
  const { view, rows, narrow } = p
  const db = api.db
  const canEdit = api.canEdit
  const cols = useMemo(() => visibleColumns(db.columns, view), [db.columns, view])
  const meta = useMemo<ColMeta[]>(
    () =>
      cols.map((col) => {
        const live = liveConfigOf(col)
        return { col, editable: canEdit && isEditableType(col.type), private: live !== null && PRIVATE_LIVE_FIELDS.has(live.field) }
      }),
    [cols, canEdit],
  )
  const live = useMemo(() => liveConfig(view.config, db.columns), [view.config, db.columns])
  const ctx = useMemo<DbCtx>(() => ({ today: api.today, instruments: api.instruments }), [api.today, api.instruments])
  const sorted = (live.sorts?.length ?? 0) > 0
  const filtered = (live.filters ?? []).some((f) => {
    const c = db.columns.find((x) => x.id === f.columnId)
    return c !== undefined && isFilterComplete(f, c)
  })
  const order = useMemo(() => rows.map((r) => r.id), [rows])
  const selection = useRowSelection(order)
  // a new row keeps its DOM (and focus) when its temp id becomes the server id
  const rowKey = stableDbKeys()

  // ── layout ──
  const lead = canEdit ? (narrow ? 80 : 56) : narrow ? 8 : 16
  const rowH = narrow ? 44 : 36
  const sx = useMemo(() => tableSx(narrow, lead, rowH), [narrow, lead, rowH])

  // ── widths: every cell reads its column's width from a CSS variable on the grid, so a resize drag rewrites one
  // variable per pointer move instead of re-rendering every row ──
  const [resizingCol, setResizingCol] = useState<string | null>(null)
  const widthOf = (c: DbColumnDTO): number => live.columnWidths?.[c.id] ?? (c.type === 'TITLE' ? (narrow ? TITLE_W_NARROW : TITLE_W) : DEFAULT_W)
  const addW = canEdit ? (narrow ? 48 : 40) : 0
  const totalWidth = lead + cols.reduce((sum, c) => sum + widthOf(c), 0) + addW
  const gridStyle = { width: totalWidth } as CSSProperties & Record<string, string | number>
  cols.forEach((c, i) => {
    gridStyle[colVar(i)] = `${widthOf(c)}px`
  })

  // ── focus / editing ──
  const [active, setActiveState] = useState<CellPos>({ row: 0, col: 0 })
  const [editing, setEditing] = useState<Editing | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)
  const setActive = (pos: CellPos) => {
    setActiveState(pos)
    setFocusTick((n) => n + 1)
  }
  const maxRow = canEdit ? rows.length : Math.max(0, rows.length - 1)
  const act = { row: Math.min(active.row, maxRow), col: Math.min(active.col, Math.max(0, cols.length - 1)) }

  useLayoutEffect(() => {
    if (focusTick === 0) return
    const sel = act.row >= rows.length ? '[data-cell="new"]' : `[data-cell="${act.row}:${act.col}"]`
    const el = gridRef.current?.querySelector<HTMLElement>(sel)
    if (el && document.activeElement !== el && !el.contains(document.activeElement)) el.focus({ preventScroll: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per explicit focus request only
  }, [focusTick])

  // a row created here (new row / Enter on the last row / Alt+↑↓): once it is in the view, focus (and edit) it —
  // adjusted during render: the create resolves before or after the optimistic rows arrive
  const [pending, setPending] = useState<{ rowId: string; edit: boolean; col?: number } | null>(null)
  if (pending) {
    const i = rows.findIndex((r) => sameDbId(r.id, pending.rowId))
    if (i >= 0) {
      const titleCol = Math.max(
        0,
        cols.findIndex((c) => c.type === 'TITLE'),
      )
      const col = pending.col ?? titleCol
      setPending(null)
      setActiveState({ row: i, col })
      setFocusTick((n) => n + 1)
      if (pending.edit && cols[titleCol]) setEditing({ rowId: rows[i]!.id, colId: cols[titleCol]!.id })
    }
  }

  const createRow = useCallback(() => {
    if (!canEdit || db.rows.length >= DB_LIMITS.rows) return
    const inherited = valuesFromFilters(live.filters ?? [], db.columns, ctx)
    void api
      .createRows([
        {
          ...(inherited.title !== undefined ? { title: inherited.title } : {}),
          ...(Object.keys(inherited.cells).length > 0 ? { cells: inherited.cells } : {}),
        },
      ])
      .then(([id]) => {
        if (id) setPending({ rowId: id, edit: true })
      })
  }, [api, canEdit, ctx, db.columns, db.rows.length, live.filters])

  const write = useCallback(
    (row: DbRowDTO, col: DbColumnDTO, v: CellValue | null) => {
      if (col.type === 'TITLE') api.updateRow(row.id, { title: typeof v === 'string' ? v : '' })
      else if (col.type !== 'LIVE') api.updateRow(row.id, { cells: { [col.id]: v } })
    },
    [api],
  )
  const toggle = (pos: CellPos) => {
    const row = rows[pos.row]
    const col = cols[pos.col]
    if (!row || !col || col.type !== 'CHECKBOX' || !canEdit) return
    write(row, col, rowValue(row, col) === true ? null : true)
  }
  const clear = (pos: CellPos) => {
    const row = rows[pos.row]
    const col = cols[pos.col]
    if (!row || !col || !canEdit) return
    if (col.type === 'TITLE') {
      if (row.title !== '') write(row, col, '')
    } else if (col.type !== 'LIVE' && rowValue(row, col) !== null) write(row, col, null)
  }
  const startEdit = (pos: CellPos, initialText?: string) => {
    const row = rows[pos.row]
    const col = cols[pos.col]
    if (!row || !col || !canEdit || !isEditableType(col.type)) return
    setActiveState(pos)
    setEditing({ rowId: row.id, colId: col.id, ...(initialText !== undefined ? { initialText } : {}) })
  }
  const deleteSelected = () => {
    const ids = [...selection.selected]
    if (ids.length === 0) return
    selection.clear()
    api.deleteRows(ids)
  }
  const rowDrag = canEdit && !sorted
  const moveRow = (index: number, delta: -1 | 1) => {
    const row = rows[index]
    const target = rows[index + delta]
    if (!rowDrag || !row || !target) return
    api.updateRow(row.id, { move: { afterRowId: delta < 0 ? previousId(db.rows, target.id) : target.id } }, all.undo.move)
    setPending({ rowId: row.id, edit: false, col: act.col })
  }

  // ── row context menu: right-click, the row handle's click, Shift+F10 / ContextMenu on a cell ──
  const rowMenu = useRowMenu({
    openRow: p.openRow,
    selection: selection.selected,
    onDeleted: () => selection.clear(),
    fallbackFocus: () => gridRef.current?.querySelector<HTMLElement>('[data-cell][tabindex="0"]') ?? null,
  })

  const onEditorDone = (pos: CellPos, colType: string, reason: EditorDone) => {
    setEditing(null)
    if (reason === 'blur') return
    if (reason === 'tab' || reason === 'shiftTab') {
      setActive(afterTab(pos, reason === 'shiftTab', rows.length, cols.length))
      return
    }
    if (reason === 'enter' && TEXT_EDITORS.has(colType) && pos.row === rows.length - 1 && !sorted) {
      createRow() // Enter after confirming in the last row → a new row, caret in its title
      return
    }
    setActive(pos)
  }

  const onGridKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return
    const a = tableKeyAction(e, {
      rowCount: rows.length,
      colCount: cols.length,
      hasNewRow: canEdit,
      canEdit,
      active: act,
      typeAt: (c) => cols[c]?.type ?? 'TEXT',
      hasSelection: selection.selected.size > 0,
      canMoveRows: rowDrag,
    })
    if (!a) return
    e.preventDefault()
    switch (a.kind) {
      case 'move':
        return setActive(a.to)
      case 'edit':
        return startEdit(act, a.initialText)
      case 'toggle':
        return toggle(act)
      case 'clear':
        return clear(act)
      case 'open': {
        const row = rows[act.row]
        if (row) p.openRow(row.id)
        return
      }
      case 'createRow':
        return createRow()
      case 'clearSelection':
        e.stopPropagation()
        return selection.clear()
      case 'deleteSelected':
        return deleteSelected()
      case 'moveRow':
        return moveRow(act.row, a.delta)
    }
  }

  // ── column header menus. The anchor is the header of the column id resolved at every positioning (MUI calls the
  // function), so it follows a re-mount when a new column's temp id becomes the server id; the menu closes when the
  // column disappears — only once it has been seen (a just-created column reaches the cache a moment later) ──
  const [menu, setMenu] = useState<{ colId: string; focusName: boolean; seen?: boolean } | null>(null)
  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null)
  const headRefs = useRef(new Map<string, HTMLElement>())
  const headerOf = useCallback((colId: string): HTMLElement | null => [...headRefs.current.entries()].find(([id, el]) => sameDbId(id, colId) && el.isConnected)?.[1] ?? null, [])
  const menuColumnPresent = menu !== null && db.columns.some((c) => sameDbId(c.id, menu.colId))
  if (menu && menuColumnPresent && !menu.seen) setMenu({ ...menu, seen: true })
  else if (menu && !menuColumnPresent && menu.seen) setMenu(null)
  const openMenu = (colId: string, focusName: boolean) => setMenu({ colId, focusName })

  // ── drag: columns (database order) and rows (manual order) ──
  const sensors = useDbSensors()
  const dragCols = cols.filter((c) => c.type !== 'TITLE')
  const onColumnDragEnd = ({ active: a, over }: DragEndEvent) => {
    if (!over || a.id === over.id) return
    const from = dragCols.findIndex((c) => c.id === a.id)
    const to = dragCols.findIndex((c) => c.id === over.id)
    if (from < 0 || to < 0) return
    const target = dragCols[to]!
    api.updateColumn(String(a.id), { afterColumnId: to < from ? previousId(db.columns, target.id) : target.id })
  }
  const onRowDragEnd = ({ active: a, over }: DragEndEvent) => {
    if (!over || a.id === over.id) return
    const from = rows.findIndex((r) => r.id === a.id)
    const to = rows.findIndex((r) => r.id === over.id)
    if (from < 0 || to < 0) return
    const target = rows[to]!
    api.updateRow(String(a.id), { move: { afterRowId: to < from ? previousId(db.rows, target.id) : target.id } }, all.undo.move, { toast: all.toasts.moved })
  }

  // ── resize: live width while dragging (CSS variable), one updateView on pointer-up ──
  const saveWidth = (colId: string, width: number) => {
    const w = clampWidth(width)
    if (live.columnWidths?.[colId] === w) return
    api.updateView(view.id, { config: { ...view.config, columnWidths: { ...(view.config.columnWidths ?? {}), [colId]: w } } }, all.undo.viewConfig)
  }
  const onResizeStart = (col: DbColumnDTO) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = widthOf(col)
    const startTotal = totalWidth
    const index = cols.indexOf(col)
    let last = startW
    setResizingCol(col.id)
    const move = (ev: PointerEvent) => {
      last = clampWidth(startW + ev.clientX - startX)
      const g = gridRef.current
      if (!g) return
      g.style.setProperty(colVar(index), `${last}px`)
      g.style.width = `${startTotal + last - startW}px`
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setResizingCol(null)
      if (last !== startW) saveWidth(col.id, last)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // one identity for the view's lifetime (each call reads the latest render): RowView is memoised, so moving the
  // active cell or editing re-renders only the rows whose own props changed
  const onSelect = useStable((rowId: string, range: boolean) => selection.toggle(rowId, range))
  const onCellClick = useStable((index: number, c: number, e: MouseEvent) => {
    const m = meta[c]
    if (!m) return
    if (m.col.type === 'CHECKBOX') {
      setActive({ row: index, col: c })
      toggle({ row: index, col: c })
    } else if (m.editable && !(e.target as HTMLElement).closest('a,button,input')) {
      startEdit({ row: index, col: c })
    } else setActive({ row: index, col: c })
  })
  const onCellFocus = useStable((index: number, c: number) => {
    if (act.row !== index || act.col !== c) setActiveState({ row: index, col: c })
  })
  const onOpen = useStable((rowId: string) => p.openRow(rowId))
  const onContextMenu = useStable((e: MouseEvent<HTMLElement>, rowId: string) => rowMenu.onContextMenu(e, rowId))
  const onHandleClick = useStable((el: HTMLElement, rowId: string) => rowMenu.openAt(el, rowId))
  const rowHandlers = useMemo<RowHandlers>(
    () => ({ select: onSelect, cellClick: onCellClick, cellFocus: onCellFocus, open: onOpen, contextMenu: onContextMenu, handleClick: onHandleClick }),
    [onSelect, onCellClick, onCellFocus, onOpen, onContextMenu, onHandleClick],
  )

  const nameOfCol = (id: string | number) => db.columns.find((c) => c.id === id)?.name ?? ''
  const nameOfRow = (id: string | number) => {
    const r = db.rows.find((x) => x.id === id)
    return r ? r.title || t.untitledRow : ''
  }

  // ── the open editor: a popper over its cell (outside the grid, so its keys never drive the grid) ──
  const editRow = editing ? rows.findIndex((r) => sameDbId(r.id, editing.rowId)) : -1
  const editCol = editing ? cols.findIndex((c) => sameDbId(c.id, editing.colId)) : -1
  const editRowDto = editRow >= 0 ? rows[editRow] : undefined
  const editColDto = editCol >= 0 ? cols[editCol] : undefined
  const editWide = editColDto !== undefined && !(['TITLE', 'TEXT', 'NUMBER', 'URL'] as string[]).includes(editColDto.type)

  return (
    <Box data-testid="db-table" sx={sx}>
      {selection.selected.size > 0 && canEdit ? (
        <Box
          role="status"
          sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 40, px: 1.5, borderRadius: 2, bgcolor: pastel.lavender.bg, color: pastel.lavender.fg, fontSize: '0.85rem' }}
        >
          <span>{t.selected(selection.selected.size)}</span>
          <Button size="small" color="inherit" startIcon={<DeleteOutline fontSize="small" />} onClick={deleteSelected} sx={{ ml: 'auto' }}>
            {t.deleteSelected}
          </Button>
        </Box>
      ) : null}
      <div className="dbt-scroller">
        <div
          ref={gridRef}
          role="grid"
          aria-label={t.label}
          aria-rowcount={rows.length + 1}
          aria-colcount={cols.length}
          aria-multiselectable={canEdit || undefined}
          className="dbt-grid"
          style={gridStyle}
          onKeyDown={(e) => {
            // only keys on a cell / "+ แถวใหม่" drive the grid (not the header buttons)
            if (editing || !(e.target instanceof HTMLElement) || !e.target.closest('[data-cell]')) return
            const rowId = e.target.closest<HTMLElement>('[data-row-id]')?.dataset.rowId
            if (rowId !== undefined && rowMenu.onKeyDown(e, rowId)) return
            onGridKey(e)
          }}
        >
          <div role="row" aria-rowindex={1} className="dbt-row dbt-header">
            <div className="dbt-lead" role="presentation">
              {canEdit && rows.length > 0 ? (
                <label className="dbt-selectWrap">
                  <input
                    type="checkbox"
                    className="dbt-select"
                    aria-label={t.selectAll}
                    checked={selection.allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = selection.someSelected
                    }}
                    onChange={(e) => selection.setAll(e.target.checked)}
                  />
                </label>
              ) : null}
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[horizontalOnly]} onDragEnd={onColumnDragEnd} accessibility={dndAccessibility(all.dnd, nameOfCol)}>
              <SortableContext items={dragCols.map((c) => c.id)} strategy={horizontalListSortingStrategy}>
                {cols.map((col, c) => (
                  <HeaderCell
                    key={col.id}
                    column={col}
                    colIndex={c}
                    width={colWidth(c)}
                    canEdit={canEdit}
                    resizing={resizingCol === col.id}
                    registerRef={(el) => {
                      if (el) headRefs.current.set(col.id, el)
                      else headRefs.current.delete(col.id)
                    }}
                    onOpenMenu={() => openMenu(col.id, false)}
                    onResizeStart={onResizeStart(col)}
                    onResizeKey={(delta) => saveWidth(col.id, widthOf(col) + delta)}
                  />
                ))}
              </SortableContext>
            </DndContext>
            {canEdit ? (
              <div className="dbt-addColumn">
                <button
                  type="button"
                  className="dbt-iconBtn"
                  aria-label={t.addColumn}
                  title={t.addColumn}
                  disabled={db.columns.length >= DB_LIMITS.columns}
                  onClick={(e) => setAddAnchor(e.currentTarget)}
                  data-testid="db-add-column"
                >
                  <Add fontSize="inherit" />
                </button>
              </div>
            ) : null}
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onRowDragEnd} accessibility={dndAccessibility(all.dnd, nameOfRow)}>
            <SortableContext items={order} strategy={verticalListSortingStrategy}>
              <div role="rowgroup" className="dbt-body">
                {rows.map((row, index) => (
                  <RowView
                    key={rowKey(row.id)}
                    row={row}
                    index={index}
                    meta={meta}
                    canEdit={canEdit}
                    rowDrag={rowDrag}
                    selected={selection.isSelected(row.id)}
                    active={act.row === index ? act.col : -1}
                    editingCol={editRow === index && editColDto ? editColDto.id : null}
                    on={rowHandlers}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
          {rows.length === 0 ? (
            <div className="dbt-empty" role="row">
              <span role="gridcell">{filtered ? t.noMatch : t.empty}</span>
            </div>
          ) : null}
          {canEdit ? (
            <div role="row" aria-rowindex={rows.length + 2} className="dbt-newRow">
              <button
                type="button"
                role="gridcell"
                data-cell="new"
                className="dbt-newRowButton"
                data-active={act.row === rows.length || undefined}
                tabIndex={act.row === rows.length || rows.length === 0 ? 0 : -1}
                disabled={db.rows.length >= DB_LIMITS.rows}
                onClick={() => {
                  setActiveState({ row: rows.length, col: 0 })
                  createRow()
                }}
                data-testid="db-new-row"
              >
                {t.newRow}
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <Box aria-live="polite" sx={{ display: 'flex', alignItems: 'center', minHeight: 28, px: 0.5, color: 'text.secondary', fontSize: '0.8rem' }} className="tnum">
        {filtered ? t.countOf(rows.length, p.allRows.length) : t.count(rows.length)}
      </Box>
      {editing && editRowDto && editColDto ? (
        <Popper
          open
          anchorEl={() => gridRef.current?.querySelector<HTMLElement>(`[data-cell="${editRow}:${editCol}"]`) ?? gridRef.current!}
          placement="bottom-start"
          modifiers={[{ name: 'offset', options: { offset: ({ reference }: { reference: { height: number } }) => [0, -reference.height] } }]}
          sx={{ zIndex: 'modal' }}
        >
          {/* keys stay in the editor: the grid and the block's Mod+Z never see them (the popper is a portal) */}
          <Box onKeyDown={(e) => e.stopPropagation()} sx={{ minWidth: Math.max(widthOf(editColDto), editWide ? 300 : 220), maxWidth: 'min(560px, calc(100vw - 16px))' }}>
            <CellEditor
              key={`${editing.rowId}:${editing.colId}`}
              column={editColDto}
              row={editRowDto}
              {...(editing.initialText !== undefined ? { initialText: editing.initialText } : {})}
              label={editColDto.name}
              today={api.today}
              onCommit={(v) => write(editRowDto, editColDto, v)}
              onDone={(reason) => onEditorDone({ row: editRow, col: editCol }, editColDto.type, reason)}
              {...(editColDto.type === 'SELECT' || editColDto.type === 'MULTI_SELECT' ? { createOption: (name: string) => api.addOption(editColDto.id, name) } : {})}
            />
          </Box>
        </Popper>
      ) : null}
      {menu ? (
        <ColumnMenu
          anchorEl={() => headerOf(menu.colId) ?? gridRef.current ?? document.body}
          columnId={menu.colId}
          view={view}
          focusName={menu.focusName}
          onClose={() => setMenu(null)}
          onFilter={p.onFilterColumn}
          onInserted={(id) => openMenu(id, true)}
        />
      ) : null}
      {rowMenu.menu}
      <AddColumnMenu anchorEl={addAnchor} onClose={() => setAddAnchor(null)} onCreated={(id) => openMenu(id, true)} />
    </Box>
  )
}

function HeaderCell(p: {
  column: DbColumnDTO
  colIndex: number
  /** A CSS width (the column-width variable). */
  width: string
  canEdit: boolean
  resizing: boolean
  registerRef: (el: HTMLElement | null) => void
  onOpenMenu: () => void
  onResizeStart: (e: ReactPointerEvent<HTMLButtonElement>) => void
  onResizeKey: (delta: number) => void
}): JSX.Element {
  const all = useT(dbMessages)
  const { column } = p
  const isTitle = column.type === 'TITLE'
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: column.id, disabled: !p.canEdit || isTitle })
  // pointer / touch drag on the header button (a click still opens the menu); the keyboard alternative is the column
  // menu's "move left / right", so the keyboard sensor's keys stay the button's
  const dragListeners = Object.fromEntries(Object.entries(listeners ?? {}).filter(([k]) => k !== 'onKeyDown'))
  const style: CSSProperties = {
    width: p.width,
    transform: CSS.Translate.toString(transform),
    transition,
    ...(isDragging ? { zIndex: 5, opacity: 0.85 } : {}),
  }
  const ref = (el: HTMLDivElement | null) => {
    setNodeRef(el)
    p.registerRef(el)
  }
  return (
    <div ref={ref} role="columnheader" aria-colindex={p.colIndex + 1} className={`dbt-head${isTitle ? ' dbt-title' : ''}`} style={style} data-col-id={column.id}>
      <button
        type="button"
        className="dbt-headButton"
        disabled={!p.canEdit}
        aria-haspopup={p.canEdit ? 'dialog' : undefined}
        aria-label={p.canEdit ? all.columnMenu.label(column.name) : undefined}
        title={isTitle || !p.canEdit ? all.types[column.type] : `${all.types[column.type]} · ${all.table.dragColumn}`}
        onClick={p.onOpenMenu}
        {...(p.canEdit && !isTitle ? dragListeners : {})}
      >
        <span className="dbt-headIcon">
          <TypeIcon type={column.type} />
        </span>
        <span className="dbt-headLabel">{column.name}</span>
      </button>
      {p.canEdit ? (
        <button
          type="button"
          className="dbt-resize"
          data-active={p.resizing || undefined}
          aria-label={`${all.table.resizeColumn} ${column.name}`}
          title={all.table.resizeColumn}
          onPointerDown={p.onResizeStart}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault()
              p.onResizeKey(-20)
            } else if (e.key === 'ArrowRight') {
              e.preventDefault()
              p.onResizeKey(20)
            }
          }}
        />
      ) : null}
    </div>
  )
}

/** Row callbacks (stable identities): each takes the row id / view index it acts on. */
interface RowHandlers {
  select: (rowId: string, range: boolean) => void
  cellClick: (index: number, col: number, e: MouseEvent) => void
  /** A cell got focus (Tab / click / programmatic): it becomes the active cell. */
  cellFocus: (index: number, col: number) => void
  open: (rowId: string) => void
  contextMenu: (e: MouseEvent<HTMLElement>, rowId: string) => void
  /** A click (not a drag) on the ⠿ handle opens the row menu under it. */
  handleClick: (el: HTMLElement, rowId: string) => void
}

interface RowViewProps {
  row: DbRowDTO
  index: number
  meta: ColMeta[]
  canEdit: boolean
  rowDrag: boolean
  selected: boolean
  /** The active column index on this row, -1 when the active cell is elsewhere. */
  active: number
  /** The column being edited on this row (its editor floats above the cell). */
  editingCol: string | null
  on: RowHandlers
}

/** Memoised: every prop is a primitive, a cached object or a stable callback (cell widths come from CSS variables). */
const RowView = memo(function RowView(p: RowViewProps): JSX.Element {
  const all = useT(dbMessages)
  const t = all.table
  const { row, on } = p
  const label = row.title || t.untitledRow
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id, disabled: !p.rowDrag })
  return (
    <div
      ref={setNodeRef}
      role="row"
      aria-rowindex={p.index + 2}
      aria-selected={p.canEdit ? p.selected : undefined}
      className="dbt-row"
      data-row-id={row.id}
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onContextMenu={(e) => on.contextMenu(e, row.id)}
    >
      <div className="dbt-lead" role="presentation">
        {p.canEdit ? (
          <>
            <button
              type="button"
              ref={setActivatorNodeRef}
              className="dbt-iconBtn dbt-handle"
              aria-label={`${t.dragRow} · ${label}`}
              title={t.dragRow}
              aria-haspopup="menu"
              data-drag={p.rowDrag || undefined}
              {...attributes}
              {...listeners}
              tabIndex={-1}
              onClick={(e) => on.handleClick(e.currentTarget, row.id)}
            >
              <DragIndicator fontSize="inherit" />
            </button>
            <label className="dbt-selectWrap" data-checked={p.selected || undefined}>
              <input
                type="checkbox"
                className="dbt-select"
                aria-label={`${t.selectRow} ${label}`}
                checked={p.selected}
                tabIndex={-1}
                onChange={() => undefined}
                onClick={(e) => on.select(row.id, e.shiftKey)}
              />
            </label>
          </>
        ) : null}
      </div>
      {p.meta.map((m, c) => {
        const col = m.col
        const isTitle = col.type === 'TITLE'
        const isEditing = p.editingCol !== null && sameDbId(p.editingCol, col.id)
        return (
          <div
            key={col.id}
            role="gridcell"
            aria-colindex={c + 1}
            tabIndex={p.active === c ? 0 : -1}
            className={`dbt-cell${isTitle ? ' dbt-title' : ''}`}
            style={{ width: colWidth(c) }}
            data-cell={`${p.index}:${c}`}
            data-type={col.type}
            data-active={p.active === c || undefined}
            data-editing={isEditing || undefined}
            data-editable={m.editable || undefined}
            data-private={m.private || undefined}
            aria-readonly={!m.editable || undefined}
            title={col.type === 'LIVE' ? all.live.readOnly : undefined}
            onClick={(e) => {
              if (!isEditing) on.cellClick(p.index, c, e)
            }}
            onFocus={(e) => {
              if (e.target === e.currentTarget) on.cellFocus(p.index, c)
            }}
          >
            {isTitle ? (
              <>
                <span className="dbt-titleText">
                  <CellDisplay column={col} row={row} />
                </span>
                <span className="dbt-rowActions">
                  <button
                    type="button"
                    className="dbt-iconBtn"
                    aria-label={`${t.openRow} ${label}`}
                    title={all.panel.label}
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation()
                      on.open(row.id)
                    }}
                    data-testid="db-open-row"
                  >
                    <OpenInFull fontSize="inherit" />
                  </button>
                </span>
              </>
            ) : (
              <CellDisplay column={col} row={row} layout="wrap" />
            )}
          </div>
        )
      })}
    </div>
  )
})
