/**
 * The daily pipeline (MKT-06, NFR-01, G3):
 *   prices + FX + dividends → snapshots → rules (action inbox)
 * Safe to run any number of times a day — every step is idempotent.
 */
import { db } from '@/db'
import { user } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import { runRules } from '@/server/core/rules'
import { rebuildSnapshots } from '@/server/core/snapshots'
import { refreshDividends, refreshFx, refreshPrices } from '@/server/market'
import { recordJob } from './run'

export async function runPriceRefresh() {
  return recordJob('prices', async () => {
    const fx = await refreshFx()
    const prices = await refreshPrices()
    return { fxWritten: fx.written, fxError: fx.error, ...prices, failed: prices.failed.slice(0, 20) }
  })
}

export async function runDividendRefresh() {
  return recordJob('dividends', async () => refreshDividends())
}

export async function runSnapshots() {
  return recordJob('snapshots', async () => {
    const users = await db.select({ id: user.id }).from(user)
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
