/**
 * The daily pipeline (MKT-06, NFR-01, G3):
 *   prices + FX + dividends → snapshots → rules (action inbox)
 * Safe to run any number of times a day — every step is idempotent.
 */
import { and, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, user } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import { runRules } from '@/server/core/rules'
import { rebuildSnapshots } from '@/server/core/snapshots'
import { refreshDividends, refreshFx, refreshPrices, trackedInstrumentIds } from '@/server/market'
import { refreshCompanyEvents } from '@/server/market/company-events'
import { refreshFundamentals } from '@/server/market/fundamentals'
import { refreshMacro } from '@/server/market/macro'
import { refreshRegimeIndices } from '@/server/market/regime'
import { recordJob } from './run'

export async function runPriceRefresh() {
  return recordJob('prices', async () => {
    const fx = await refreshFx()
    const prices = await refreshPrices()
    // extras for the ideas page (IDEA-02 / IDEA-04): never at the cost of the price run
    const regime = await refreshRegimeIndices().catch((err) => ({ error: String(err) }))
    const fundamentals = await refreshFundamentals({ maxPerRun: FUNDAMENTALS_PER_RUN }).catch((err) => ({ error: String(err) }))
    // US economic series (MKT-08 proposed) and earnings / dividend dates (MKT-03, MKT-05)
    const macro = await refreshMacro().catch((err) => ({ error: String(err) }))
    const companyEvents = await refreshCompanyEvents().catch((err) => ({ error: String(err) }))
    return { fxWritten: fx.written, fxError: fx.error, ...prices, failed: prices.failed.slice(0, 20), regime, fundamentals, macro, companyEvents }
  })
}

/** Statements are topped up a few symbols per price run (oldest first), so no run is slow. */
const FUNDAMENTALS_PER_RUN = 12

/** Company statements for every tracked stock that is due (IDEA-02). */
export async function runFundamentalsRefresh() {
  return recordJob('fundamentals', async () => refreshFundamentals())
}

/** Days of bars the lenses read — re-fetched once to fill `price_history.volume` on old rows. */
const VOLUME_BACKFILL_DAYS = 420

/** One-off after the volume column was added: re-reads ~14 months of bars for listed instruments. */
export async function runVolumeBackfill() {
  return recordJob('backfill-volume', async () => {
    const ids = await trackedInstrumentIds()
    if (ids.length === 0) return { instruments: 0, pricesWritten: 0, failed: [] }
    const listed = await db
      .select({ id: instruments.id })
      .from(instruments)
      .where(and(inArray(instruments.id, ids), inArray(instruments.market, ['US', 'SET', 'MAI'])))
    const stats = await refreshPrices({ instrumentIds: listed.map((r) => r.id), backfillDays: VOLUME_BACKFILL_DAYS })
    return { ...stats, failed: stats.failed.slice(0, 20) }
  })
}

export async function runDividendRefresh() {
  return recordJob('dividends', async () => refreshDividends())
}

export async function runSnapshots() {
  return recordJob('snapshots', async () => {
    const users = await db.select({ id: user.id }).from(user)
    // rewrites the last 10 days; older rows are rewritten too whenever they no longer match the
    // recomputed series (back-filled / replaced prices, FX corrections) — see rebuildSnapshots
    const from = addDays(todayBkk(), -10)
    let rows = 0
    for (const u of users) rows += (await rebuildSnapshots(u.id, { from })).rows
    return { users: users.length, rows }
  })
}

export async function runRulesForAll() {
  return recordJob('rules', async () => {
    const users = await db.select({ id: user.id }).from(user)
    const out: Record<string, unknown> = {}
    for (const u of users) out[u.id] = await runRules(u.id)
    return { users: users.length, results: out }
  })
}

/** Everything, in order. */
export async function runDaily() {
  const prices = await runPriceRefresh()
  const snapshots = await runSnapshots()
  const rules = await runRulesForAll()
  return { prices, snapshots, rules }
}
