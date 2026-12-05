/** Job bookkeeping: every run is recorded in job_runs (settings → system page, MKT-07). */
import { desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { jobRuns } from '@/db/schema'

export async function recordJob<T extends Record<string, unknown> | void>(
  job: string,
  fn: () => Promise<T>,
): Promise<{ ok: boolean; stats?: T; error?: string }> {
  const [row] = await db.insert(jobRuns).values({ job }).returning({ id: jobRuns.id })
  try {
    const stats = await fn()
    await db
      .update(jobRuns)
      .set({ finishedAt: new Date(), ok: true, stats: (stats ?? {}) as Record<string, unknown> })
      .where(eq(jobRuns.id, row!.id))
    return { ok: true, stats }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[job:${job}] failed`, err)
    await db.update(jobRuns).set({ finishedAt: new Date(), ok: false, message }).where(eq(jobRuns.id, row!.id))
    return { ok: false, error: message }
  }
}

export async function lastJobRuns(limit = 30) {
  return db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(limit)
}
