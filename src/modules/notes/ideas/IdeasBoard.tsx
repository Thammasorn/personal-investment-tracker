'use client'
/**
 * NOTE-06: the idea pipeline — a board with one column per status (drag a card to move it; the status chip on
 * each card does the same without dragging) and a table view. Phones get the table by default.
 */
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import MoreHorizOutlinedIcon from '@mui/icons-material/MoreHorizOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { IDEA_STATUSES, type IdeaStatus } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { updateNoteMetaAction } from '@/server/notes/actions'
import { pastel } from '@/theme/tokens'
import { EmptyState, NoMatch, PageHeader, PastelChip, SortCell, TableToolbar, useTableView } from '@/ui'
import { IDEA_STATUS_TONE } from '../lib/templates'
import { timeAgo } from '../lib/time'
import type { IdeaCard } from '../lib/types'
import { notesMessages } from '../messages'
import { ConvictionDots, StatusPicker } from '../page/IdeaProps'
import { EntityChip } from '../page/LinkChips'
import { NotesMobileNav } from '../workspace/NotesWorkspace'
import { usePageActions } from '../workspace/usePageActions'
import { Glyph } from '@/ui/Glyph'

function CardBody({ idea }: { idea: IdeaCard }) {
  const t = useT(notesMessages)
  return (
    <>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
        <Box aria-hidden sx={{ fontSize: 18, lineHeight: 1.4 }}>
          <Glyph icon={idea.icon ?? '💡'} />
        </Box>
        <Typography
          component={Link}
          href={routes.note(idea.id)}
          sx={{
            fontWeight: 600,
            fontSize: '0.9rem',
            lineHeight: 1.4,
            color: 'text.primary',
            textDecoration: 'none',
            flex: 1,
            minWidth: 0,
            '&:hover': { textDecoration: 'underline' },
          }}
        >
          {idea.title || t.untitled}
        </Typography>
      </Stack>
      {idea.excerpt && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{
            fontSize: '0.8rem',
            mt: 0.5,
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {idea.excerpt}
        </Typography>
      )}
      {(idea.symbols.length > 0 || idea.links.length > 0) && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
          {idea.symbols.map((s) => (
            <PastelChip key={s} tone="sky">
              {s}
            </PastelChip>
          ))}
          {idea.links
            .filter((l) => l.entityType !== 'INSTRUMENT' || !idea.symbols.includes(l.label))
            .map((l) => (
              <EntityChip key={`${l.entityType}:${l.entityId}`} chip={l} />
            ))}
        </Stack>
      )}
    </>
  )
}

function DraggableCard({ idea }: { idea: IdeaCard }) {
  const locale = useLocale()
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: idea.id,
    data: { status: idea.status },
  })
  return (
    <Paper
      ref={setNodeRef}
      variant="outlined"
      data-testid="idea-card"
      {...attributes}
      {...listeners}
      sx={{
        p: 1.5,
        cursor: 'grab',
        touchAction: 'manipulation',
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        zIndex: isDragging ? 10 : undefined,
        boxShadow: isDragging ? 'var(--pt-shadow)' : undefined,
        opacity: isDragging ? 0.92 : 1,
      }}
    >
      <CardBody idea={idea} />
      <Stack
        direction="row"
        sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 1.25 }}
      >
        <ConvictionDots value={idea.conviction} size={8} showLabel />
        <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
          <span suppressHydrationWarning>{timeAgo(idea.updatedAt, locale)}</span>
        </Typography>
      </Stack>
    </Paper>
  )
}

function Column({ status, ideas }: { status: IdeaStatus; ideas: IdeaCard[] }) {
  const t = useT(notesMessages)
  const { setNodeRef, isOver } = useDroppable({ id: status })
  const tone = IDEA_STATUS_TONE[status]
  return (
    <Box
      ref={setNodeRef}
      data-testid={`idea-column-${status}`}
      sx={{
        minWidth: 0,
        borderRadius: '18px',
        p: 1.25,
        bgcolor: pastel[tone].bg,
        outline: isOver ? `2px dashed ${pastel[tone].main}` : 'none',
        minHeight: 240,
      }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 0.5, pb: 1 }}>
        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: pastel[tone].main }} />
        <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: pastel[tone].fg, flex: 1 }}>
          {t.ideaStatus[status]}
        </Typography>
        <Typography
          className="tnum"
          variant="caption"
          sx={{ color: pastel[tone].fg, fontWeight: 600 }}
        >
          {ideas.length}
        </Typography>
      </Stack>
      <Stack spacing={1}>
        {ideas.length === 0 ? (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ px: 0.5, py: 2, textAlign: 'center' }}
          >
            {t.ideas.emptyColumn}
          </Typography>
        ) : (
          ideas.map((i) => <DraggableCard key={i.id} idea={i} />)
        )}
      </Stack>
    </Box>
  )
}

