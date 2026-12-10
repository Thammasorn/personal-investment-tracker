'use client'
import ClearOutlinedIcon from '@mui/icons-material/ClearOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import SouthOutlinedIcon from '@mui/icons-material/SouthOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TableCell, { type TableCellProps } from '@mui/material/TableCell'
import TableSortLabel from '@mui/material/TableSortLabel'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useState, type ReactNode } from 'react'
import { defineMessages } from '@/i18n'
import { useT } from '@/i18n/client'
import { filterRows, nextSort, sortRows, type SortAccessors, type SortDir, type SortState, type SortValue } from '@/lib/table'
import { EmptyState } from './Cards'

const messages = defineMessages({
  th: {
    search: 'ค้นหาในตาราง',
    sortBy: 'เรียงตาม',
    defaultOrder: 'ลำดับเดิม',
    flip: 'สลับลำดับ (น้อย ↔ มาก)',
    shown: (shown: number, total: number) => `แสดง ${shown} จาก ${total} รายการ`,
    noMatch: (q: string) => `ไม่พบรายการที่ตรงกับ “${q}”`,
    noMatchDesc: 'ลองพิมพ์ให้สั้นลง หรือล้างคำค้นเพื่อดูทั้งหมด',
    clear: 'ล้างคำค้น',
  },
  en: {
    search: 'Search this table',
    sortBy: 'Sort by',
    defaultOrder: 'Default order',
    flip: 'Flip the order (low ↔ high)',
    shown: (shown: number, total: number) => `Showing ${shown} of ${total}`,
    noMatch: (q: string) => `Nothing matches “${q}”`,
    noMatchDesc: 'Try a shorter word, or clear the search to see everything.',
    clear: 'Clear search',
  },
})

/** What `<SortCell>` needs — `useTableView` gives it; a server-sorted table can build its own. */
export type SortControl<K extends string = string> = {
  sort: SortState<K> | null
  toggle: (key: K) => void
}

export type TableView<T, K extends string = string> = SortControl<K> & {
  /** filtered + sorted rows to render */
  rows: T[]
  /** number of rows before searching */
  total: number
  q: string
  setQ: (q: string) => void
  setSort: (sort: SortState<K> | null) => void
  /** pick a column from the "sort by" list (null = default order) */
  choose: (key: K | null) => void
}

const firstValue = <T,>(rows: readonly T[], get: (row: T) => SortValue) => {
  for (const r of rows) {
    const v = get(r)
    if (v !== null && v !== undefined && v !== '') return v
  }
  return undefined
}

/**
 * Search + sort state for one table.
 *
 *   const view = useTableView(rows, {
 *     sort: { symbol: (h) => h.symbol, value: (h) => h.valueThb },
 *     search: (h) => [h.symbol, h.name],
 *   })
 *   <TableToolbar view={view} sortOptions={[{ key: 'symbol', label: t.hSymbol }, …]} />
 *   <SortCell view={view} col="value" align="right">{t.hValue}</SortCell>
 *   {view.rows.map(…)}   {view.rows.length === 0 && <NoMatch view={view} />}
 *
 * Without a chosen sort the rows keep the order they came in. The first click on a number column
 * shows the biggest first, on a text column A→Z (`descFirst` overrides, e.g. for dates).
 */
export function useTableView<T, K extends string>(
  rows: readonly T[],
  opts: {
    sort: SortAccessors<T, K>
    search?: (row: T) => readonly (string | number | null | undefined)[]
    initial?: SortState<NoInfer<K>> | null
    /** text / date columns whose first click should be Z→A / newest first */
    descFirst?: readonly NoInfer<K>[]
  },
): TableView<T, K> {
  const { sort: accessors, search, descFirst } = opts
  const [sort, setSort] = useState<SortState<K> | null>(opts.initial ?? null)
  const [q, setQ] = useState('')
  const shown = sortRows(search ? filterRows(rows, q, search) : rows, sort, accessors)
  const firstDir = (key: K): SortDir => (descFirst?.includes(key) || typeof firstValue(rows, accessors[key]) === 'number' ? 'desc' : 'asc')
  return {
    rows: shown,
    total: rows.length,
    q,
    setQ,
    sort,
    setSort,
    toggle: (key) => setSort((cur) => nextSort(cur, key, firstDir(key))),
    choose: (key) => setSort((cur) => (key === null ? null : cur?.key === key ? cur : { key, dir: firstDir(key) })),
  }
}

/** A header label that sorts the table when clicked — use `<SortCell>` unless one cell holds two of them. */
export function SortLabel<K extends string>({ view, col, children }: { view: SortControl<K>; col: K; children: ReactNode }) {
  const active = view.sort?.key === col
  return (
    <TableSortLabel
      active={active}
      direction={active ? view.sort!.dir : 'asc'}
      onClick={() => view.toggle(col)}
      data-sort={col}
      sx={{
        // the arrow only takes room on the column that is sorted, so headers stay as narrow as before
        '& .MuiTableSortLabel-icon': { display: active ? 'block' : 'none', fontSize: 15, mx: 0.25 },
        '&:hover, &:focus-visible': { color: 'text.primary' },
        '&.Mui-active': { color: 'text.primary', fontWeight: 700 },
      }}
    >
      {children}
    </TableSortLabel>
  )
}

