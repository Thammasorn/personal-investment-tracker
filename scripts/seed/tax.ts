/**
 * Demo seed for TAX: rules for the 2024 tax year too (the demo owner bought tax funds in Dec 2024,
 * so their lots get an unlock date — still unverified starting values, D-11), and user-picked
 * comparison funds for the fund monitor (TAX-05). Idempotent.
 */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { fundPeers } from '@/db/schema'
import { seedTaxYear } from '@/server/core/defaults'
import type { SeedContext } from '../seed-demo'

const PEERS: [string, string][] = [
  ['SCBRMS&P500', 'K-USXNDQRMF'],
  ['K-USXNDQRMF', 'SCBRMS&P500'],
  ['K-TNZ-ThaiESG', 'B-TOP-THAIESG'],
  ['B-TOP-THAIESG', 'K-TNZ-ThaiESG'],
]

export async function seed(ctx: SeedContext): Promise<void> {
  await seedTaxYear(ctx.userId, 2024)
  await db.delete(fundPeers).where(eq(fundPeers.userId, ctx.userId))
  await db
    .insert(fundPeers)
    .values(PEERS.map(([a, b]) => ({ userId: ctx.userId, instrumentId: ctx.instrumentId(a), peerInstrumentId: ctx.instrumentId(b) })))
    .onConflictDoNothing()
}
