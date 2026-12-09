'use client'
/**
 * KANBAN view of a database (NOTE-17, ported from planner's KanbanView). Groups by the view's SELECT / CHECKBOX column
 * (domain groupRows: "ไม่มีค่า" then the options in order / ยังไม่ติ๊ก, ติ๊กแล้ว) with a count per group. Cards: title +
 * 📄 + the view's card properties; tap → the row panel. Moving a card — dnd-kit pointer, long-press touch or keyboard
 * on the handle, or the card's ⋯ "ย้ายไปกลุ่ม" — writes the group value (domain dropOnGroup) and, when the view has no
 * sorts, the position, in ONE updateRow (8 s undo toast). "+ เพิ่ม" per group creates a row with the group's value
 * (and the view's "equals" filter values) and stays open for the next card; "+ เพิ่มกลุ่ม" (SELECT) adds an option.
 * The board scrolls sideways inside the block; columns are ~260 px.
 */
import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  type UniqueIdentifier,
  useDroppable,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import AddOutlined from '@mui/icons-material/AddOutlined'
import CheckOutlined from '@mui/icons-material/CheckOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Typography from '@mui/material/Typography'
import { type JSX, type PointerEvent, type TouchEventHandler, useId, useMemo, useState } from 'react'
import {
  type DbGroup,
  type GroupKey,
  GROUPABLE_TYPES,
  groupKeyId,
  groupRows,
  liveConfig,
  optionsOf,
  valuesFromFilters,
} from '@/domain/note-db'
import { DB_LIMITS } from '@/domain/note-db/limits'
import type { OptionColor } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { CheckMark, OptionChip } from '../cells'
import type { DbRowDTO, DbViewDTO } from '../contract'
import { useDbApi } from '../data/api'
import { sameDbId } from '../data/optimistic'
import { dndAccessibility, useDbSensors } from '../dnd'
import { type DbT, dbMessages } from '../messages'
import type { DatabaseViewMenuProps, DatabaseViewProps } from '../views'
import { CardOverlay, CardPropertyItems, CardShell, CheckItem, MenuHeading, MissingColumnState, QuickAddInput, useDbCtx } from './card'
import { newCardCells, planKanbanDrop } from './plan'

const COLUMN_WIDTH = 260

interface BoardGroup {
  id: string
  key: GroupKey
  name: string
  color: OptionColor | null
  rows: DbRowDTO[]
}

// dnd ids: a card `c|<group>|<row>`, a group `g|<group>` (ids never contain '|')
const cardDndId = (gid: string, rowId: string) => `c|${gid}|${rowId}`
const groupDndId = (gid: string) => `g|${gid}`
function parseDndId(id: UniqueIdentifier): { gid: string; rowId: string | null } | null {
  const parts = String(id).split('|')
  if (parts[0] === 'c' && parts.length === 3) return { gid: parts[1]!, rowId: parts[2]! }
  if (parts[0] === 'g' && parts.length === 2) return { gid: parts[1]!, rowId: null }
  return null
}

function groupName(key: GroupKey, label: string | null, t: DbT['kanban']): string {
  switch (key.kind) {
    case 'option':
      return label ?? ''
    case 'checked':
      return t.checked
    case 'unchecked':
      return t.unchecked
    case 'none':
      return t.noValue
  }
}

/** The pastel of a group column: the option colour, mint = ticked, grey = no value / not ticked. */
function toneOf(g: Pick<BoardGroup, 'key' | 'color'>): keyof typeof pastel {
  if (g.key.kind === 'option') return g.color ?? 'grey'
  return g.key.kind === 'checked' ? 'mint' : 'grey'
}

function toBoard(groups: readonly DbGroup<DbRowDTO>[], t: DbT['kanban']): BoardGroup[] {
  return groups.map((g) => ({ id: groupKeyId(g.key), key: g.key, name: groupName(g.key, g.label, t), color: g.color, rows: g.rows }))
}

