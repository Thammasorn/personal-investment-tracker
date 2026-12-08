// Shared fixtures for the NOTE-17 database-in-page domain tests (src/domain/note-db). Not a test file (no suite).
import type { DbColumnModel, DbCtx, DbRowModel, InstrumentRef, SelectOption } from '../note-db'

export const TODAY = '2026-11-02'

export const INST_PTT = 'i-ptt'
export const INST_VOO = 'i-voo'
export const INST_AAPL = 'i-aapl'

export const INSTRUMENTS = new Map<string, InstrumentRef>([
  [INST_PTT, { symbol: 'PTT', name: 'ปตท.' }],
  [INST_VOO, { symbol: 'VOO', name: 'Vanguard S&P 500 ETF' }],
  [INST_AAPL, { symbol: 'AAPL', name: 'Apple Inc.' }],
])

export const ctx: DbCtx = { today: TODAY, instruments: INSTRUMENTS }

export const OPT_TODO: SelectOption = { id: 'o-todo', name: 'ยังไม่เริ่ม', color: 'grey' }
export const OPT_DOING: SelectOption = { id: 'o-doing', name: 'กำลังทำ', color: 'sky' }
export const OPT_DONE: SelectOption = { id: 'o-done', name: 'เสร็จ', color: 'mint' }

let n = 0
export function col(type: DbColumnModel['type'], over: Partial<DbColumnModel> = {}): DbColumnModel {
  n += 1
  const config: DbColumnModel['config'] =
    type === 'SELECT' || type === 'MULTI_SELECT'
      ? { options: [OPT_TODO, OPT_DOING, OPT_DONE] }
      : type === 'NUMBER'
        ? { decimals: null, thousands: true }
        : {}
  return {
    id: `c-${type.toLowerCase()}-${n}`,
    type,
    name: type,
    config,
    position: `a${n}`,
    ...over,
  }
}

/** A LIVE column showing `field` of the instrument in `source`. */
export function liveCol(
  source: Pick<DbColumnModel, 'id'>,
  field:
    | 'price'
    | 'dayChangePct'
    | 'quantity'
    | 'valueThb'
    | 'unrealizedThb'
    | 'unrealizedPct' = 'price',
  over: Partial<DbColumnModel> = {},
): DbColumnModel {
  return col('LIVE', { config: { sourceColumnId: source.id, field }, ...over })
}

export function row(
  id: string,
  cells: Record<string, unknown> = {},
  over: Partial<DbRowModel> = {},
): DbRowModel {
  return { id, title: id, cells, position: 'a0', ...over }
}
