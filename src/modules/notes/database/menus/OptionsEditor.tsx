'use client'
/**
 * SELECT / MULTI_SELECT options in the column menu (NOTE-17): rename, colour (the pastel palette, the name is always
 * shown), reorder (dnd-kit, keyboard sensor too), delete (cells untouched; the data layer toasts "เลิกทำ") and add.
 * Every change is one updateColumn with the whole list (ids kept).
 */
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import DeleteOutlined from '@mui/icons-material/DeleteOutlined'
import DragIndicator from '@mui/icons-material/DragIndicator'
import Box from '@mui/material/Box'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { type JSX, useState } from 'react'
import { DB_LIMITS, optionsOf } from '@/domain/note-db'
import { OPTION_COLORS, type OptionColor, type SelectOption } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import type { DbColumnDTO } from '../contract'
import { useDbApi } from '../data/api'
import { dndAccessibility, useDbSensors, verticalOnly } from '../dnd'
import { dbMessages } from '../messages'
import { keepKeys } from './keys'

export function Swatch({ color }: { color: OptionColor }): JSX.Element {
  return <Box component="span" aria-hidden="true" sx={{ display: 'inline-block', width: 16, height: 16, borderRadius: '50%', bgcolor: pastel[color].main, border: 2, borderColor: pastel[color].bg }} />
}

export function SectionTitle({ children }: { children: string }): JSX.Element {
  return (
    <Typography variant="overline" component="div" sx={{ px: 2, pt: 1, color: 'text.secondary', lineHeight: 2 }}>
      {children}
    </Typography>
  )
}

export function OptionsEditor({ column }: { column: DbColumnDTO }): JSX.Element {
  const api = useDbApi()
  const all = useT(dbMessages)
  const t = all.columnMenu
  const options = optionsOf(column)
  const sensors = useDbSensors()
  const [draft, setDraft] = useState('')
  const save = (next: readonly SelectOption[]) => api.updateColumn(column.id, { config: { options: [...next] } })
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const from = options.findIndex((o) => o.id === active.id)
    const to = options.findIndex((o) => o.id === over.id)
    if (from < 0 || to < 0) return
    save(arrayMove([...options], from, to))
  }
  const nameOf = (id: string | number) => options.find((o) => o.id === id)?.name ?? ''
  const add = () => {
    const name = draft.trim()
    if (name === '' || options.length >= DB_LIMITS.optionsPerColumn) return
    setDraft('')
    void api.addOption(column.id, name)
  }
  return (
    <Box data-testid="db-options-editor" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, pb: 1 }}>
      <SectionTitle>{t.options}</SectionTitle>
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd} accessibility={dndAccessibility(all.dnd, nameOf)}>
        <SortableContext items={options.map((o) => o.id)} strategy={verticalListSortingStrategy}>
          {options.map((o) => (
            <OptionRow
              key={o.id}
              option={o}
              onRename={(name) => save(options.map((x) => (x.id === o.id ? { ...x, name } : x)))}
              onColor={(color) => save(options.map((x) => (x.id === o.id ? { ...x, color } : x)))}
              onDelete={() => save(options.filter((x) => x.id !== o.id))}
            />
          ))}
        </SortableContext>
      </DndContext>
      <Box sx={{ px: 2 }}>
        <TextField
          size="small"
          fullWidth
          placeholder={t.addOption}
          value={draft}
          disabled={options.length >= DB_LIMITS.optionsPerColumn}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            keepKeys(e)
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add()
            }
          }}
          onBlur={add}
          slotProps={{ htmlInput: { 'aria-label': t.addOption, maxLength: DB_LIMITS.name } }}
        />
      </Box>
    </Box>
  )
}

function OptionRow(p: { option: SelectOption; onRename: (name: string) => void; onColor: (c: OptionColor) => void; onDelete: () => void }): JSX.Element {
  const all = useT(dbMessages)
  const t = all.columnMenu
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({ id: p.option.id })
  const [name, setName] = useState(p.option.name)
  const [prev, setPrev] = useState(p.option.name)
  if (prev !== p.option.name) {
    setPrev(p.option.name)
    setName(p.option.name)
  }
  const [colorAnchor, setColorAnchor] = useState<HTMLElement | null>(null)
  const commit = () => {
    const n = name.trim()
    if (n === '' || n === p.option.name) setName(p.option.name)
    else p.onRename(n)
  }
  const colors = t.colors
  return (
    <Box
      ref={setNodeRef}
      data-testid="db-option-row"
      style={{ transform: CSS.Transform.toString(transform), transition }}
      sx={{ display: 'flex', alignItems: 'center', gap: 0.25, px: 1 }}
    >
      <IconButton
        size="small"
        ref={setActivatorNodeRef}
        aria-label={`${t.dragOption} ${p.option.name}`}
        {...attributes}
        {...listeners}
        sx={{ cursor: 'grab', touchAction: 'none', color: 'text.secondary' }}
      >
        <DragIndicator fontSize="small" />
      </IconButton>
      <IconButton size="small" aria-label={`${t.optionColor}: ${colors[p.option.color] ?? p.option.color}`} onClick={(e) => setColorAnchor(e.currentTarget)}>
        <Swatch color={(OPTION_COLORS as readonly string[]).includes(p.option.color) ? p.option.color : 'grey'} />
      </IconButton>
      <TextField
        size="small"
        value={name}
        sx={{ flex: 1, minWidth: 0 }}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          keepKeys(e)
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            commit()
          }
        }}
        slotProps={{ htmlInput: { 'aria-label': t.options, maxLength: DB_LIMITS.name } }}
      />
      <IconButton size="small" aria-label={`${t.deleteOption} ${p.option.name}`} onClick={p.onDelete} sx={{ color: 'text.secondary' }}>
        <DeleteOutlined fontSize="small" />
      </IconButton>
      <Menu anchorEl={colorAnchor} open={colorAnchor !== null} onClose={() => setColorAnchor(null)} slotProps={{ list: { dense: true } }}>
        {OPTION_COLORS.map((c) => (
          <MenuItem
            key={c}
            selected={c === p.option.color}
            onClick={() => {
              setColorAnchor(null)
              if (c !== p.option.color) p.onColor(c)
            }}
          >
            <ListItemIcon>
              <Swatch color={c} />
            </ListItemIcon>
            {colors[c]}
          </MenuItem>
        ))}
      </Menu>
    </Box>
  )
}
