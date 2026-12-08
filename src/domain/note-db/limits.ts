/** Database-in-page limits (NOTE-17) — the single source of the numbers for zod schemas, services and UI. */
export const DB_LIMITS = {
  /** Live rows per database (no virtualised table — keep it small). */
  rows: 500,
  /** Live columns per database, TITLE included. */
  columns: 30,
  views: 10,
  /** Attached databases per note page. */
  databasesPerPage: 20,
  optionsPerColumn: 100,
  /** MULTI_SELECT values per cell. */
  multi: 20,
  dbTitle: 200,
  /** Column, view and option names (trimmed, ≥ 1). */
  name: 100,
  rowTitle: 500,
  /** TEXT / URL / NUMBER / DATE strings. */
  text: 2000,
  sorts: 3,
  filters: 10,
  /** Rows created per createRows call. */
  rowsPerAction: 50,
  /** Row ids per deleteRows call (= the row limit). */
  rowIdsPerAction: 500,
  /** Values in a filter's id list. */
  filterValues: 100,
  widthMin: 80,
  widthMax: 600,
  decimalsMax: 6,
  /** Length of one id inside a MULTI_SELECT cell / INSTRUMENT cell. */
  idMax: 64,
} as const

/** Why a domain call refused: TITLE / LIVE conversion, or a kanban drop that does not fit the column. */
export type DbDomainErrorCode = 'TITLE' | 'LIVE' | 'GROUP_COLUMN' | 'GROUP_KEY'

export class DbDomainError extends Error {
  readonly code: DbDomainErrorCode
  constructor(code: DbDomainErrorCode) {
    super(`database domain: ${code}`)
    this.name = 'DbDomainError'
    this.code = code
  }
}
