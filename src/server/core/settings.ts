import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { userSettings } from '@/db/schema'
import { resolveThresholds, type ThresholdValues } from '@/domain/defaults'

export type Settings = typeof userSettings.$inferSelect & { resolvedThresholds: ThresholdValues }

/** Settings row (created on demand) with thresholds merged over product defaults. */
export async function getSettings(userId: string): Promise<Settings> {
  let [row] = await db.select().from(userSettings).where(eq(userSettings.userId, userId))
  if (!row) {
    await db.insert(userSettings).values({ userId }).onConflictDoNothing()
    ;[row] = await db.select().from(userSettings).where(eq(userSettings.userId, userId))
  }
  return { ...row!, resolvedThresholds: resolveThresholds(row!.thresholds) }
}

export async function updateSettings(
  userId: string,
  patch: Partial<Omit<typeof userSettings.$inferInsert, 'userId'>>,
): Promise<void> {
  await getSettings(userId)
  await db.update(userSettings).set(patch).where(eq(userSettings.userId, userId))
}