/** Phones: no drag — "ย้ายไป…" on each card opens the other statuses. */
function MoveToMenu({ idea, onStatus }: { idea: IdeaCard; onStatus: (id: string, s: IdeaStatus) => void }) {
  const t = useT(notesMessages)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const title = idea.title || t.untitled
  return (
    <>
      <Button
        size="small"
        endIcon={<MoreHorizOutlinedIcon />}
        aria-haspopup="menu"
        aria-label={t.ideas.moveMenu(title)}
        onClick={(e) => setAnchor(e.currentTarget)}
        data-testid="idea-move"
        sx={{ flexShrink: 0 }}
      >
        {t.ideas.moveTo}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {IDEA_STATUSES.filter((s) => s !== idea.status).map((s) => (
          <MenuItem
            key={s}
            onClick={() => {
              setAnchor(null)
              onStatus(idea.id, s)
            }}
          >
            <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: pastel[IDEA_STATUS_TONE[s]].main, mr: 1.25 }} />
            {t.ideaStatus[s]}
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

function IdeasTable({
  ideas,
  onStatus,
}: {
  ideas: IdeaCard[]
  onStatus: (id: string, s: IdeaStatus) => void
}) {
  const t = useT(notesMessages)
  const locale = useLocale()
  const list = useTableView(ideas, {
    sort: {
      idea: (i) => i.title,
      // pipeline order, as the board shows it
      status: (i) => String(IDEA_STATUSES.indexOf(i.status)),
      conviction: (i) => i.conviction,
      updated: (i) => i.updatedAt,
    },
    search: (i) => [i.title, ...i.symbols],
    descFirst: ['updated'],
  })
  // phones: stacked cards; wider screens: a table (CSS switch — no media-query flash or hydration mismatch)
  return (
    <>
      <TableToolbar
        flush
        view={list}
        placeholder={t.ideas.search}
        sortOptions={[
          { key: 'idea', label: t.ideas.colIdea },
          { key: 'status', label: t.ideas.colStatus },
          { key: 'conviction', label: t.ideas.colConviction },
          { key: 'updated', label: t.ideas.colUpdated },
        ]}
      />
      {list.rows.length === 0 && (
        <Paper variant="outlined">
          <NoMatch view={list} />
        </Paper>
      )}
      <Stack spacing={1.25} data-testid="ideas-cards" sx={{ display: { xs: 'flex', sm: 'none' } }}>
        {list.rows.map((i) => (
          <Paper key={i.id} variant="outlined" sx={{ p: 1.5 }} data-testid="idea-row">
            <CardBody idea={i} />
            <Stack
              direction="row"
              sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 1.25, gap: 1 }}
            >
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                <PastelChip tone={IDEA_STATUS_TONE[i.status]}>{t.ideaStatus[i.status]}</PastelChip>
                <ConvictionDots value={i.conviction} size={8} showLabel />
              </Stack>
              <MoveToMenu idea={i} onStatus={onStatus} />
            </Stack>
          </Paper>
        ))}
      </Stack>
      <Paper
        variant="outlined"
        sx={{ overflowX: 'auto', display: { xs: 'none', sm: list.rows.length ? 'block' : 'none' } }}
        data-testid="ideas-table"
      >
        <Table size="small">
          <TableHead>
            <TableRow>
              <SortCell view={list} col="idea">
                {t.ideas.colIdea}
              </SortCell>
              <SortCell view={list} col="status">
                {t.ideas.colStatus}
              </SortCell>
              <SortCell view={list} col="conviction">
                {t.ideas.colConviction}
              </SortCell>
              <TableCell>{t.ideas.colSymbols}</TableCell>
              <SortCell view={list} col="updated" align="right">
                {t.ideas.colUpdated}
              </SortCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {list.rows.map((i) => (
              <TableRow key={i.id} hover data-testid="idea-row">
                <TableCell sx={{ maxWidth: 360 }}>
                  <Typography
                    component={Link}
                    href={routes.note(i.id)}
                    sx={{
                      fontWeight: 600,
                      fontSize: '0.88rem',
                      color: 'text.primary',
                      textDecoration: 'none',
                      '&:hover': { textDecoration: 'underline' },
                    }}
                  >
                    <Glyph icon={i.icon ?? '💡'} /> {i.title || t.untitled}
                  </Typography>
                </TableCell>
                <TableCell>
                  <StatusPicker status={i.status} onChange={(s) => onStatus(i.id, s)} />
                </TableCell>
                <TableCell>
                  <ConvictionDots value={i.conviction} size={8} />
                </TableCell>
                <TableCell>
                  <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
                    {i.symbols.map((s) => (
                      <PastelChip key={s} tone="sky">
                        {s}
                      </PastelChip>
                    ))}
                  </Stack>
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>
                  <span suppressHydrationWarning>{timeAgo(i.updatedAt, locale)}</span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
    </>
  )
}

export function IdeasBoard({ initial }: { initial: IdeaCard[] }) {
  const t = useT(notesMessages)
  const router = useRouter()
  const { create } = usePageActions()
  const [ideas, setIdeas] = useState(initial)
  const [view, setView] = useState<'board' | 'table' | null>(null)
  // no explicit choice yet: board from md up, table below (CSS, so the server render matches)
  const showBoard =
    view === null ? { xs: 'none', md: 'block' } : view === 'board' ? 'block' : 'none'
  const showTable =
    view === null ? { xs: 'block', md: 'none' } : view === 'table' ? 'block' : 'none'
  const dndId = useId()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  )

  const setStatus = async (id: string, status: IdeaStatus) => {
    const before = ideas
    const idea = before.find((i) => i.id === id)
    if (!idea || idea.status === status) return
    setIdeas((list) => list.map((i) => (i.id === id ? { ...i, status } : i)))
    const res = await updateNoteMetaAction({ pageId: id, props: { status } })
    if (!res.ok) {
      setIdeas(before)
      toast.error(res.error)
      return
    }
    toast.success(t.ideas.moved(idea.title || t.untitled, t.ideaStatus[status]))
    router.refresh()
  }
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && (IDEA_STATUSES as readonly string[]).includes(String(over.id)))
      void setStatus(String(active.id), over.id as IdeaStatus)
  }

  return (
    <Box data-testid="ideas-board">
      <NotesMobileNav />
      <PageHeader
        title={`💡 ${t.ideas.title}`}
        subtitle={
          <>
            {t.ideas.subtitle}
            {ideas.length > 0 && (
              <Box component="span" sx={{ display: 'block', mt: 0.25 }}>
                {/* the hint follows what is on screen: drag on the board, "ย้ายไป…" on phone cards */}
                <Box component="span" sx={{ display: view === 'table' ? 'none' : view === 'board' ? 'inline' : { xs: 'none', md: 'inline' } }}>
                  {t.ideas.dragHint}
                </Box>
                <Box component="span" sx={{ display: view === 'board' ? 'none' : view === 'table' ? { xs: 'inline', sm: 'none' } : { xs: 'inline', sm: 'none' } }}>
                  {t.ideas.menuHint}
                </Box>
              </Box>
            )}
          </>
        }
        actions={
          <>
            {ideas.length > 0 && (
              <ToggleButtonGroup
                size="small"
                exclusive
                value={view}
                onChange={(_, v: 'board' | 'table' | null) => v && setView(v)}
                aria-label={t.ideas.title}
              >
                <ToggleButton value="board" data-testid="ideas-view-board">
                  {t.ideas.board}
                </ToggleButton>
                <ToggleButton value="table" data-testid="ideas-view-table">
                  {t.ideas.table}
                </ToggleButton>
              </ToggleButtonGroup>
            )}
            <Button
              variant="contained"
              startIcon={<AddOutlinedIcon />}
              onClick={() => void create({ type: 'IDEA' })}
              data-testid="ideas-new"
            >
              {t.ideas.newIdea}
            </Button>
          </>
        }
      />
      {ideas.length === 0 ? (
        <Paper variant="outlined">
          <EmptyState
            icon="💡"
            title={t.ideas.emptyTitle}
            description={t.ideas.emptyBody}
            action={
              <Button variant="contained" onClick={() => void create({ type: 'IDEA' })}>
                {t.ideas.newIdea}
              </Button>
            }
          />
        </Paper>
      ) : (
        <>
          <Box sx={{ display: showBoard }}>
            <DndContext id={dndId} sensors={sensors} onDragEnd={onDragEnd}>
              <Box
                sx={{
                  display: 'grid',
                  gap: 1.5,
                  gridTemplateColumns: 'repeat(5, minmax(220px, 1fr))',
                  overflowX: 'auto',
                  pb: 1,
                }}
              >
                {IDEA_STATUSES.map((s) => (
                  <Column key={s} status={s} ideas={ideas.filter((i) => i.status === s)} />
                ))}
              </Box>
            </DndContext>
          </Box>
          <Box sx={{ display: showTable }}>
            <IdeasTable ideas={ideas} onStatus={(id, s) => void setStatus(id, s)} />
          </Box>
        </>
      )}
    </Box>
  )
}
