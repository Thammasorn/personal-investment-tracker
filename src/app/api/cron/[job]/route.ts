/** External-cron entry: POST /api/cron/{daily|prices|snapshots|rules|dividends|fundamentals|backfill-volume|digest} with `Authorization: Bearer $CRON_SECRET`. */
import { NextResponse } from 'next/server'
import {
  runDaily,
  runDividendRefresh,
  runFundamentalsRefresh,
  runPriceRefresh,
  runRulesForAll,
  runSnapshots,
  runVolumeBackfill,
} from '@/jobs/daily'
import { runDigestIfDue } from '@/server/alerts/digest'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const JOBS: Record<string, () => Promise<unknown>> = {
  daily: runDaily,
  prices: runPriceRefresh,
  snapshots: runSnapshots,
  rules: runRulesForAll,
  dividends: runDividendRefresh,
  fundamentals: runFundamentalsRefresh,
  'backfill-volume': runVolumeBackfill,
  digest: () => runDigestIfDue(),
}

export async function POST(req: Request, ctx: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const { job } = await ctx.params
  const fn = JOBS[job]
  if (!fn) return NextResponse.json({ error: `unknown job ${job}` }, { status: 404 })
  return NextResponse.json({ job, result: await fn() })
}
