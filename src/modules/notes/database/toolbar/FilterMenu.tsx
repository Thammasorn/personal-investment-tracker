'use client'
/**
 * The view's filters (NOTE-17): up to 10 conditions joined by "และ" only, operators per column type (domain
 * filterOpsFor), a value editor per operator kind (text / number — LIVE filters are numeric like NUMBER —, option ids,
 * instruments present in the rows, a date or "วันนี้", a date range), incomplete conditions shown dimmed (the domain
 * skips them), "ล้างตัวกรอง". Shared view settings: every change is one updateView.
 */
import Close from '@mui/icons-material/Close'
import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { type JSX, useState } from 'react'
import { DB_LIMITS, filterOpsFor, isFilterComplete, maxISO, minISO, optionsOf, parseDateInput, readCell } from '@/domain/note-db'
import type { DbColumnType, FilterOp, ViewFilter } from '@/domain/note-db/types'
import { useLocale, useT } from '@/i18n/client'
import { dateEditText } from '../cells'
import type { DbColumnDTO } from '../contract'
import { useDbApi } from '../data/api'
import { dbMessages } from '../messages'
import { FILTER_VALUE_KIND } from '../schemas'
import { keepKeys } from '../menus/keys'
import { panelSx, rowSx, ToolbarPopover, type ToolbarMenuProps } from './SortMenu'

/** A new, incomplete filter on `column`: the first operator of its type and no value yet. */
export function newFilter(column: { id: string; type: DbColumnType }): ViewFilter {
  return { columnId: column.id, op: filterOpsFor(column.type)[0]! }
}

const stripValue = (f: ViewFilter): ViewFilter => ({ columnId: f.columnId, op: f.op })

export function FilterMenu(p: ToolbarMenuProps): JSX.Element {
  const api = useDbApi()
  const all = useT(dbMessages)
  const t = all.filters
  const cols = api.db.columns
  const byId = new Map(cols.map((c) => [c.id, c]))
  const filters = p.view.config.filters ?? []
  // filters on deleted columns stay stored (they return with the column) but are not shown
  const shown = filters.flatMap((f, i) => {
    const col = byId.get(f.columnId)
    return col ? [{ f, i, col }] : []
  })
  const save = (next: ViewFilter[]) => api.updateView(p.view.id, { config: { ...p.view.config, filters: next } })
  const replace = (i: number, f: ViewFilter) => save(filters.map((x, j) => (j === i ? f : x)))
  return (
    <ToolbarPopover {...p} label={all.toolbar.filter(shown.length)}>
      <Box sx={panelSx} data-testid="db-filter-menu">
        {shown.map(({ f, i, col }) => {
          const complete = isFilterComplete(f, col)
          return (
            <Box
              key={`${i}-${f.columnId}`}
              data-testid="db-filter-row"
              data-incomplete={complete ? undefined : 'true'}
              sx={{
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
                p: 1.25,
                borderRadius: 2,
                border: 1,
                borderColor: 'divider',
                borderStyle: complete ? 'solid' : 'dashed',
                opacity: complete ? 1 : 0.85,
              }}
            >
              <Box sx={rowSx}>
                <TextField
                  select
                  size="small"
                  sx={{ flex: 1, minWidth: 0 }}
                  value={f.columnId}
                  slotProps={{ htmlInput: { 'aria-label': t.column } }}
                  onChange={(e) => {
                    const c = byId.get(e.target.value)
                    if (c) replace(i, newFilter(c))
                  }}
                >
                  {cols.map((c) => (
                    <MenuItem key={c.id} value={c.id}>
                      {c.name}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  size="small"
                  sx={{ flex: 1, minWidth: 0 }}
                  value={f.op}
                  slotProps={{ htmlInput: { 'aria-label': t.op } }}
                  onChange={(e) => {
                    const op = e.target.value as FilterOp
                    const keep = FILTER_VALUE_KIND[op] === FILTER_VALUE_KIND[f.op] && f.value !== undefined
                    replace(i, keep ? { ...f, op } : { columnId: f.columnId, op })
                  }}
                >
                  {filterOpsFor(col.type).map((op) => (
                    <MenuItem key={op} value={op}>
                      {t.ops[op]}
                    </MenuItem>
                  ))}
                </TextField>
                <IconButton aria-label={t.remove} onClick={() => save(filters.filter((_, j) => j !== i))}>
                  <Close fontSize="small" />
                </IconButton>
              </Box>
              <FilterValue key={`${f.columnId}:${f.op}`} filter={f} column={col} onChange={(f2) => replace(i, f2)} />
              {complete ? null : (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t.incomplete}
                </Typography>
              )}
            </Box>
          )
        })}
        <Box sx={rowSx}>
          <Button size="small" disabled={filters.length >= DB_LIMITS.filters || cols.length === 0} onClick={() => save([...filters, newFilter(cols[0]!)])}>
            {t.add}
          </Button>
          {shown.length > 0 ? (
            <Button size="small" color="inherit" onClick={() => save([])}>
              {all.toolbar.clearFilters}
            </Button>
          ) : null}
        </Box>
      </Box>
    </ToolbarPopover>
  )
}

interface ValueProps {
  filter: ViewFilter
  column: DbColumnDTO
  onChange: (f: ViewFilter) => void
}

function FilterValue(p: ValueProps): JSX.Element | null {
  const kind = FILTER_VALUE_KIND[p.filter.op]
  if (kind === 'none') return null
  if (kind === 'string') return <StringValue {...p} />
  if (kind === 'date') return <DateValue {...p} />
  if (kind === 'dateRange') return <DateRangeValue {...p} />
  return <IdsValue {...p} />
}

function StringValue(p: ValueProps): JSX.Element {
  const t = useT(dbMessages).filters
  const numeric = p.column.type === 'NUMBER' || p.column.type === 'LIVE'
  const stored = typeof p.filter.value === 'string' ? p.filter.value : ''
  const [draft, setDraft] = useState(stored)
  const commit = () => {
    if (draft !== stored) p.onChange(draft === '' ? stripValue(p.filter) : { ...p.filter, value: draft })
  }
  return (
    <TextField
      size="small"
      value={draft}
      placeholder={t.value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        keepKeys(e)
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
      }}
      slotProps={{ htmlInput: { 'aria-label': t.value, maxLength: DB_LIMITS.text, inputMode: numeric ? 'decimal' : undefined, className: numeric ? 'tnum' : undefined } }}
    />
  )
}

function DateValue(p: ValueProps): JSX.Element {
  const t = useT(dbMessages)
  const locale = useLocale()
  const today = useDbApi().today
  const raw = typeof p.filter.value === 'object' && !Array.isArray(p.filter.value) ? p.filter.value : null
  const ref = raw?.kind === 'range' ? null : raw
  const [draft, setDraft] = useState(ref?.kind === 'date' ? dateEditText(ref.date, locale) : '')
  const [error, setError] = useState(false)
  const commit = () => {
    const r = parseDateInput(draft, today)
    if (r === 'invalid') return setError(true)
    setError(false)
    p.onChange(r === null ? stripValue(p.filter) : { ...p.filter, value: { kind: 'date', date: r } })
  }
  return (
    <Box sx={{ ...rowSx, alignItems: 'flex-start' }}>
      <TextField
        select
        size="small"
        sx={{ width: 150, flex: 'none' }}
        value={ref?.kind ?? 'date'}
        slotProps={{ htmlInput: { 'aria-label': t.filters.value } }}
        onChange={(e) => p.onChange(e.target.value === 'today' ? { ...p.filter, value: { kind: 'today' } } : stripValue(p.filter))}
      >
        <MenuItem value="today">{t.filters.today}</MenuItem>
        <MenuItem value="date">{t.filters.specificDate}</MenuItem>
      </TextField>
      {ref?.kind === 'today' ? null : (
        <TextField
          size="small"
          sx={{ flex: 1, minWidth: 0 }}
          value={draft}
          error={error}
          helperText={error ? t.cells.invalidDate : undefined}
          placeholder={dateEditText(today, locale)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            keepKeys(e)
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
          }}
          slotProps={{ htmlInput: { 'aria-label': t.filters.specificDate, inputMode: 'numeric' } }}
        />
      )}
    </Box>
  )
}

