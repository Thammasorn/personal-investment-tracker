/** AI-07 / AI-10: the user's expected report cadence (settings `aiSchedule`), merged over defaults. */
import { resolveSchedule, type AiScheduleMap } from '@/domain/ai-report'
import { getSettings, updateSettings } from '@/server/core/settings'

export async function getAiSchedule(userId: string): Promise<AiScheduleMap> {
  return resolveSchedule((await getSettings(userId)).aiSchedule)
}

export async function saveAiSchedule(userId: string, schedule: Partial<AiScheduleMap>): Promise<AiScheduleMap> {
  const merged = resolveSchedule({ ...(await getAiSchedule(userId)), ...schedule })
  await updateSettings(userId, { aiSchedule: merged })
  return merged
}