export function KanbanView({ view, rows, openRow }: DatabaseViewProps): JSX.Element {
  const api = useDbApi()
  const all = useT(dbMessages)
  const t = all.kanban
  const ctx = useDbCtx(api)
  const dndId = useId()
  const sensors = useDbSensors()
  const live = useMemo(() => liveConfig(view.config, api.db.columns), [view.config, api.db.columns])
  const col = live.groupByColumnId === undefined ? undefined : api.db.columns.find((c) => c.id === live.groupByColumnId)
  const result = useMemo(() => groupRows(rows, { config: live }, api.db.columns, ctx), [rows, live, api.db.columns, ctx])
  const groups = useMemo(() => (result.ok ? toBoard(result.groups, t) : []), [result, t])
  /** Every group, empty ones too — the targets of "ย้ายไปกลุ่ม" when empty groups are hidden. */
  const allGroups = useMemo(() => {
    if (!live.hideEmptyGroups) return groups
    const r = groupRows(rows, { config: { ...live, hideEmptyGroups: false } }, api.db.columns, ctx)
    return r.ok ? toBoard(r.groups, t) : []
  }, [live, groups, rows, api.db.columns, ctx, t])
  const [active, setActive] = useState<{ gid: string; rowId: string } | null>(null)
  const [menu, setMenu] = useState<{ el: HTMLElement; gid: string; rowId: string } | null>(null)
  const hasSorts = (live.sorts?.length ?? 0) > 0

  if (!result.ok || !col) return <GroupColumnPrompt view={view} />

  const canDrag = api.canEdit
  const rowById = new Map(rows.map((r) => [r.id, r]))
  const titleOf = (rowId: string) => rowById.get(rowId)?.title || all.table.untitledRow

  /** `position: false` = the ⋯ menu: only the value, the card keeps its place in the order. */
  const move = (list: readonly BoardGroup[], rowId: string, from: number, to: number, overRowId: string | null, position = true) => {
    const plan = planKanbanDrop({ groups: list, col, hasSorts: hasSorts || !position, rowId, from, to, overRowId })
    if (plan) api.updateRow(rowId, plan, undefined, { toast: all.toasts.moved })
  }
  const create = (g: BoardGroup, title: string) => {
    const inherited = valuesFromFilters(live.filters ?? [], api.db.columns, ctx)
    const cells = newCardCells(g.key, col.id, inherited.cells)
    void api.createRows([{ title, ...(Object.keys(cells).length > 0 ? { cells } : {}) }])
  }
  const nameOf = (id: UniqueIdentifier) => {
    const p = parseDndId(id)
    if (!p) return ''
    if (p.rowId !== null) return titleOf(p.rowId)
    return groups.find((g) => g.id === p.gid)?.name ?? ''
  }
  const onDragStart = (e: DragStartEvent) => {
    const p = parseDndId(e.active.id)
    setActive(p && p.rowId !== null ? { gid: p.gid, rowId: p.rowId } : null)
  }
  const onDragEnd = (e: DragEndEvent) => {
    setActive(null)
    const a = parseDndId(e.active.id)
    const o = e.over ? parseDndId(e.over.id) : null
    if (!a || a.rowId === null || !o) return
    const from = groups.findIndex((g) => g.id === a.gid)
    const to = groups.findIndex((g) => g.id === o.gid)
    if (from < 0 || to < 0) return
    move(groups, a.rowId, from, to, o.rowId)
  }
  const activeRow = active ? rowById.get(active.rowId) : undefined
  const menuRow = menu ? rowById.get(menu.rowId) : undefined

  return (
    <Box
      data-testid="db-kanban"
      role="group"
      aria-label={t.boardLabel(view.name)}
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 1.5,
        overflowX: 'auto',
        overscrollBehaviorX: 'contain',
        pt: 0.5,
        pb: 1.5,
        scrollbarWidth: 'thin',
      }}
    >
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCorners}
        accessibility={dndAccessibility(all.dnd, nameOf)}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActive(null)}
      >
        {groups.map((g) => (
          <KanbanGroup
            key={g.id}
            group={g}
            view={view}
            canEdit={api.canEdit}
            canDrag={canDrag}
            menuRowId={menu && menu.gid === g.id ? menu.rowId : null}
            onOpen={openRow}
            onCreate={(title) => create(g, title)}
            onMenu={(el, rowId) => setMenu({ el, gid: g.id, rowId })}
          />
        ))}
        {api.canEdit && col.type === 'SELECT' ? (
          <AddGroup columnId={col.id} disabled={optionsOf(col).length >= DB_LIMITS.optionsPerColumn} />
        ) : null}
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
        <MenuItem
          onClick={() => {
            setMenu(null)
            if (menu) api.duplicateRow(menu.rowId)
          }}
        >
          {all.rowMenu.duplicate}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMenu(null)
            if (menu) api.deleteRows([menu.rowId])
          }}
          sx={{ color: pastel.coral.fg }}
        >
          {all.rowMenu.delete}
        </MenuItem>
        <Divider />
        <MenuHeading>{t.moveToHeading}</MenuHeading>
        {allGroups.map((target, ti) => {
          const current = target.id === menu?.gid
          return (
            <MenuItem
              key={target.id}
              disabled={current}
              aria-current={current || undefined}
              onClick={() => {
                const m = menu
                setMenu(null)
                if (!m) return
                const from = allGroups.findIndex((g) => g.id === m.gid)
                if (from >= 0) move(allGroups, m.rowId, from, ti, null, false)
              }}
            >
              <ListItemIcon>{current ? <CheckOutlined fontSize="small" aria-label={t.currentGroup} /> : null}</ListItemIcon>
              <ListItemText>{target.name}</ListItemText>
            </MenuItem>
          )
        })}
      </Menu>
    </Box>
  )
}

