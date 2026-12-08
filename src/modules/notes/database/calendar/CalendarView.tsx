'use client'
/**
 * CALENDAR view of a database (NOTE-17, ported from planner's CalendarView). A Monday-first month of the view's DATE
 * column (domain calendarMonth) with ‹ วันนี้ › navigation, today marked, Sat/Sun shaded, ≤ 3 cards a day then
 * "+N เพิ่มเติม" (the whole day in a popover), a "+" that creates a row on that day, and the collapsible
 * "ไม่มีวันที่ (N)" list. A DATE range is a bar across the days it covers (lanes: ./bars); drag the bar to move the
 * range (length kept), drag an edge to resize it, Alt+←/→ / Alt+Shift+←/→ by keyboard. Cards move by dnd-kit
 * (mouse, long-press touch, keyboard on the handle) onto a day / the no-date list, or by the card's ⋯ "ย้ายไปวันที่…".
 * Narrow blocks (< 600 px) get an agenda instead of the grid: the month's days that have rows, then the no-date list.
 */
import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  pointerWithin,
  rectIntersection,
  type UniqueIdentifier,
  useDraggable,
  useDroppable,
} from '@dnd-kit/core'
import AddRounded from '@mui/icons-material/AddRounded'
import ChevronLeft from '@mui/icons-material/ChevronLeft'
import ChevronRight from '@mui/icons-material/ChevronRight'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Popover from '@mui/material/Popover'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar'
import dayjs, { type Dayjs } from 'dayjs'
import {
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEventHandler,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type CalendarDay, calendarMonth, dateSpanOf, isDateRangeValue, liveConfig, rowValue, valuesFromFilters } from '@/domain/note-db'
import type { CellValue, DateRangeValue, ISODate } from '@/domain/note-db/types'
import type { Locale } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { pastel } from '@/theme/tokens'
import type { DbRowDTO, DbViewDTO } from '../contract'
import { useDbApi } from '../data/api'
import { sameDbId } from '../data/optimistic'
import { dndAccessibility, useDbSensors } from '../dnd'
import { CardOverlay, CardPropertyItems, CardShell, CheckItem, MenuHeading, MissingColumnState, QuickAddInput, useDbCtx } from '../kanban/card'
import { dbMessages } from '../messages'
import type { DatabaseViewMenuProps, DatabaseViewProps } from '../views'
import { CALENDAR_MAX_LANES, type BarSegment, weekBars } from './bars'
import {
  agendaDays,
  cardDragId,
  dayDropId,
  dragRange,
  dropValue,
  firstOfMonth,
  monthOf,
  movedDateValue,
  NO_DATE_ID,
  rangeKey,
  rowIdOfDrag,
  shiftMonth,
  splitVisible,
  type YearMonth,
} from './month'

const MAX_PER_DAY = 3
/** Height of a day's head (day number) and of one bar lane, px. */
const HEAD_PX = 30
const LANE_PX = 24
/** Pixels the pointer must travel before a press on a bar becomes a drag (a shorter press is a click). */
const DRAG_SLOP = 4

const intlLocale = (l: Locale) => (l === 'th' ? 'th-TH' : 'en-US')

