/** `npm run jobs:daily` — runs the daily pipeline once from the command line. */
import { runDaily } from '@/jobs/daily'

runDaily()
  .then((r) => {
    console.log(JSON.stringify(r, null, 2))
    process.exit(0)
  })
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
