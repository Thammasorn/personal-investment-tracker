/**
 * US economic backdrop (MKT-08 proposed): FRED series → `macro_observations`, read back as
 * `MacroIndicator`s for the ideas page and Claude's context. Refreshed with the daily prices;
 * a failing series is reported and the stored values stay in use (MKT-07).
 */
import { and, eq, gte, inArray, max, sql } from 'drizzle-orm'
import { db } from '@/db'
import { macroObservations } from '@/db/schema'
import { addDays, addYears, todayBkk, type ISODate } from '@/domain/dates'
import { MACRO_SERIES, macroIndicators, type MacroForAi, type MacroIndicator, type MacroKey, type MacroPoint } from '@/domain/macro'
import { D } from '@/domain/money'
import { errorMessage, marketDataMode } from './providers'
import { fredObservations } from './providers/fred'

/** First fill: CPI year-on-year and the Sahm rule need 15+ months; the rest is context. */
export const MACRO_BACKFILL_YEARS = 6
/** Later runs re-read this much, so monthly releases and revisions land. */
export const MACRO_REFRESH_DAYS = 120
/** What the indicators read back: inflation's change over a year needs 25 months of CPI. */
const READ_YEARS = 3

export type MacroRefreshStats = { series: number; written: number; failed: { seriesId: string; error: string }[]; skipped?: string }

async function write(seriesId: string, points: readonly MacroPoint[], source: string): Promise<number> {
  if (points.length === 0) return 0
  const rows = points.map((p) => ({ seriesId, date: p.date, value: D(p.value).toFixed(6), source }))
  for (let i = 0; i < rows.length; i += 1000) {
    await db
      .insert(macroObservations)
      .values(rows.slice(i, i + 1000))
      .onConflictDoUpdate({ target: [macroObservations.seriesId, macroObservations.date], set: { value: sql`excluded.value`, source: sql`excluded.source` } })
  }
  return rows.length
}

/** Stores new / revised observations of every series. Never throws for a source failure. */
export async function refreshMacro(): Promise<MacroRefreshStats> {
  const stats: MacroRefreshStats = { series: MACRO_SERIES.length, written: 0, failed: [] }
  if (marketDataMode() === 'mock') return { ...stats, series: 0, skipped: 'mock mode' }
  const today = todayBkk()
  const ids = MACRO_SERIES.map((s) => s.seriesId)
  const last = new Map(
    (
      await db
        .select({ id: macroObservations.seriesId, last: max(macroObservations.date) })
        .from(macroObservations)
        .where(inArray(macroObservations.seriesId, ids))
        .groupBy(macroObservations.seriesId)
    ).map((r) => [r.id, r.last]),
  )
  // one series at a time: six small requests, and FRED is a public service
  for (const seriesId of ids) {
    const stored = last.get(seriesId)
    const from = stored ? addDays(stored, -MACRO_REFRESH_DAYS) : addYears(today, -MACRO_BACKFILL_YEARS)
    try {
      stats.written += await write(seriesId, await fredObservations(seriesId, from), 'fred')
    } catch (err) {
      stats.failed.push({ seriesId, error: errorMessage(err) })
    }
  }
  return stats
}

/** Stored observations per series id, ascending, from `from` on. */
export async function getMacroObservations(seriesIds: readonly string[], from: ISODate): Promise<Record<string, MacroPoint[]>> {
  const rows = await db
    .select({ id: macroObservations.seriesId, date: macroObservations.date, value: macroObservations.value })
    .from(macroObservations)
    .where(and(inArray(macroObservations.seriesId, [...seriesIds]), gte(macroObservations.date, from)))
    .orderBy(macroObservations.seriesId, macroObservations.date)
  const out: Record<string, MacroPoint[]> = {}
  for (const r of rows) (out[r.id] ??= []).push({ date: r.date, value: Number(r.value) })
  return out
}

/** The indicators as of the latest stored data; `asOf` = the newest observation of any series. */
export async function getMacroIndicators(today: ISODate = todayBkk()): Promise<{ indicators: MacroIndicator[]; asOf: ISODate | null }> {
  const obs = await getMacroObservations(
    MACRO_SERIES.map((s) => s.seriesId),
    addYears(today, -READ_YEARS),
  )
  const indicators = macroIndicators(obs)
  const dates = indicators.map((i) => i.asOf).filter((d): d is ISODate => d !== null)
  return { indicators, asOf: dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null }
}

/** Latest stored date of one series (the system page's freshness table). */
export async function macroLastDate(seriesId: string): Promise<ISODate | null> {
  const [row] = await db.select({ last: max(macroObservations.date) }).from(macroObservations).where(eq(macroObservations.seriesId, seriesId))
  return row?.last ?? null
}

/* ───────────────────────────── for Claude (AI-01 snapshot, IDEA-08 ideas context) ───────────────────────────── */

const AI_TEXT: Record<MacroKey, string> = {
  YIELD_10Y: 'ผลตอบแทนพันธบัตรรัฐบาลสหรัฐฯ อายุ 10 ปี (%)',
  CURVE_10Y2Y: 'ส่วนต่างผลตอบแทนพันธบัตร 10 ปี ลบ 2 ปี (จุด) — ติดลบ = yield curve กลับหัว',
  FED_FUNDS: 'ดอกเบี้ยนโยบาย Fed (effective fed funds rate, %)',
  INFLATION: 'เงินเฟ้อ CPI เทียบเดือนเดียวกันปีก่อน (%) — ข้อมูลรายเดือน',
  UNEMPLOYMENT: 'อัตราว่างงานสหรัฐฯ (%) — ข้อมูลรายเดือน; sahm = ค่าเฉลี่ย 3 เดือนลบจุดต่ำสุดของ 12 เดือนก่อนหน้า (≥ 0.5 = Sahm rule ทำงาน)',
  HY_SPREAD: 'ส่วนต่างดอกเบี้ยหุ้นกู้ high yield เทียบพันธบัตรรัฐบาล (ICE BofA OAS, %)',
}

/** The indicators as plain facts for Claude; null when nothing is stored yet. */
export async function macroForAi(today: ISODate = todayBkk()): Promise<MacroForAi | null> {
  const { indicators, asOf } = await getMacroIndicators(today)
  const known = indicators.filter((i): i is MacroIndicator & { value: number; asOf: ISODate } => i.value !== null && i.asOf !== null)
  if (known.length === 0) return null
  return {
    source: 'FRED',
    as_of: asOf,
    indicators: known.map((i) => ({
      key: i.key,
      series_id: i.seriesId,
      text: AI_TEXT[i.key],
      value: i.value,
      as_of: i.asOf,
      change_1m: i.change1m,
      change_1y: i.change1y,
      ...(i.inverted !== undefined ? { inverted: i.inverted } : {}),
      ...(i.sahm !== undefined ? { sahm: i.sahm } : {}),
    })),
  }
}