/** "อยู่ในช่วง": two typed dates (either order); both filled → `{ kind: 'range', start, end }`. */
function DateRangeValue(p: ValueProps): JSX.Element {
  const t = useT(dbMessages)
  const locale = useLocale()
  const today = useDbApi().today
  const v = p.filter.value
  const ref = typeof v === 'object' && !Array.isArray(v) && v.kind === 'range' ? v : null
  const [start, setStart] = useState(ref ? dateEditText(ref.start, locale) : '')
  const [end, setEnd] = useState(ref ? dateEditText(ref.end, locale) : '')
  const [error, setError] = useState(false)
  const commit = () => {
    const a = parseDateInput(start, today)
    const b = parseDateInput(end, today)
    if (a === 'invalid' || b === 'invalid') return setError(true)
    setError(false)
    p.onChange(a === null || b === null ? stripValue(p.filter) : { ...p.filter, value: { kind: 'range', start: minISO(a, b), end: maxISO(a, b) } })
  }
  const field = (value: string, set: (s: string) => void, label: string) => (
    <TextField
      size="small"
      sx={{ flex: 1, minWidth: 0 }}
      value={value}
      error={error}
      label={label}
      placeholder={dateEditText(today, locale)}
      onChange={(e) => set(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        keepKeys(e)
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
      }}
      slotProps={{ htmlInput: { inputMode: 'numeric' } }}
    />
  )
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box sx={rowSx}>
        {field(start, setStart, t.filters.rangeStart)}
        {field(end, setEnd, t.filters.rangeEnd)}
      </Box>
      {error ? (
        <Typography role="alert" variant="caption" sx={{ color: 'error.main' }}>
          {t.cells.invalidDate}
        </Typography>
      ) : null}
    </Box>
  )
}

/** Option ids (SELECT / MULTI_SELECT) or instrument ids (the instruments the rows hold, plus those already picked). */
function IdsValue(p: ValueProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).filters
  const value = Array.isArray(p.filter.value) ? p.filter.value : []
  const instrument = p.column.type === 'INSTRUMENT'
  let options: string[]
  if (instrument) {
    const seen = new Set<string>()
    for (const r of api.db.rows) {
      const id = readCell(p.column, r.cells[p.column.id])
      if (typeof id === 'string') seen.add(id)
    }
    for (const id of value) seen.add(id)
    options = [...seen]
  } else options = optionsOf(p.column).map((o) => o.id)
  const label = (id: string): string => {
    if (instrument) {
      const ref = api.db.instruments[id] ?? api.instruments.get(id)
      return ref ? `${ref.symbol} — ${ref.name}` : id
    }
    return optionsOf(p.column).find((o) => o.id === id)?.name ?? id
  }
  return (
    <Autocomplete<string, true, false, false>
      multiple
      size="small"
      options={options}
      value={value.filter((id) => options.includes(id))}
      getOptionLabel={label}
      onChange={(_e, v) => p.onChange(v.length === 0 ? stripValue(p.filter) : { ...p.filter, value: v.slice(0, DB_LIMITS.filterValues) })}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder={t.value}
          onKeyDown={keepKeys}
          slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': t.value } }}
        />
      )}
    />
  )
}