function GroupHeading({ group, t }: { group: BoardGroup; t: DbT['kanban'] }): JSX.Element {
  const k = group.key
  const tone = pastel[toneOf(group)]
  const label =
    k.kind === 'option' ? (
      <OptionChip option={{ name: group.name, color: group.color ?? 'grey' }} />
    ) : (
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: '0.85rem', fontWeight: 600, color: tone.fg }}>
        {k.kind === 'checked' || k.kind === 'unchecked' ? <CheckMark checked={k.kind === 'checked'} /> : null}
        {group.name}
      </Box>
    )
  return (
    <Box aria-hidden="true" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 0.5, pb: 1, minHeight: 28 }}>
      <Box sx={{ minWidth: 0, flex: 1, display: 'flex' }}>{label}</Box>
      <Typography className="tnum" variant="caption" sx={{ color: tone.fg, fontWeight: 700 }}>
        {group.rows.length}
      </Typography>
    </Box>
  )
}

function KanbanGroup(p: {
  group: BoardGroup
  view: DbViewDTO
  canEdit: boolean
  canDrag: boolean
  /** The card of this group whose ⋯ menu is open, or null. */
  menuRowId: string | null
  onOpen: (rowId: string) => void
  onCreate: (title: string) => void
  onMenu: (el: HTMLElement, rowId: string) => void
}): JSX.Element {
  const all = useT(dbMessages)
  const t = all.kanban
  const g = p.group
  const { setNodeRef, isOver } = useDroppable({ id: groupDndId(g.id), disabled: !p.canDrag })
  const [adding, setAdding] = useState(false)
  const items = useMemo(() => g.rows.map((r) => cardDndId(g.id, r.id)), [g])
  const tone = pastel[toneOf(g)]
  return (
    <Box
      component="section"
      aria-label={t.groupCount(g.name, g.rows.length)}
      data-group={g.id}
      sx={{
        flex: `0 0 ${COLUMN_WIDTH}px`,
        width: COLUMN_WIDTH,
        borderRadius: 3,
        p: 1,
        bgcolor: tone.bg,
        outline: isOver ? `2px dashed ${tone.main}` : '2px dashed transparent',
        outlineOffset: -2,
        transition: 'outline-color 120ms',
      }}
    >
      <GroupHeading group={g} t={t} />
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        <Box ref={setNodeRef} data-testid="db-kanban-list" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minHeight: 44 }}>
          {g.rows.map((r) => (
            <KanbanCard
              key={r.id}
              gid={g.id}
              row={r}
              view={p.view}
              canEdit={p.canEdit}
              canDrag={p.canDrag}
              menuOpen={p.menuRowId === r.id}
              onOpen={p.onOpen}
              onMenu={p.onMenu}
            />
          ))}
          {g.rows.length === 0 && p.canDrag && !adding ? (
            <Typography variant="caption" sx={{ color: 'text.secondary', textAlign: 'center', py: 1.5 }}>
              {t.emptyGroup}
            </Typography>
          ) : null}
        </Box>
      </SortableContext>
      {p.canEdit ? (
        <Box sx={{ mt: 0.75 }}>
          {adding ? (
            <QuickAddInput
              keepOpen
              label={t.quickAddLabel(g.name)}
              placeholder={t.quickAddPlaceholder}
              onSubmit={p.onCreate}
              onClose={() => setAdding(false)}
            />
          ) : (
            <Button
              size="small"
              color="inherit"
              fullWidth
              onClick={() => setAdding(true)}
              sx={{ justifyContent: 'flex-start', minHeight: 40, color: tone.fg, borderRadius: 2, '&:hover': { bgcolor: 'action.hover' } }}
            >
              {t.add}
            </Button>
          )}
        </Box>
      ) : null}
    </Box>
  )
}