/** A `<TableCell>` for the header row whose label sorts the table when clicked. */
export function SortCell<K extends string>({
  view,
  col,
  children,
  ...cell
}: Omit<TableCellProps, 'sortDirection'> & { view: SortControl<K>; col: K; children: ReactNode }) {
  return (
    <TableCell {...cell} sortDirection={view.sort?.key === col ? view.sort.dir : false}>
      <SortLabel view={view} col={col}>
        {children}
      </SortLabel>
    </TableCell>
  )
}

/** Fewer rows than this are easy to scan by eye — the search box would only add noise. */
export const SEARCH_MIN_ROWS = 6

/**
 * The row above a table: search box, "showing x of y", and — on phones, where tables turn into
 * stacked cards without a header row — a "sort by" picker (`sortOptions`).
 */
export function TableToolbar<T, K extends string>({
  view,
  placeholder,
  sortOptions,
  searchable = view.total >= SEARCH_MIN_ROWS,
  sortAlways,
  flush,
  children,
}: {
  view: TableView<T, K>
  placeholder?: string
  sortOptions?: readonly { key: K; label: string }[]
  searchable?: boolean
  /** show the "sort by" picker on desktop too (card lists that have no header row at all) */
  sortAlways?: boolean
  /** inside a card that already pads its body: no side padding, no divider line */
  flush?: boolean
  /** extra controls at the right end */
  children?: ReactNode
}) {
  const t = useT(messages)
  const canSort = !!sortOptions?.length && view.total > 1
  if (!searchable && !canSort && !children) return null
  const sortDisplay = sortAlways ? 'flex' : ({ xs: 'flex', md: 'none' } as const)
  return (
    <Stack
      direction="row"
      data-testid="table-toolbar"
      sx={{
        display: searchable || children ? 'flex' : sortDisplay,
        // gap, not spacing: the controls wrap onto a second line on phones
        gap: 1,
        px: flush ? 0 : { xs: 2, md: 2.5 },
        // phones: the trailing control stays clear of the quick-add FAB column (the shell sets the gutter while the FAB shows)
        pr: flush ? { xs: 'var(--pt-fab-gutter, 0px)', md: 0 } : { xs: 'max(16px, var(--pt-fab-gutter, 0px))', md: 2.5 },
        pt: flush ? 0 : 1.25,
        pb: 1.25,
        alignItems: 'center',
        flexWrap: 'wrap',
        borderBottom: flush ? 0 : '1px solid var(--pt-border)',
        '@media print': { display: 'none' },
      }}
    >
      {searchable && (
        <TextField
          placeholder={placeholder ?? t.search}
          value={view.q}
          onChange={(e) => view.setQ(e.target.value)}
          // type="search" brings the browser's own ✕ — hide it, the clear button below does that job
          sx={{ flex: '1 1 180px', maxWidth: { sm: 300 }, '& input::-webkit-search-cancel-button': { display: 'none' } }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchOutlinedIcon fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: view.q ? (
                <InputAdornment position="end">
                  <IconButton size="small" edge="end" onClick={() => view.setQ('')} aria-label={t.clear}>
                    <ClearOutlinedIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : undefined,
            },
            htmlInput: { 'aria-label': placeholder ?? t.search, maxLength: 80, type: 'search', enterKeyHint: 'search' },
          }}
        />
      )}
      {canSort && (
        <Stack direction="row" spacing={0.25} sx={{ display: sortDisplay, alignItems: 'center', flex: { xs: '1 1 150px', sm: '0 0 auto' } }}>
          <TextField
            select
            value={view.sort?.key ?? ''}
            onChange={(e) => view.choose((e.target.value as K) || null)}
            sx={{ minWidth: 130 }}
            slotProps={{
              select: { displayEmpty: true, renderValue: (v) => (v ? sortOptions!.find((o) => o.key === v)?.label : `${t.sortBy}…`) },
              htmlInput: { 'aria-label': t.sortBy },
            }}
          >
            <MenuItem value="">{t.defaultOrder}</MenuItem>
            {sortOptions!.map((o) => (
              <MenuItem key={o.key} value={o.key}>
                {o.label}
              </MenuItem>
            ))}
          </TextField>
          <Tooltip title={t.flip}>
            <span>
              <IconButton
                size="small"
                disabled={!view.sort}
                onClick={() => view.sort && view.setSort({ key: view.sort.key, dir: view.sort.dir === 'asc' ? 'desc' : 'asc' })}
                aria-label={t.flip}
              >
                <SouthOutlinedIcon fontSize="small" sx={{ transition: 'transform .15s', transform: view.sort?.dir === 'asc' ? 'rotate(180deg)' : 'none' }} />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
      )}
      {view.q.trim() && (
        <Typography variant="caption" color="text.secondary" className="tnum" sx={{ whiteSpace: 'nowrap' }} aria-live="polite">
          {t.shown(view.rows.length, view.total)}
        </Typography>
      )}
      {children && <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>{children}</Box>}
    </Stack>
  )
}

/** Shown instead of the rows when the search finds nothing. */
export function NoMatch<T, K extends string>({ view }: { view: TableView<T, K> }) {
  const t = useT(messages)
  return (
    <EmptyState
      compact
      icon="🔍"
      title={t.noMatch(view.q.trim())}
      description={t.noMatchDesc}
      action={
        <Button size="small" onClick={() => view.setQ('')}>
          {t.clear}
        </Button>
      }
    />
  )
}
