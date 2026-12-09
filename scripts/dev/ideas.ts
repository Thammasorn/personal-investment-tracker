/** Prints the demo owner's ideas board: market regime, lens fit per stock, Claude's ideas. `npx tsx --env-file=.env scripts/dev/ideas.ts` */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { user } from '@/db/schema'
import { computeIdeasBoard } from '@/server/ideas/lenses'
import { listStockIdeas } from '@/server/ideas/store'

async function main() {
  const email = process.argv[2] ?? 'demo@portracker.local'
  const [u] = await db.select().from(user).where(eq(user.email, email))
  if (!u) throw new Error(`no user ${email}`)
  const board = await computeIdeasBoard(u.id)
  console.log(`as of ${board.today} · prices as of ${board.priceAsOf} · styles ${board.settings.styles.join(', ') || '—'}`)
  for (const r of board.regimes) {
    console.log(`\n${r.market} ${r.indexSymbol}: ${r.state} (${r.passed}/${r.known}) as of ${r.asOf}`)
    for (const c of r.checks) console.log(`   ${c.state.padEnd(7)} ${c.label.en}${c.value === null ? '' : ` = ${c.value}`}`)
  }
  console.log()
  for (const r of board.rows) {
    const fits = r.lenses.map((l) => `${l.lens.slice(0, 3)} ${l.passed}/${l.known}/${l.total} ${l.fit}`).join(' · ')
    console.log(`${r.symbol.padEnd(8)} ${r.held ? 'held' : 'foll'} mom12-1 ${String(r.mom12_1 ?? '–').padStart(7)} rs ${String(r.rsPercentile ?? '–').padStart(3)} stmts ${r.fundamentals.asOf ?? (r.fundamentals.available ? 'none' : 'n/a')} | ${fits}`)
  }
  console.log()
  for (const i of await listStockIdeas(u.id)) console.log(`idea ${i.symbol} (${i.market}) ${i.status} — ${i.headline}`)
  process.exit(0)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