function KanbanCard(p: {
  gid: string
  row: DbRowDTO
  view: DbViewDTO
  canEdit: boolean
  canDrag: boolean
  menuOpen: boolean
  onOpen: (rowId: string) => void
  onMenu: (el: HTMLElement, rowId: string) => void
}): JSX.Element {
  const all = useT(dbMessages)
  const t = all.kanban
  const { row } = p
  const title = row.title || all.table.untitledRow
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: cardDndId(p.gid, row.id),
    disabled: !p.canDrag,
  })
  const onPointerDown = listeners?.onPointerDown as ((e: PointerEvent) => void) | undefined
  return (
    <CardShell
      row={row}
      view={p.view}
      openLabel={t.openCard(title)}
      onOpen={p.onOpen}
      dragging={isDragging}
      setRoot={setNodeRef}
      rootStyle={{ transform: CSS.Translate.toString(transform), transition }}
      rootProps={
        p.canDrag
          ? {
              // mouse / pen drag anywhere on the card; touch only via the long-press touch sensor (a swipe scrolls)
              onPointerDown: (e) => {
                if (e.pointerType !== 'touch') onPointerDown?.(e)
              },
              onTouchStart: listeners?.onTouchStart as TouchEventHandler<HTMLDivElement> | undefined,
            }
          : undefined
      }
      {...(p.canEdit
        ? { menuLabel: t.cardMenu(title), menuOpen: p.menuOpen, onMenu: (el: HTMLElement) => p.onMenu(el, row.id) }
        : {})}
      {...(p.canDrag ? { handle: { label: t.dragCard, setNode: setActivatorNodeRef, props: { ...attributes, ...listeners } } } : {})}
    />
  )
}

/** "+ เพิ่มกลุ่ม" (SELECT grouping): a new option of the group column. */
function AddGroup({ columnId, disabled }: { columnId: string; disabled: boolean }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).kanban
  const [open, setOpen] = useState(false)
  return (
    <Box sx={{ flex: `0 0 ${COLUMN_WIDTH}px`, width: COLUMN_WIDTH }}>
      {open ? (
        <QuickAddInput
          label={t.addGroupLabel}
          placeholder={t.addGroupLabel}
          maxLength={DB_LIMITS.name}
          onSubmit={(name) => void api.addOption(columnId, name)}
          onClose={() => setOpen(false)}
        />
      ) : (
        <Button
          size="small"
          color="inherit"
          fullWidth
          disabled={disabled}
          onClick={() => setOpen(true)}
          sx={{ justifyContent: 'flex-start', minHeight: 40, color: 'text.secondary', borderRadius: 2, border: 1, borderColor: 'divider', borderStyle: 'dashed' }}
        >
          {t.addGroup}
        </Button>
      )}
    </Box>
  )
}

/** Creates a "สถานะ" SELECT column and groups the view by it. */
function useCreateStatusColumn(view: DbViewDTO): () => void {
  const api = useDbApi()
  const t = useT(dbMessages).kanban
  return () => {
    void api.createColumn('SELECT', { name: t.statusColumnName }).then((id) => {
      if (id !== '') api.updateView(view.id, { config: { ...view.config, groupByColumnId: id } })
    })
  }
}

/** No (live) group column (deleted / never chosen): pick one, or create "สถานะ". */
function GroupColumnPrompt({ view }: { view: DbViewDTO }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).kanban
  const createStatus = useCreateStatusColumn(view)
  return (
    <MissingColumnState
      testId="db-kanban-pick"
      icon="🗂️"
      title={t.noGroupColumn}
      body={t.noGroupColumnBody}
      candidates={api.db.columns.filter((c) => GROUPABLE_TYPES.has(c.type))}
      createLabel={t.createStatusColumn}
      onPick={(id) => api.updateView(view.id, { config: { ...view.config, groupByColumnId: id } })}
      onCreate={createStatus}
    />
  )
}

/** The kanban part of the view ⋯ menu: จัดกลุ่มตาม (radio), ซ่อนกลุ่มที่ว่าง, ข้อมูลบนการ์ด. */
export function KanbanMenuItems({ view, close }: DatabaseViewMenuProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).kanban
  const createStatus = useCreateStatusColumn(view)
  const candidates = api.db.columns.filter((c) => GROUPABLE_TYPES.has(c.type))
  const save = (patch: Partial<DbViewDTO['config']>) => api.updateView(view.id, { config: { ...view.config, ...patch } })
  const hide = view.config.hideEmptyGroups === true
  const groupBy = view.config.groupByColumnId
  return (
    <>
      <MenuHeading>{t.groupBy}</MenuHeading>
      {candidates.map((c) => (
        <CheckItem key={c.id} role="menuitemradio" on={groupBy !== undefined && sameDbId(groupBy, c.id)} onClick={() => save({ groupByColumnId: c.id })}>
          {c.name}
        </CheckItem>
      ))}
      {candidates.length === 0 && api.canEdit ? (
        <MenuItem
          dense
          onClick={() => {
            close()
            createStatus()
          }}
        >
          <ListItemIcon>
            <AddOutlined fontSize="small" aria-hidden="true" />
          </ListItemIcon>
          <ListItemText>{t.createStatusColumn}</ListItemText>
        </MenuItem>
      ) : null}
      <CheckItem role="menuitemcheckbox" on={hide} onClick={() => save({ hideEmptyGroups: !hide })}>
        {t.hideEmpty}
      </CheckItem>
      <Divider />
      <CardPropertyItems view={view} />
    </>
  )
}
