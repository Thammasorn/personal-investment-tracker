/**
 * Database cell values (NOTE-17): server validation, tolerant reads and display text. A cell absent from `cells`
 * is empty; the row title lives in `row.title`. LIVE cells are never stored — `withLive` materialises them.
 */
import { dateValueText, isDateRangeValue, isISODate } from './date'
import { DB_LIMITS } from './limits'
import { isCanonicalDecimal } from './number'
import { isDbUrl } from './url'
import type {
  CellValue,
  DateRangeValue,
  DbColumnModel,
  DbCtx,
  DbRowModel,
  LiveConfig,
  LiveValues,
  NumberConfig,
  SelectOption,
} from './types'
import { LIVE_FIELDS } from './types'

/** What the cell functions need of a column (DTOs with more fields fit). */
export type DbColumnLike = Pick<DbColumnModel, 'id' | 'type' | 'config'>

export type CellRejectReason =
  | 'TITLE'
  | 'READONLY'
  | 'TYPE'
  | 'TOO_LONG'
  | 'NOT_CANONICAL'
  | 'URL'
  | 'UNKNOWN_OPTION'
  | 'DUPLICATE'
  | 'TOO_MANY'
  | 'DATE'

export type NormalizeCellResult = { ok: true; value: CellValue | null } | { ok: false; reason: CellRejectReason }

/** The options of a SELECT / MULTI_SELECT column; a malformed config reads as none. */
export function optionsOf(col: Pick<DbColumnModel, 'config'>): readonly SelectOption[] {
  const options = (col.config as { options?: unknown }).options
  return Array.isArray(options) ? (options as SelectOption[]) : []
}

/** Option names are unique per column, compared trimmed and case-insensitively. */
export function optionKey(name: string): string {
  return name.trim().toLocaleLowerCase()
}

/** Indexes of options whose name repeats an earlier option's name. */
export function duplicateOptionIndexes(options: readonly Pick<SelectOption, 'name'>[]): number[] {
  const seen = new Set<string>()
  const out: number[] = []
  options.forEach((o, i) => {
    const k = optionKey(o.name)
    if (seen.has(k)) out.push(i)
    else seen.add(k)
  })
  return out
}

/** The NUMBER display config with defaults (decimals as stored, thousands on). */
export function numberConfigOf(col: Pick<DbColumnModel, 'config'>): NumberConfig {
  const c = col.config as Partial<NumberConfig>
  return {
    decimals: typeof c.decimals === 'number' ? c.decimals : null,
    thousands: typeof c.thousands === 'boolean' ? c.thousands : true,
  }
}

/** The LIVE config, or null when malformed. */
export function liveConfigOf(col: Pick<DbColumnModel, 'type' | 'config'>): LiveConfig | null {
  if (col.type !== 'LIVE') return null
  const c = col.config as Partial<LiveConfig>
  return typeof c.sourceColumnId === 'string' && (LIVE_FIELDS as readonly string[]).includes(c.field ?? '')
    ? { sourceColumnId: c.sourceColumnId, field: c.field! }
    : null
}

/** `""`, `[]`, `false`, `null` (and undefined) mean "no key". */
export function isEmptyCell(v: unknown): boolean {
  return v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && v.length === 0)
}

const fail = (reason: CellRejectReason): NormalizeCellResult => ({ ok: false, reason })
const okv = (value: CellValue | null): NormalizeCellResult => ({ ok: true, value })

function idList(input: unknown, max: number): { ids: string[] } | { reason: CellRejectReason } {
  if (!Array.isArray(input) || !input.every((x) => typeof x === 'string' && x !== '')) return { reason: 'TYPE' }
  const ids = input as string[]
  if (new Set(ids).size !== ids.length) return { reason: 'DUPLICATE' }
  if (ids.length > max) return { reason: 'TOO_MANY' }
  return { ids }
}

/**
 * Server validation of one cell against the column's **current** type and options. Empty → `null` (delete the
 * key). TITLE never lives in `cells`; LIVE is read-only. NUMBER must already be canonical (the client parses).
 * INSTRUMENT existence / ownership is checked by the service.
 */
