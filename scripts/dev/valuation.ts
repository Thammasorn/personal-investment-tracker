/** Debug: `npx tsx --env-file=.env scripts/dev/valuation.ts` prints the demo user's valuation summary. */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { user } from '@/db/schema'
import { computeValuation } from '@/server/core/valuation'

async function main() {
  const [u] = await db.select().from(user).where(eq(user.email, process.argv[2] ?? 'demo@portracker.local'))
  if (!u) throw new Error('user not found')
  const t0 = Date.now()
  const v = await computeValuation(u.id)
  console.log(`computed in ${Date.now() - t0} ms · today ${v.today} · USDTHB ${v.usdThb} · priceAsOf ${v.priceAsOf}`)
  console.log('TOTAL', v.total)
  for (const p of v.portfolios) {
    console.log(
      `\n${p.name} [${p.type}] value ${p.valueThb} cost ${p.costThb} unreal ${p.unrealizedThb} (${p.unrealizedPct}%) cash ${p.cash} dd ${p.drawdownPct}% day ${p.day.pct}% mtd ${p.mtd.pct}% ytd ${p.ytd.pct}%`,
    )
    for (const h of p.holdings)
      console.log(
        `   ${h.symbol.padEnd(14)} qty ${String(h.quantity).padEnd(10)} px ${String(h.price).padEnd(9)} val ${String(h.valueThb).padEnd(12)} w ${String(h.weightPct).padEnd(6)}% unreal ${h.unrealizedPct}% dd ${h.drawdownPct}%`,
      )
  }
  if (v.warnings.length) console.log('warnings', v.warnings)
  process.exit(0)
}
main()
