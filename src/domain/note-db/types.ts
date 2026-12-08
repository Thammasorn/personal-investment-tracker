/**
 * Database-in-page types (NOTE-17). Ported from planner-system's database domain; single user, so no PERSON column.
 * Portracker additions: INSTRUMENT (cell = instrument id) and LIVE (read-only, derived from an INSTRUMENT column and
 * the latest prices / holdings — never stored; the client materialises it with `withLive` before applying views).
 */
import type { ISODate } from '../dates'

export type { ISODate }

export const DB_COLUMN_TYPES = [
  'TITLE',
  'TEXT',
  'NUMBER',
  'SELECT',
  'MULTI_SELECT',
  'DATE',
  'CHECKBOX',
  'URL',
  'INSTRUMENT',
  'LIVE',
] as const
export type DbColumnType = (typeof DB_COLUMN_TYPES)[number]

export const DB_VIEW_TYPES = ['TABLE', 'KANBAN', 'CALENDAR'] as const
export type DbViewType = (typeof DB_VIEW_TYPES)[number]

/** A DATE cell holding a range — `start ≤ end`; a single date stays a plain string. */
export interface DateRangeValue {
  start: ISODate
  end: ISODate
}

/**
 * TEXT / URL / NUMBER (canonical decimal string) / DATE (ISODate) / SELECT (option id) / INSTRUMENT (instrument id)
 * = string; DATE range = { start, end }; MULTI_SELECT (option ids) = string[]; CHECKBOX = true (unchecked = no key).
 */
export type CellValue = string | string[] | true | DateRangeValue

/** Option colours = the pastel palette keys (`pastel.*` in the theme). */
export const OPTION_COLORS = ['grey', 'lavender', 'sky', 'mint', 'butter', 'peach', 'coral', 'pink', 'lilac'] as const
export type OptionColor = (typeof OPTION_COLORS)[number]

export interface SelectOption {
  id: string
  name: string
  color: OptionColor
}
export interface SelectConfig {
  options: SelectOption[]
}
/** NUMBER display: decimals 0..6 or null (= as stored). */
export interface NumberConfig {
  decimals: number | null
  thousands: boolean
}

/** What a LIVE column shows of the instrument in its source INSTRUMENT column. */
export const LIVE_FIELDS = ['price', 'dayChangePct', 'quantity', 'valueThb', 'unrealizedThb', 'unrealizedPct'] as const
export type LiveField = (typeof LIVE_FIELDS)[number]
export interface LiveConfig {
  sourceColumnId: string
  field: LiveField
}

export type ColumnConfig = SelectConfig | NumberConfig | LiveConfig | Record<string, never>

export interface DbColumnModel {
  id: string
  type: DbColumnType
  name: string
  config: ColumnConfig
  position: string
}

/** `cells` values are `unknown`: stored shapes are read tolerantly (readCell). */
export interface DbRowModel {
  id: string
  title: string
  cells: Record<string, unknown>
  /** Manual order (tie-break after the view's sorts). */
  position: string
}

export type FilterOp =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'isEmpty'
  | 'isNotEmpty'
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'isAnyOf'
  | 'isNoneOf'
  | 'hasAnyOf'
  | 'hasAllOf'
  | 'hasNoneOf'
  | 'is'
  | 'before'
  | 'after'
  | 'onOrAfter'
  | 'onOrBefore'
  | 'within'
  | 'checked'
  | 'unchecked'

/** Date filter reference: a fixed date or "today" (resolved with DbCtx.today). */
export type DateRef = { kind: 'date'; date: ISODate } | { kind: 'today' }
/** `within` reference: a fixed inclusive range. */
export interface DateRangeRef {
  kind: 'range'
  start: ISODate
  end: ISODate
}
export interface ViewFilter {
  columnId: string
  op: FilterOp
  value?: string | string[] | DateRef | DateRangeRef
}
export interface ViewSort {
  columnId: string
  dir: 'ASC' | 'DESC'
}

export interface ViewConfig {
  hiddenColumnIds?: string[]
  columnWidths?: Record<string, number>
  sorts?: ViewSort[]
  filters?: ViewFilter[]
  groupByColumnId?: string
  hideEmptyGroups?: boolean
  dateColumnId?: string
  cardColumnIds?: string[]
}

/** How an INSTRUMENT cell reads as text (symbol) — supplied by the caller. */
export interface InstrumentRef {
  symbol: string
  name: string
}

export interface DbCtx {
  today: ISODate
  collator?: Intl.Collator
  /** INSTRUMENT ids → symbol / name (display, sort, conversion). Missing → the id is shown. */
  instruments?: ReadonlyMap<string, InstrumentRef>
}

/** Live values per instrument, as canonical decimal strings (null = unknown / not held). */
export type LiveValues = Partial<Record<LiveField, string | null>>