/** "ธันวาคม 2569" / "December 2026". */
function monthTitle(m: YearMonth, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${firstOfMonth(m)}T00:00:00Z`),
  )
}

function spanText(r: DateRangeValue, locale: Locale): string {
  return r.start === r.end ? formatDate(r.start, locale, 'dayMonth') : `${formatDate(r.start, locale, 'dayMonth')} – ${formatDate(r.end, locale, 'dayMonth')}`
}

/** The day cell under a viewport point, skipping range bars (they overlay the days). */
function dayAt(x: number, y: number, root: HTMLElement | null): ISODate | null {
  if (!root || typeof document.elementsFromPoint !== 'function') return null
  for (const el of document.elementsFromPoint(x, y)) {
    if (!root.contains(el) || el.closest('[data-range-bar]')) continue
    const cell = el.closest<HTMLElement>('[data-day-cell][data-date]')
    if (cell) return cell.dataset.date ?? null
  }
  return null
}

/** Pointer: the day under the pointer; keyboard: the day the card overlaps most. */
const collision: CollisionDetection = (args) => (args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args))

interface CardCtx {
  view: DbViewDTO
  canEdit: boolean
  onOpen: (rowId: string) => void
  onMenu: (el: HTMLElement, rowId: string) => void
  menuRowId: string | null
}

export function CalendarView({ view, rows, openRow, narrow }: DatabaseViewProps): JSX.Element {
  const api = useDbApi()
  const all = useT(dbMessages)
  const t = all.calendar
  const locale = useLocale()
  const ctx = useDbCtx(api)
  const dndId = useId()
  const sensors = useDbSensors()
  const live = useMemo(() => liveConfig(view.config, api.db.columns), [view.config, api.db.columns])
  const col = live.dateColumnId === undefined ? undefined : api.db.columns.find((c) => c.id === live.dateColumnId && c.type === 'DATE')
  const [month, setMonth] = useState<YearMonth>(() => monthOf(api.today))
  const cal = useMemo(() => calendarMonth(month, rows, col?.id, live.sorts ?? [], api.db.columns, ctx), [month, rows, col?.id, live.sorts, api.db.columns, ctx])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [showNoDate, setShowNoDate] = useState(true)
  const [menu, setMenu] = useState<{ el: HTMLElement; rowId: string } | null>(null)
  const [picker, setPicker] = useState<{ el: HTMLElement; rowId: string } | null>(null)
  /** A bar being dragged: its live range (the layout follows it) until the pointer is released. */
  const [preview, setPreview] = useState<{ rowId: string; range: DateRangeValue } | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const refocus = useRef<string | null>(null)
  const bars = useMemo(() => {
    const ranges = cal.ranges.map((x) => (preview && x.row.id === preview.rowId ? { id: x.row.id, ...preview.range } : { id: x.row.id, start: x.start, end: x.end }))
    const list = weekBars(
      cal.weeks.map((w) => w[0]!.date),
      ranges,
      CALENDAR_MAX_LANES,
    )
    return new Map(list.map((w) => [w.week, w]))
  }, [cal, preview])
  useEffect(() => {
    // a keyboard move re-renders the bar in another cell: keep the focus on it
    const id = refocus.current
    if (!id) return
    refocus.current = null
    gridRef.current?.querySelector<HTMLElement>(`[data-range-bar][data-row-id="${CSS.escape(id)}"] [data-bar-main]`)?.focus()
  })

  if (!col) return <DateColumnPrompt view={view} />

  const rowById = new Map(rows.map((r) => [r.id, r]))
  const titleOf = (rowId: string) => rowById.get(rowId)?.title || all.table.untitledRow
  const startOfRow = (r: DbRowDTO) => dateSpanOf(rowValue(r, col))?.start ?? null
  const writeDate = (rowId: string, value: ISODate | DateRangeValue | null) =>
    api.updateRow(rowId, { cells: { [col.id]: value } }, undefined, { toast: all.toasts.moved })
  /** Moves a row to start on `to` (a range keeps its length) or clears its date (null). */
  const setDate = (rowId: string, to: ISODate | null) => {
    const r = rowById.get(rowId)
    writeDate(rowId, movedDateValue(r ? rowValue(r, col) : null, to))
  }
  const create = (date: ISODate, title: string) => {
    const inherited = valuesFromFilters(live.filters ?? [], api.db.columns, ctx)
    const cells: Record<string, CellValue> = { ...inherited.cells, [col.id]: date }
    void api.createRows([{ title, cells }])
  }
  const nameOf = (id: UniqueIdentifier) => {
    const sid = String(id)
    const rowId = rowIdOfDrag(sid)
    if (rowId !== null) return titleOf(rowId)
    if (sid.startsWith('d|')) return formatDate(sid.slice(2), locale, 'long')
    return t.noDate(cal.noDate.length)
  }
  const onDragStart = (e: DragStartEvent) => setActiveId(rowIdOfDrag(String(e.active.id)))
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    const rowId = rowIdOfDrag(String(e.active.id))
    const r = rowId === null ? undefined : rowById.get(rowId)
    if (!r || !e.over) return
    const v = dropValue(String(e.over.id), startOfRow(r))
    if (v) setDate(r.id, v.value)
  }
  const activeRow = activeId ? rowById.get(activeId) : undefined
  const cardCtx: CardCtx = { view, canEdit: api.canEdit, onOpen: openRow, onMenu: (el, rowId) => setMenu({ el, rowId }), menuRowId: menu?.rowId ?? null }
  const canDrag = api.canEdit && !narrow
  const title = monthTitle(month, locale)
  const menuRow = menu ? rowById.get(menu.rowId) : undefined
  const pickerRow = picker ? rowById.get(picker.rowId) : undefined
  const pickerValue = pickerRow ? startOfRow(pickerRow) : null

  const header = (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
      <Typography component="h3" sx={{ fontSize: '1rem', fontWeight: 700, flex: 1, minWidth: 0 }} aria-live="polite">
        {title}
      </Typography>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.25 }}>
        <IconButton size="small" aria-label={t.prev} onClick={() => setMonth((m) => shiftMonth(m, -1))}>
          <ChevronLeft fontSize="small" />
        </IconButton>
        <Button size="small" color="inherit" variant="outlined" onClick={() => setMonth(monthOf(api.today))} sx={{ minWidth: 0, px: 1.5, borderColor: 'divider', borderRadius: 999 }}>
          {t.today}
        </Button>
        <IconButton size="small" aria-label={t.next} onClick={() => setMonth((m) => shiftMonth(m, 1))}>
          <ChevronRight fontSize="small" />
        </IconButton>
      </Stack>
    </Stack>
  )

  const noDate = <NoDateList rows={cal.noDate} open={showNoDate} onToggle={() => setShowNoDate((v) => !v)} canDrag={canDrag} cardCtx={cardCtx} />

  return (
    <Box data-testid="db-calendar" data-narrow={narrow || undefined}>
      {header}
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={collision}
        accessibility={dndAccessibility(all.dnd, nameOf)}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        {narrow ? (
          <Agenda days={agendaDays(cal.weeks, api.today)} dateColumnId={col.id} today={api.today} title={title} cardCtx={cardCtx} onCreate={create} locale={locale} />
        ) : (
          <Box ref={gridRef} role="group" aria-label={t.gridLabel(title)} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden', bgcolor: 'background.paper' }}>
            <Box aria-hidden="true" sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', borderBottom: 1, borderColor: 'divider', bgcolor: pastel.grey.bg }}>
              {t.weekdays.map((w, i) => (
                <Typography key={w} variant="caption" title={t.weekdaysLong[i]} sx={{ px: 1.25, py: 0.75, fontWeight: 600, color: i >= 5 ? 'text.disabled' : 'text.secondary' }}>
                  {w}
                </Typography>
              ))}
            </Box>
            {cal.weeks.map((week, wi) => {
              const wb = bars.get(week[0]!.date)
              const lanes = wb?.lanes ?? 0
              return (
                <Box
                  key={week[0]!.date}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                    borderBottom: wi < cal.weeks.length - 1 ? 1 : 0,
                    borderColor: 'divider',
                  }}
                >
                  {week.map((d, i) => (
                    <DayCell
                      key={d.date}
                      col={i}
                      date={d.date}
                      rows={d.rows}
                      rangeRows={d.rangeRows}
                      overflow={wb?.overflow.get(d.date)?.length ?? 0}
                      lanes={lanes}
                      inMonth={d.inMonth}
                      today={d.date === api.today}
                      canDrag={canDrag}
                      cardCtx={cardCtx}
                      onCreate={create}
                      locale={locale}
                    />
                  ))}
                  {(wb?.segments ?? []).map((seg) => {
                    const r = rowById.get(seg.id)
                    const range = preview && preview.rowId === seg.id ? preview.range : (cal.ranges.find((x) => x.row.id === seg.id) ?? null)
                    if (!r || !range) return null
                    return (
                      <RangeBar
                        key={seg.id}
                        seg={seg}
                        row={r}
                        range={{ start: range.start, end: range.end }}
                        canEdit={api.canEdit}
                        canDrag={canDrag}
                        gridRef={gridRef}
                        locale={locale}
                        onOpen={openRow}
                        onPreview={(range2) => setPreview(range2 ? { rowId: seg.id, range: range2 } : null)}
                        onCommit={(next, keyboard) => {
                          if (keyboard) refocus.current = seg.id
                          writeDate(seg.id, next)
                        }}
                      />
                    )
                  })}
                </Box>
              )
            })}
          </Box>
        )}
        {noDate}
        <DragOverlay>{activeRow ? <CardOverlay row={activeRow} view={view} /> : null}</DragOverlay>
      </DndContext>
      <Menu
        anchorEl={menu?.el ?? null}
        open={menu !== null && menuRow !== undefined && menu.el.isConnected}
        onClose={() => setMenu(null)}
        slotProps={{ list: { dense: true, 'aria-label': menuRow ? t.cardMenu(titleOf(menuRow.id)) : undefined } }}
      >
        <MenuItem
          onClick={() => {
            setMenu(null)
            if (menu) openRow(menu.rowId)
          }}
        >
          {all.rowMenu.open}
        </MenuItem>
        {api.canEdit ? (
          <MenuItem
            onClick={() => {
              setMenu(null)
              if (menu) setPicker(menu)
            }}
          >
            {t.moveTo}
          </MenuItem>
        ) : null}
        {api.canEdit && menuRow && startOfRow(menuRow) !== null ? (
          <MenuItem
            onClick={() => {
              setMenu(null)
              if (menu) setDate(menu.rowId, null)
            }}
          >
            {t.clearDate}
          </MenuItem>
        ) : null}
        {api.canEdit ? <Divider /> : null}
        {api.canEdit ? (
          <MenuItem
            onClick={() => {
              setMenu(null)
              if (menu) api.duplicateRow(menu.rowId)
            }}
          >
            {all.rowMenu.duplicate}
          </MenuItem>
        ) : null}
        {api.canEdit ? (
          <MenuItem
            onClick={() => {
              setMenu(null)
              if (menu) api.deleteRows([menu.rowId])
            }}
            sx={{ color: pastel.coral.fg }}
          >
            {all.rowMenu.delete}
          </MenuItem>
        ) : null}
      </Menu>
      <Popover
        open={picker !== null && picker.el.isConnected}
        anchorEl={picker?.el ?? null}
        onClose={() => setPicker(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': t.moveTo } }}
      >
        <DateCalendar
          value={pickerValue ? dayjs(pickerValue) : null}
          onChange={(d: Dayjs | null) => {
            const p = picker
            setPicker(null)
            if (!p || !d || !d.isValid()) return
            const iso = d.format('YYYY-MM-DD')
            if (iso !== pickerValue) setDate(p.rowId, iso)
          }}
        />
      </Popover>
    </Box>
  )
}

/** A card of the calendar; only `canDrag` cards register with dnd-kit (a row's copy in the "+N" popover / agenda must
 *  not take over the draggable id of its card in the grid). */
function CalendarCard(p: CardCtx & { row: DbRowDTO; canDrag: boolean }): JSX.Element {
  return p.canDrag ? <DraggableCalendarCard {...p} /> : <StaticCalendarCard {...p} />
}

function useCardLabels(row: DbRowDTO) {
  const all = useT(dbMessages)
  const title = row.title || all.table.untitledRow
  return { t: all.calendar, title }
}

function StaticCalendarCard(p: CardCtx & { row: DbRowDTO }): JSX.Element {
  const { t, title } = useCardLabels(p.row)
  return (
    <CardShell
      row={p.row}
      view={p.view}
      compact
      openLabel={t.openCard(title)}
      onOpen={p.onOpen}
      {...(p.canEdit ? { menuLabel: t.cardMenu(title), menuOpen: p.menuRowId === p.row.id, onMenu: (el: HTMLElement) => p.onMenu(el, p.row.id) } : {})}
    />
  )
}

function DraggableCalendarCard(p: CardCtx & { row: DbRowDTO }): JSX.Element {
  const { t, title } = useCardLabels(p.row)
  const { row } = p
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({ id: cardDragId(row.id) })
  const onPointerDown = listeners?.onPointerDown as ((e: ReactPointerEvent) => void) | undefined
  return (
    <CardShell
      row={row}
      view={p.view}
      compact
      openLabel={t.openCard(title)}
      onOpen={p.onOpen}
      dragging={isDragging}
      setRoot={setNodeRef}
      rootProps={{
        // mouse / pen drag anywhere on the card; touch only via the long-press touch sensor (a swipe scrolls)
        onPointerDown: (e) => {
          if (e.pointerType !== 'touch') onPointerDown?.(e)
        },
        onTouchStart: listeners?.onTouchStart as TouchEventHandler<HTMLDivElement> | undefined,
      }}
      menuLabel={t.cardMenu(title)}
      menuOpen={p.menuRowId === row.id}
      onMenu={(el) => p.onMenu(el, row.id)}
      handle={{ label: t.dragCard, setNode: setActivatorNodeRef, props: { ...attributes, ...listeners } }}
    />
  )
}

function DayCell(p: {
  col: number
  date: ISODate
  rows: DbRowDTO[]
  rangeRows: DbRowDTO[]
  /** Ranges covering this day that did not fit the week's lanes. */
  overflow: number
  /** Bar lanes used in this week row: the space kept above the cards. */
  lanes: number
  inMonth: boolean
  today: boolean
  canDrag: boolean
  cardCtx: CardCtx
  onCreate: (date: ISODate, title: string) => void
  locale: Locale
}): JSX.Element {
  const t = useT(dbMessages).calendar
  const { setNodeRef, isOver } = useDroppable({ id: dayDropId(p.date), disabled: !p.canDrag })
  const [adding, setAdding] = useState(false)
  const [more, setMore] = useState<HTMLElement | null>(null)
  const weekend = p.col >= 5
  const { shown, more: rest } = splitVisible(p.rows, MAX_PER_DAY)
  const hidden = rest + p.overflow
  const total = p.rows.length + p.rangeRows.length
  const longDate = formatDate(p.date, p.locale, 'long')
  const addLabel = t.addOnDay(formatDate(p.date, p.locale, 'dayMonth'))
  return (
    <Box
      ref={setNodeRef}
      data-day-cell=""
      data-date={p.date}
      data-today={p.today || undefined}
      aria-label={t.dayLabel(longDate, total)}
      role="group"
      sx={{
        gridRow: 1,
        gridColumn: p.col + 1,
        minWidth: 0,
        minHeight: 112,
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
        p: 0.5,
        pb: 0.75,
        borderLeft: p.col > 0 ? 1 : 0,
        borderColor: 'divider',
        bgcolor: isOver ? pastel.lavender.bg : weekend ? pastel.grey.bg : 'transparent',
        transition: 'background-color 120ms',
        '@media (hover: hover)': {
          '& [data-day-add]': { opacity: 0 },
          '&:hover [data-day-add], & [data-day-add]:focus-visible': { opacity: 1 },
        },
      }}
    >
      <Stack direction="row" sx={{ alignItems: 'center', height: HEAD_PX - 4, flex: 'none', gap: 0.5 }}>
        <Box
          component="span"
          className="tnum"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: 24,
            height: 24,
            px: 0.5,
            borderRadius: 999,
            fontSize: '0.8rem',
            fontWeight: p.today ? 700 : 500,
            color: p.today ? pastel.lavender.fg : p.inMonth ? 'text.primary' : 'text.disabled',
            bgcolor: p.today ? pastel.lavender.bg : 'transparent',
            outline: p.today ? `1.5px solid ${pastel.lavender.main}` : 'none',
          }}
        >
          {Number(p.date.slice(8, 10))}
        </Box>
        {p.today ? (
          <Typography variant="caption" sx={{ color: pastel.lavender.fg, fontWeight: 600, display: { xs: 'none', lg: 'inline' } }}>
            {t.today}
          </Typography>
        ) : null}
        <Box sx={{ flex: 1 }} />
        {p.cardCtx.canEdit && !adding ? (
          <IconButton data-day-add="" size="small" aria-label={addLabel} title={addLabel} onClick={() => setAdding(true)} sx={{ p: 0.25, color: 'text.secondary' }}>
            <AddRounded sx={{ fontSize: 16 }} />
          </IconButton>
        ) : null}
      </Stack>
      {p.lanes > 0 ? <Box aria-hidden="true" sx={{ flex: 'none', height: p.lanes * LANE_PX - 4 }} /> : null}
      {shown.map((r) => (
        <CalendarCard key={r.id} row={r} canDrag={p.canDrag} {...p.cardCtx} />
      ))}
      {hidden > 0 ? (
        <ButtonBase
          onClick={(e) => setMore(e.currentTarget)}
          sx={{ alignSelf: 'flex-start', px: 0.75, py: 0.25, borderRadius: 1, fontSize: '0.75rem', fontWeight: 600, color: 'text.secondary', '&:hover': { bgcolor: 'action.hover' } }}
        >
          {t.more(hidden)}
        </ButtonBase>
      ) : null}
      {adding ? <QuickAddInput label={addLabel} placeholder={t.addPlaceholder} onSubmit={(title) => p.onCreate(p.date, title)} onClose={() => setAdding(false)} /> : null}
      <Popover
        open={more !== null}
        anchorEl={more}
        onClose={() => setMore(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': longDate, sx: { p: 1.25, width: 280, maxHeight: 420 } } }}
      >
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
          {longDate}
        </Typography>
        <Stack sx={{ gap: 0.75 }}>
          {[...p.rangeRows, ...p.rows].map((r) => (
            <CalendarCard key={r.id} row={r} canDrag={false} {...p.cardCtx} />
          ))}
        </Stack>
      </Popover>
    </Box>
  )
}

/**
 * One week-row segment of a range bar: the row title over the covered days, ◂/▸ when it goes on in the previous /
 * next row. Press-and-drag the bar = move the whole range; drag an edge = resize; click = open the row;
 * Alt+←/→ / Alt+Shift+←/→ on the focused bar = move / change the end.
 */
function RangeBar(p: {
  seg: BarSegment
  row: DbRowDTO
  range: DateRangeValue
  canEdit: boolean
  canDrag: boolean
  gridRef: { current: HTMLDivElement | null }
  locale: Locale
  onOpen: (rowId: string) => void
  onPreview: (range: DateRangeValue | null) => void
  onCommit: (range: DateRangeValue, keyboard: boolean) => void
}): JSX.Element {
  const all = useT(dbMessages)
  const t = all.calendar
  const suppressClick = useRef(false)
  const { row, range, seg } = p
  const title = row.title || all.table.untitledRow
  const span = spanText(range, p.locale)

  const begin = (mode: 'move' | 'start' | 'end') => (e: ReactPointerEvent<HTMLElement>) => {
    if (!p.canDrag || e.button !== 0) return
    e.stopPropagation()
    // no compatibility mousedown: the block lives inside the page editor (native block drag / text selection)
    e.preventDefault()
    const grab = dayAt(e.clientX, e.clientY, p.gridRef.current) ?? range.start
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    let last: DateRangeValue = range
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_SLOP) return
      moved = true
      const over = dayAt(ev.clientX, ev.clientY, p.gridRef.current)
      if (!over) return
      const next = dragRange(mode, range, grab, over)
      if (next.start !== last.start || next.end !== last.end) {
        last = next
        p.onPreview(next)
      }
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      p.onPreview(null)
      if (!moved) return
      suppressClick.current = true
      if (last.start !== range.start || last.end !== range.end) p.onCommit(last, false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!p.canEdit) return
    const next = rangeKey(e, range)
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    p.onCommit(next, true)
  }

  const edgeSx = {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 8,
    cursor: 'ew-resize',
    zIndex: 1,
    touchAction: 'none',
  } as const

  return (
    <Box
      data-range-bar=""
      data-testid="db-range-bar"
      data-row-id={row.id}
      data-start={range.start}
      data-end={range.end}
      onDragStart={(e) => e.preventDefault()}
      sx={{
        gridRow: 1,
        gridColumn: `${seg.startCol + 1} / ${seg.endCol + 2}`,
        alignSelf: 'start',
        position: 'relative',
        zIndex: 1,
        mt: `${HEAD_PX + 1 + seg.lane * LANE_PX}px`,
        mx: 0.5,
        ml: seg.continuesLeft ? 0 : 0.5,
        mr: seg.continuesRight ? 0 : 0.5,
        height: LANE_PX - 4,
        minWidth: 0,
      }}
    >
      {p.canDrag && !seg.continuesLeft ? <Box component="span" role="presentation" title={t.resizeStart(title)} onPointerDown={begin('start')} sx={{ ...edgeSx, left: 0 }} /> : null}
      <ButtonBase
        data-bar-main=""
        aria-label={t.openBar(title, span)}
        aria-keyshortcuts={p.canEdit ? 'Alt+ArrowLeft Alt+ArrowRight Alt+Shift+ArrowLeft Alt+Shift+ArrowRight' : undefined}
        title={p.canEdit ? `${span} · ${t.barKeysHint}` : span}
        onPointerDown={begin('move')}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false
            return
          }
          p.onOpen(row.id)
        }}
        onKeyDown={onKeyDown}
        sx={{
          width: '100%',
          height: '100%',
          justifyContent: 'flex-start',
          gap: 0.5,
          px: 1,
          fontSize: '0.75rem',
          fontWeight: 600,
          color: pastel.lavender.fg,
          bgcolor: pastel.lavender.bg,
          borderLeft: seg.continuesLeft ? 0 : 3,
          borderColor: pastel.lavender.main,
          borderTopLeftRadius: seg.continuesLeft ? 0 : 6,
          borderBottomLeftRadius: seg.continuesLeft ? 0 : 6,
          borderTopRightRadius: seg.continuesRight ? 0 : 6,
          borderBottomRightRadius: seg.continuesRight ? 0 : 6,
          cursor: p.canDrag ? 'grab' : 'pointer',
          touchAction: p.canDrag ? 'none' : 'auto',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          '&:hover': { filter: 'brightness(0.97)' },
          '&.Mui-focusVisible': { outline: 2, outlineColor: 'primary.main' },
        }}
      >
        {seg.continuesLeft ? <span aria-hidden="true">◂</span> : null}
        <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {title}
        </Box>
        {seg.continuesRight ? (
          <Box component="span" aria-hidden="true" sx={{ ml: 'auto' }}>
            ▸
          </Box>
        ) : null}
      </ButtonBase>
      {p.canDrag && !seg.continuesRight ? <Box component="span" role="presentation" title={t.resizeEnd(title)} onPointerDown={begin('end')} sx={{ ...edgeSx, right: 0 }} /> : null}
    </Box>
  )
}

/** Phones: the month as a list of days that have rows (today always shown), each with its cards and a "+". */
function Agenda(p: {
  days: CalendarDay<DbRowDTO>[]
  dateColumnId: string
  today: ISODate
  title: string
  cardCtx: CardCtx
  onCreate: (date: ISODate, title: string) => void
  locale: Locale
}): JSX.Element {
  const t = useT(dbMessages).calendar
  const [adding, setAdding] = useState<ISODate | null>(null)
  return (
    <Stack component="ul" data-testid="db-calendar-days" aria-label={t.gridLabel(p.title)} sx={{ listStyle: 'none', m: 0, p: 0, gap: 1.5 }}>
      {p.days.map((d) => {
        const isToday = d.date === p.today
        const longDate = formatDate(d.date, p.locale, 'long')
        const addLabel = t.addOnDay(formatDate(d.date, p.locale, 'dayMonth'))
        const items = [...d.rangeRows, ...d.rows]
        return (
          <Box component="li" key={d.date} data-date={d.date}>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 0.75 }}>
              <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: isToday ? pastel.lavender.fg : 'text.primary', flex: 1, minWidth: 0 }}>
                {longDate}
              </Typography>
              {isToday ? (
                <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, bgcolor: pastel.lavender.bg, color: pastel.lavender.fg }}>
                  {t.today}
                </Box>
              ) : null}
              {p.cardCtx.canEdit ? (
                <IconButton aria-label={addLabel} onClick={() => setAdding(d.date)} sx={{ color: 'text.secondary' }}>
                  <AddRounded fontSize="small" />
                </IconButton>
              ) : null}
            </Stack>
            <Stack sx={{ gap: 0.75, pl: 1, borderLeft: 3, borderColor: isToday ? pastel.lavender.main : 'divider' }}>
              {items.map((r) => (
                <Box key={r.id}>
                  <RangeHint row={r} locale={p.locale} columnId={p.dateColumnId} />
                  <CalendarCard row={r} canDrag={false} {...p.cardCtx} />
                </Box>
              ))}
              {adding === d.date ? (
                <QuickAddInput label={addLabel} placeholder={t.addPlaceholder} onSubmit={(title) => p.onCreate(d.date, title)} onClose={() => setAdding(null)} />
              ) : null}
              {items.length === 0 && adding !== d.date ? (
                <Typography variant="caption" sx={{ color: 'text.secondary', py: 0.5 }}>
                  {isToday ? t.todayEmpty : t.agendaEmpty}
                </Typography>
              ) : null}
            </Stack>
          </Box>
        )
      })}
      {p.days.length === 0 ? (
        <Typography component="li" variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', py: 3 }}>
          {t.monthEmpty}
        </Typography>
      ) : null}
    </Stack>
  )
}

/** Agenda: the span of a range card ("3 ธ.ค. – 7 ธ.ค."), above the card. */
function RangeHint({ row, columnId, locale }: { row: DbRowDTO; columnId: string; locale: Locale }): JSX.Element | null {
  const v = row.cells[columnId]
  if (!isDateRangeValue(v)) return null
  return (
    <Typography variant="caption" className="tnum" sx={{ display: 'block', color: pastel.lavender.fg, fontWeight: 600, mb: 0.25 }}>
      {spanText(v, locale)}
    </Typography>
  )
}

function NoDateList(p: { rows: DbRowDTO[]; open: boolean; onToggle: () => void; canDrag: boolean; cardCtx: CardCtx }): JSX.Element {
  const t = useT(dbMessages).calendar
  const { setNodeRef, isOver } = useDroppable({ id: NO_DATE_ID, disabled: !p.canDrag })
  return (
    <Box
      component="section"
      ref={setNodeRef}
      data-testid="db-calendar-nodate"
      sx={{
        mt: 1.5,
        p: 1,
        borderRadius: 3,
        bgcolor: isOver ? pastel.lavender.bg : pastel.grey.bg,
        outline: isOver ? `2px dashed ${pastel.lavender.main}` : '2px dashed transparent',
        outlineOffset: -2,
        transition: 'background-color 120ms',
      }}
    >
      <ButtonBase
        aria-expanded={p.open}
        onClick={p.onToggle}
        sx={{ gap: 0.5, px: 0.5, py: 0.5, minHeight: 36, borderRadius: 1, fontSize: '0.85rem', fontWeight: 600, color: 'text.secondary' }}
      >
        {p.open ? <ExpandLess fontSize="small" aria-hidden="true" /> : <ExpandMore fontSize="small" aria-hidden="true" />}
        {t.noDate(p.rows.length)}
      </ButtonBase>
      {p.open ? (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 0.75, mt: 0.75 }}>
          {p.rows.map((r) => (
            <CalendarCard key={r.id} row={r} canDrag={p.canDrag} {...p.cardCtx} />
          ))}
          {p.rows.length === 0 ? (
            <Typography variant="caption" sx={{ color: 'text.secondary', px: 0.5, py: 1 }}>
              {p.canDrag ? t.noDateDrop : t.noDateEmpty}
            </Typography>
          ) : null}
        </Box>
      ) : null}
    </Box>
  )
}

/** Creates a "วันที่" DATE column and uses it for the view. */
function useCreateDateColumn(view: DbViewDTO): () => void {
  const api = useDbApi()
  const t = useT(dbMessages).calendar
  return () => {
    void api.createColumn('DATE', { name: t.dateColumnName }).then((id) => {
      if (id !== '') api.updateView(view.id, { config: { ...view.config, dateColumnId: id } })
    })
  }
}

/** No (live) DATE column for the view (deleted / never chosen): pick one, or create "วันที่". */
function DateColumnPrompt({ view }: { view: DbViewDTO }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).calendar
  const createDate = useCreateDateColumn(view)
  return (
    <MissingColumnState
      testId="db-calendar-pick"
      icon="📅"
      title={t.noDateColumn}
      body={t.noDateColumnBody}
      candidates={api.db.columns.filter((c) => c.type === 'DATE')}
      createLabel={t.createDateColumn}
      onPick={(id) => api.updateView(view.id, { config: { ...view.config, dateColumnId: id } })}
      onCreate={createDate}
    />
  )
}

/** The calendar part of the view ⋯ menu: คอลัมน์วันที่ (radio over DATE columns), ข้อมูลบนการ์ด. */
export function CalendarMenuItems({ view, close }: DatabaseViewMenuProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).calendar
  const createDate = useCreateDateColumn(view)
  const dates = api.db.columns.filter((c) => c.type === 'DATE')
  const current = view.config.dateColumnId
  return (
    <>
      <MenuHeading>{t.pickDateColumn}</MenuHeading>
      {dates.map((c) => (
        <CheckItem
          key={c.id}
          role="menuitemradio"
          on={current !== undefined && sameDbId(current, c.id)}
          onClick={() => api.updateView(view.id, { config: { ...view.config, dateColumnId: c.id } })}
        >
          {c.name}
        </CheckItem>
      ))}
      {dates.length === 0 && api.canEdit ? (
        <MenuItem
          dense
          onClick={() => {
            close()
            createDate()
          }}
        >
          <ListItemIcon>
            <AddRounded fontSize="small" aria-hidden="true" />
          </ListItemIcon>
          <ListItemText>{t.createDateColumn}</ListItemText>
        </MenuItem>
      ) : null}
      <Divider />
      <CardPropertyItems view={view} />
    </>
  )
}
