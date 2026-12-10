/**
 * FRED — Federal Reserve Bank of St. Louis economic data (MKT-08 proposed). Official, free.
 *
 *   with FRED_API_KEY   api.stlouisfed.org/fred/series/observations (JSON; key is free at
 *                       fredaccount.stlouisfed.org/apikeys, ~120 requests a minute)
 *   without a key       fred.stlouisfed.org/graph/fredgraph.csv — the site's own CSV download
 *
 * Both answer one series per request. Missing days are "." (JSON) or an empty cell (CSV) and are
 * skipped. Not instrument prices — stored in `macro_observations` by `@/server/market/macro`.
 */
import { isValidISODate, type ISODate } from '@/domain/dates'
import type { MacroPoint } from '@/domain/macro'
import { fetchJson, fetchText } from './http'
import { ProviderError } from './types'

const API_URL = 'https://api.stlouisfed.org/fred/series/observations'
const CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv'

export function fredApiKey(): string | null {
  return process.env.FRED_API_KEY?.trim() || null
}

export type FredObservationsResponse = { observations?: { date?: string; value?: string }[] }

const point = (date: string | undefined, raw: string | undefined): MacroPoint | null => {
  if (!date || !isValidISODate(date) || raw === undefined) return null
  const s = raw.trim()
  if (s === '' || s === '.') return null
  const value = Number(s)
  return Number.isFinite(value) ? { date, value } : null
}

export function parseFredJson(json: FredObservationsResponse): MacroPoint[] {
  return (json.observations ?? []).flatMap((o) => point(o.date, o.value) ?? [])
}

/** `observation_date,DGS10` header, then `2026-11-25,4.85` rows. */
export function parseFredCsv(csv: string): MacroPoint[] {
  const lines = csv.trim().split(/\r?\n/)
  const header = lines.shift() ?? ''
  if (!/^(observation_date|DATE),/i.test(header)) throw new ProviderError(`unexpected FRED CSV header: ${header.slice(0, 40)}`)
  return lines.flatMap((line) => {
    const [date, value] = line.split(',')
    return point(date?.trim(), value) ?? []
  })
}

/** Observations of `seriesId` dated `from` or later, ascending. */
export async function fredObservations(seriesId: string, from: ISODate): Promise<MacroPoint[]> {
  const key = fredApiKey()
  const points = key
    ? parseFredJson(
        await fetchJson<FredObservationsResponse>(
          `${API_URL}?${new URLSearchParams({ series_id: seriesId, api_key: key, file_type: 'json', observation_start: from })}`,
          { timeoutMs: 20_000 },
        ),
      )
    : parseFredCsv(await fetchText(`${CSV_URL}?${new URLSearchParams({ id: seriesId, cosd: from })}`, { timeoutMs: 20_000 }))
  return points.filter((p) => p.date >= from).sort((a, b) => (a.date < b.date ? -1 : 1))
}