export function normalizeCellInput(col: DbColumnLike, input: unknown): NormalizeCellResult {
  if (col.type === 'TITLE') return fail('TITLE')
  if (col.type === 'LIVE') return fail('READONLY')
  const value = typeof input === 'string' ? input.trim() : input
  if (isEmptyCell(value)) return okv(null)
  if (col.type === 'DATE' && typeof value === 'object' && !Array.isArray(value))
    return isDateRangeValue(value) ? okv({ start: value.start, end: value.end }) : fail('DATE')
  switch (col.type) {
    case 'TEXT':
    case 'URL':
    case 'NUMBER':
    case 'DATE':
    case 'SELECT':
    case 'INSTRUMENT': {
      if (typeof value !== 'string') return fail('TYPE')
      if (value.length > DB_LIMITS.text) return fail('TOO_LONG')
      if (col.type === 'URL' && !isDbUrl(value)) return fail('URL')
      if (col.type === 'NUMBER' && !isCanonicalDecimal(value)) return fail('NOT_CANONICAL')
      if (col.type === 'DATE' && !isISODate(value)) return fail('DATE')
      if (col.type === 'SELECT' && !optionsOf(col).some((o) => o.id === value)) return fail('UNKNOWN_OPTION')
      if (col.type === 'INSTRUMENT' && value.length > DB_LIMITS.idMax) return fail('TOO_LONG')
      return okv(value)
    }
    case 'CHECKBOX':
      return value === true ? okv(true) : fail('TYPE')
    case 'MULTI_SELECT': {
      const r = idList(value, DB_LIMITS.multi)
      if ('reason' in r) return fail(r.reason)
      const known = new Set(optionsOf(col).map((o) => o.id))
      return r.ids.every((id) => known.has(id)) ? okv(r.ids) : fail('UNKNOWN_OPTION')
    }
  }
}

function uniqueStrings(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))]
}

/**
 * Tolerant read of a stored cell: wrong shapes → null, unknown (deleted) option ids dropped, duplicates dropped,
 * an empty list → null. TITLE values are not in `cells` (use rowValue). LIVE reads the materialised number.
 */
export function readCell(col: DbColumnLike, stored: unknown): CellValue | null {
  if (stored === undefined || stored === null) return null
  switch (col.type) {
    case 'TITLE':
      return null
    case 'TEXT':
    case 'URL':
    case 'INSTRUMENT':
      return typeof stored === 'string' && stored.trim() !== '' ? stored : null
    case 'NUMBER':
    case 'LIVE':
      return typeof stored === 'string' && isCanonicalDecimal(stored) ? stored : null
    case 'DATE':
      if (typeof stored === 'string') return isISODate(stored) ? stored : null
      return isDateRangeValue(stored) ? { start: stored.start, end: stored.end } : null
    case 'CHECKBOX':
      return stored === true ? true : null
    case 'SELECT':
      return typeof stored === 'string' && optionsOf(col).some((o) => o.id === stored) ? stored : null
    case 'MULTI_SELECT': {
      const known = new Set(optionsOf(col).map((o) => o.id))
      const ids = uniqueStrings(stored).filter((id) => known.has(id))
      return ids.length ? ids : null
    }
  }
}

/** The value of `col` in `row`: TITLE → the title (blank → null), otherwise readCell. */
export function rowValue(row: Pick<DbRowModel, 'title' | 'cells'>, col: DbColumnLike): CellValue | null {
  if (col.type === 'TITLE') return row.title.trim() !== '' ? row.title : null
  return readCell(col, row.cells[col.id])
}

const JOIN = ', '
const CHECK_MARK = '✓'

/**
 * Display text: option names joined `, `, `✓`, canonical numbers, ISO dates (a range: `2026-11-03 → 2026-11-07`),
 * INSTRUMENT → symbol (the id when unknown). Empty → `''`.
 */
export function cellText(col: DbColumnLike, value: unknown, ctx: Pick<DbCtx, 'instruments'> = {}): string {
  if (col.type === 'TITLE') return typeof value === 'string' ? value : ''
  const v = readCell(col, value)
  if (v === null) return ''
  switch (col.type) {
    case 'CHECKBOX':
      return CHECK_MARK
    case 'SELECT':
    case 'MULTI_SELECT': {
      const byId = new Map(optionsOf(col).map((o) => [o.id, o.name]))
      return (Array.isArray(v) ? v : [v as string]).map((id) => byId.get(id)!).join(JOIN)
    }
    case 'INSTRUMENT':
      return ctx.instruments?.get(v as string)?.symbol ?? (v as string)
    case 'DATE':
      return dateValueText(v as string | DateRangeValue)
    default:
      return v as string
  }
}

/**
 * Rows with every LIVE column materialised from `live` (instrument id → values) through its source INSTRUMENT cell,
 * so sorting / filtering / display treat it like a NUMBER. Rows without LIVE columns are returned as they are.
 */
export function withLive<R extends DbRowModel>(
  rows: readonly R[],
  cols: readonly DbColumnLike[],
  live: ReadonlyMap<string, LiveValues>,
): R[] {
  const byId = new Map(cols.map((c) => [c.id, c]))
  const lives = cols.flatMap((c) => {
    const cfg = liveConfigOf(c)
    const src = cfg ? byId.get(cfg.sourceColumnId) : undefined
    return cfg && src?.type === 'INSTRUMENT' ? [{ col: c, src, field: cfg.field }] : []
  })
  if (lives.length === 0) return [...rows]
  return rows.map((r) => {
    const cells = { ...r.cells }
    for (const { col, src, field } of lives) {
      const id = readCell(src, r.cells[src.id])
      const v = id === null ? null : (live.get(id as string)?.[field] ?? null)
      if (v !== null && isCanonicalDecimal(v)) cells[col.id] = v
      else delete cells[col.id]
    }
    return { ...r, cells }
  })
}
