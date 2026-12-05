/** `npx tsx --env-file=.env scripts/dev/run-rules.ts` — runs every module's rule evaluator for all users (no price fetch). */
import { runRulesForAll } from '@/jobs/daily'

runRulesForAll()
  .then((r) => {
    console.log(JSON.stringify(r, null, 2).slice(0, 2000))
    process.exit(r.ok ? 0 : 1)
  })
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
