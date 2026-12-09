'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { LENSES } from '@/domain/lenses'
import { IDEA_NOTE_MAX, MAX_STYLES } from '@/domain/stock-ideas'
import { routes } from '@/lib/routes'
import { action } from '@/server/action'
import { AppError } from '@/server/errors'
import { refreshFundamentals } from '@/server/market/fundamentals'
import { dismissIdea, followIdea, reopenIdea, saveIdeaAsNote, saveIdeaSettings } from './store'

const ideaId = z.object({ id: z.string().uuid() })

function refresh() {
  revalidatePath(routes.ideas())
  revalidatePath(routes.inbox())
}

/** IDEA-07: follow the idea — the instrument joins "หุ้นที่ติดตาม" (created on the spot when new). */
export const followIdeaAction = action(ideaId, async ({ id }, { userId }) => {
  const r = await followIdea(userId, id)
  refresh()
  revalidatePath(routes.watch())
  return r
})

/** IDEA-07 / NOTE-06: keep the idea as an IDEA note. */
export const saveIdeaNoteAction = action(ideaId, async ({ id }, { userId }) => {
  const r = await saveIdeaAsNote(userId, id)
  refresh()
  revalidatePath(routes.noteIdeas())
  return r
})

export const dismissIdeaAction = action(ideaId, async ({ id }, { userId }) => {
  await dismissIdea(userId, id)
  refresh()
})

export const reopenIdeaAction = action(ideaId, async ({ id }, { userId }) => {
  await reopenIdea(userId, id)
  refresh()
})

/** IDEA-05: "สไตล์ของฉัน". */
export const saveIdeaStylesAction = action(
  z.object({ styles: z.array(z.enum(LENSES)).max(MAX_STYLES), note: z.string().trim().max(IDEA_NOTE_MAX).nullable().optional() }),
  async (input, { userId }) => {
    const r = await saveIdeaSettings(userId, input)
    revalidatePath(routes.ideas())
    return r
  },
)

/** IDEA-02: "ดึงข้อมูลงบ" for one instrument (new names get statements with the next daily run anyway). */
export const refreshFundamentalsAction = action(z.object({ instrumentId: z.string().uuid() }), async ({ instrumentId }) => {
  const r = await refreshFundamentals({ instrumentIds: [instrumentId], force: true })
  if (r.failed[0]) throw new AppError('UNAVAILABLE', `ดึงข้อมูลงบไม่สำเร็จ: ${r.failed[0].error} — ระบบจะลองใหม่ให้เองในรอบถัดไป`)
  revalidatePath(routes.ideas())
  revalidatePath(routes.instrument(instrumentId))
  return { updated: r.updated }
})
