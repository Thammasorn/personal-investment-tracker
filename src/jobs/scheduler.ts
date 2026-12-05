/**
 * In-process scheduler (node-cron), started once from instrumentation.ts when
 * ENABLE_SCHEDULER=1. All times are Asia/Bangkok (NFR-06):
 *   06:10 daily        full pipeline — US market has closed (≈04:00–05:00 ICT incl. DST)
 *   12:40 Mon–Fri      prices + snapshots + rules (SET midday break)
 *   18:40 Mon–Fri      full pipeline — SET has closed (16:30) 
 *   22:15 daily        full pipeline — Thai fund NAVs are published in the evening
 *   07:00 Sunday       dividends calendar
 *   every 5 minutes    daily digest check (ALERT-03)
 * Alternative for serverless / external cron: call POST /api/cron/<job> with CRON_SECRET.
 */
import cron from 'node-cron'
import { runDigestIfDue } from '@/server/alerts/digest'
import { runDaily, runDividendRefresh } from './daily'

const g = globalThis as unknown as { __portrackerScheduler?: boolean }

export function startScheduler() {
  if (g.__portrackerScheduler) return
  g.__portrackerScheduler = true
  const tz = { timezone: 'Asia/Bangkok' }
  const safe = (name: string, fn: () => Promise<unknown>) => async () => {
    try {
      await fn()
    } catch (err) {
      console.error(`[scheduler] ${name} failed`, err)
    }
  }
  cron.schedule('10 6 * * *', safe('daily-morning', runDaily), tz)
  cron.schedule('40 12 * * 1-5', safe('daily-midday', runDaily), tz)
  cron.schedule('40 18 * * 1-5', safe('daily-evening', runDaily), tz)
  cron.schedule('15 22 * * *', safe('daily-night', runDaily), tz)
  cron.schedule('0 7 * * 0', safe('dividends', runDividendRefresh), tz)
  cron.schedule('*/5 * * * *', safe('digest', () => runDigestIfDue()), tz)
  console.log('[scheduler] started (Asia/Bangkok)')
}
