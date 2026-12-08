'use client'
/**
 * What every database view receives (NOTE-17). Data and writes come from useDbApi(); the block computes `rows`
 * (filters + sorts of the view, LIVE values materialised) and owns the row panel.
 */
import type { DbRowDTO, DbViewDTO } from './contract'

export interface DatabaseViewProps {
  view: DbViewDTO
  /** The view's rows after its filters and sorts, LIVE cells materialised (domain withLive + applyView). */
  rows: DbRowDTO[]
  /** All live rows (count "n of m", kanban / calendar quick add). */
  allRows: DbRowDTO[]
  /** Opens a row in the side panel. */
  openRow: (rowId: string) => void
  /** < 600 px: phone layout. */
  narrow: boolean
}

/** Extra items of the toolbar's ⋯ menu for a view type (kanban "จัดกลุ่มตาม", calendar "คอลัมน์วันที่"). */
export interface DatabaseViewMenuProps {
  view: DbViewDTO
  close: () => void
}
