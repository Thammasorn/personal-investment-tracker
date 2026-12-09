'use client'
/**
 * The read view of one cell for every column type (NOTE-17): option chips with names, NUMBER through formatNumberCell
 * (display only), dates "5 ธ.ค. 2026", ☑/☐ with a text name, links (new tab, http/https/mailto only), INSTRUMENT as a
 * chip linking to the instrument page, LIVE values (price in the instrument's currency, % coloured by sign, THB amounts
 * masked in privacy mode) and the row title with 📄 when the row has a body. Shared by the table, cards and the panel.
 */
import Box from '@mui/material/Box'
import type { JSX } from 'react'
import { formatNumberCell, isDbUrl, liveConfigOf, numberConfigOf, optionsOf, readCell, rowValue } from '@/domain/note-db'
import type { Currency } from '@/domain/enums'
import type { DateRangeValue, LiveField } from '@/domain/note-db/types'
import { useLocale, useT } from '@/i18n/client'
import { formatQty } from '@/lib/format'
import { Money, Pct } from '@/ui'
import type { DbColumnDTO, DbRowDTO } from '../contract'
import { useDbApi } from '../data/api'
import { dbMessages } from '../messages'
import { BodyMark, CheckMark, InstrumentChip, OptionChip } from './Chips'
import { dateDisplayText } from './date-text'

export interface CellDisplayProps {
  column: Pick<DbColumnDTO, 'id' | 'type' | 'config'>
  /** LIVE cells must already be materialised (the rows a view receives are). */
  row: Pick<DbRowDTO, 'title' | 'cells' | 'hasBody'>
  /** 'line' = one line (cards); 'wrap' = TEXT wraps inside the column (table); 'block' = wraps (panel). */
  layout?: 'line' | 'wrap' | 'block'
  /** Untitled rows show "ไม่มีชื่อ" (default true). */
  showUntitled?: boolean
}

const lineSx = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const
const wrapSx = { minWidth: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } as const

/** LIVE fields that reveal amounts of the portfolio (privacy mode masks them). */
export const PRIVATE_LIVE_FIELDS: ReadonlySet<LiveField> = new Set(['valueThb', 'unrealizedThb', 'quantity'])

export function CellDisplay({ column, row, layout = 'line', showUntitled = true }: CellDisplayProps): JSX.Element | null {
  const t = useT(dbMessages)
  const locale = useLocale()
  const v = rowValue(row, column)
  const textSx = layout === 'line' ? lineSx : wrapSx
  switch (column.type) {
    case 'TITLE':
      return (
        <>
          {v === null ? (
            showUntitled ? (
              <Box component="span" sx={{ ...lineSx, color: 'text.secondary' }}>
                {t.table.untitledRow}
              </Box>
            ) : null
          ) : (
            <Box component="span" sx={layout === 'block' ? wrapSx : lineSx}>
              {v as string}
            </Box>
          )}
          {row.hasBody ? <BodyMark /> : null}
        </>
      )
    case 'CHECKBOX':
      return <CheckMark checked={v === true} />
    case 'LIVE':
      return v === null ? null : <LiveValue column={column} row={row} value={v as string} layout={layout} />
    default:
      break
  }
  if (v === null) return null
  switch (column.type) {
    case 'TEXT':
      return (
        <Box component="span" sx={textSx}>
          {v as string}
        </Box>
      )
    case 'NUMBER':
      // right-aligned in a column of numbers (table, cards); a property list (panel) starts where every value starts
      return (
        <Box component="span" className="tnum" sx={{ display: 'block', width: '100%', textAlign: layout === 'block' ? 'left' : 'right', ...lineSx }}>
          {formatNumberCell(v as string, numberConfigOf(column))}
        </Box>
      )
    case 'DATE':
      return (
        <Box component="span" sx={lineSx}>
          {dateDisplayText(v as string | DateRangeValue, locale)}
        </Box>
      )
    case 'URL': {
      const url = v as string
      return isDbUrl(url) ? (
        <Box
          component="a"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          title={t.cells.openLink}
          onClick={(e) => e.stopPropagation()}
          sx={{ ...(layout === 'block' ? wrapSx : lineSx), color: 'primary.main', textDecoration: 'underline', textUnderlineOffset: 2 }}
        >
          {url}
        </Box>
      ) : (
        <Box component="span" sx={lineSx}>
          {url}
        </Box>
      )
    }
    case 'SELECT':
    case 'MULTI_SELECT': {
      const byId = new Map(optionsOf(column).map((o) => [o.id, o]))
      const ids = Array.isArray(v) ? v : [v as string]
      return (
        <Box component="span" sx={{ display: 'flex', flexWrap: layout === 'line' ? 'nowrap' : 'wrap', alignItems: 'center', gap: 0.5, minWidth: 0, overflow: 'hidden' }}>
          {ids.map((id) => {
            const o = byId.get(id)
            return o ? <OptionChip key={id} option={o} /> : null
          })}
        </Box>
      )
    }
    case 'INSTRUMENT':
      return <InstrumentValue id={v as string} />
    default:
      return null
  }
}

function InstrumentValue({ id }: { id: string }): JSX.Element {
  const api = useDbApi()
  const ref = api.db.instruments[id] ?? api.instruments.get(id)
  return <InstrumentChip id={id} symbol={ref?.symbol ?? id} {...(ref?.name ? { name: ref.name } : {})} />
}

const asCurrency = (c: string | undefined): Currency => (c === 'USD' ? 'USD' : 'THB')

/** Decimals a price shows: 2, or up to 4 when stored (fund NAVs). */
function priceDp(v: string): number {
  const frac = v.split('.')[1]?.length ?? 0
  return Math.min(4, Math.max(2, frac))
}

/** A LIVE value, read-only, by field. The instrument's currency comes from the row's source INSTRUMENT cell. */
function LiveValue(p: {
  column: Pick<DbColumnDTO, 'id' | 'type' | 'config'>
  row: Pick<DbRowDTO, 'cells'>
  value: string
  layout: 'line' | 'wrap' | 'block'
}): JSX.Element | null {
  const api = useDbApi()
  const cfg = liveConfigOf(p.column)
  if (!cfg) return null
  const n = Number(p.value)
  const align = p.layout === 'block' ? 'left' : 'right'
  const wrapProps = PRIVATE_LIVE_FIELDS.has(cfg.field) ? { 'data-private': true } : {}
  let body: JSX.Element
  switch (cfg.field) {
    case 'price': {
      const src = api.db.columns.find((c) => c.id === cfg.sourceColumnId)
      const id = src ? readCell(src, p.row.cells[src.id]) : null
      const currency = asCurrency(typeof id === 'string' ? api.db.instruments[id]?.currency : undefined)
      body = <Money value={p.value} currency={currency} dp={priceDp(p.value)} private={false} />
      break
    }
    case 'dayChangePct':
    case 'unrealizedPct':
      body = <Pct value={n} colored />
      break
    case 'quantity':
      body = (
        <Box component="span" className="tnum">
          {formatQty(p.value)}
        </Box>
      )
      break
    case 'valueThb':
      body = <Money value={p.value} currency="THB" />
      break
    case 'unrealizedThb':
      body = <Money value={p.value} currency="THB" colored sign />
      break
  }
  return (
    <Box component="span" {...wrapProps} sx={{ display: 'block', width: '100%', textAlign: align, ...lineSx }}>
      {body}
    </Box>
  )
}
