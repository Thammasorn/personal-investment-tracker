/**
 * Search + sort for the tables of the app — pure helpers, shared by every table through
 * `useTableView` in `@/ui`. Sorting works on plain display values (numbers / strings / ISO dates),
 * never on money that still needs arithmetic.
 */

export type SortDir = 'asc' | 'desc'
export type SortState<K extends string = string> = { key: K; dir: SortDir }
export type SortValue = string | number | null | undefined
/** One getter per sortable column: the value that column is ordered by. */
export type SortAccessors<T, K extends string = string> = Record<K, (row: T) => SortValue>

const isBlank = (v: SortValue) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))

/** Numbers by size, text by Thai/English alphabet ("SCB2" before "SCB10"). */
export function compareValues(a: Exclude<SortValue, null | undefined>, b: Exclude<SortValue, null | undefined>): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'th', { numeric: true, sensitivity: 'base' })
}

/**
 * Returns a sorted copy (the input itself when `sort` is null = the table's own default order).
 * Rows without a value ("–") always stay at the bottom, whichever direction is chosen; ties keep
 * their original order.
 */
export function sortRows<T, K extends string>(rows: readonly T[], sort: SortState<K> | null, accessors: SortAccessors<T, K>): T[] {
  if (!sort) return rows as T[]
  const get = accessors[sort.key]
  if (!get) return rows as T[]
  const sign = sort.dir === 'asc' ? 1 : -1
  return rows
    .map((row, i) => ({ row, i, v: get(row) }))
    .sort((x, y) => {
      const xb = isBlank(x.v)
      const yb = isBlank(y.v)
      if (xb || yb) return xb && yb ? x.i - y.i : xb ? 1 : -1
      return sign * compareValues(x.v as string | number, y.v as string | number) || x.i - y.i
    })
    .map((x) => x.row)
}

/**
 * What a click on a column header does: first click sorts (`firstDir`: biggest first for numbers,
 * A→Z for text), the second flips the direction, the third goes back to the default order.
 */
export function nextSort<K extends string>(current: SortState<K> | null, key: K, firstDir: SortDir = 'asc'): SortState<K> | null {
  if (!current || current.key !== key) return { key, dir: firstDir }
  if (current.dir === firstDir) return { key, dir: firstDir === 'asc' ? 'desc' : 'asc' }
  return null
}

const norm = (s: string) => s.toLocaleLowerCase('en-US').normalize('NFC')

/** Every word of the query must appear somewhere in the row's texts (case-insensitive, Thai works). */
export function matchesQuery(texts: readonly (string | number | null | undefined)[], query: string): boolean {
  const terms = norm(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return true
  const hay = norm(texts.filter((x) => x !== null && x !== undefined).join(' \u0001 '))
  return terms.every((term) => hay.includes(term))
}

export function filterRows<T>(rows: readonly T[], query: string, texts: (row: T) => readonly (string | number | null | undefined)[]): T[] {
  if (!query.trim()) return rows as T[]
  return rows.filter((r) => matchesQuery(texts(r), query))
}
