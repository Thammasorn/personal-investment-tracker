/** Debug: `npx tsx --env-file=.env scripts/dev/goal-chance.ts [email]` prints each goal's risk model and Monte Carlo chance (GOAL-09). */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { user } from '@/db/schema'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { getGoalRiskModels, getGoalSummaries, goalChance } from '@/server/goals'

async function main() {
  const [u] = await db.select().from(user).where(eq(user.email, process.argv[2] ?? 'demo@portracker.local'))
  if (!u) throw new Error('user not found')
  const [v, settings] = await Promise.all([computeValuation(u.id), getSettings(u.id)])
  const goals = await getGoalSummaries(u.id, v)
  const t0 = Date.now()
  const models = await getGoalRiskModels(u.id, goals, v, settings)
  console.log(`risk models in ${Date.now() - t0} ms · today ${v.today} · risk level ${settings.riskLevel ?? '—'}`)
  for (const g of goals) {
    const m = models.get(g.id)
    console.log(`\n${g.name} · target ${g.targetAmount} by ${g.targetDate} · now ${g.currentValueThb} · monthly ${g.monthlyContribution} · slider ${g.expectedReturnPct}% · ${g.verdict}`)
    if (!m) {
      console.log('   (no linked money)')
      continue
    }
    console.log(`   source ${m.source} · return ${m.returnPct}% · vol ${m.volPct}% · cap ${m.riskCapPct}% · growth ${m.growthPct}% · bad year ${m.badYearPct}%`)
    console.log(`   mix ${m.mix.map((x) => `${x.group} ${x.weightPct.toFixed(1)}%`).join(' · ')}`)
    for (const gr of m.groups.filter((x) => m.mix.some((y) => y.group === x.group)))
      console.log(`   ${gr.group.padEnd(12)} cma ${gr.cma.returnPct}/${gr.cma.volPct} hist ${gr.hist ? `${gr.hist.returnPct}/${gr.hist.volPct} (${gr.hist.months}m)` : '—'} → ${gr.returnPct}/${gr.volPct}`)
    const t1 = Date.now()
    const c = goalChance(g, m, v.today)
    console.log(`   chance ${c.successPct}% · p10 ${c.p10Thb} p50 ${c.p50Thb} p90 ${c.p90Thb} · need ${c.requiredMonthlyForConfidence}/mo for ${m.confidencePct}% · events short ${c.eventShortfallPct}% · dd p10 ${c.drawdownP10Pct}% · overCap ${c.overCap} (${Date.now() - t1} ms)`)
  }
  process.exit(0)
}
main()
