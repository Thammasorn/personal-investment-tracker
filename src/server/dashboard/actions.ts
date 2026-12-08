'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { action } from '@/server/action'
import { decideInboxItem, decideInput, getInboxItem } from './inbox'

/** รับ / ปฏิเสธ / เลื่อน / ทำแล้ว / เปิดใหม่ on an action item (DASH-03, AI-05). */
export const decideAction = action(decideInput, async (input, { userId }) => {
  const res = await decideInboxItem(userId, input)
  // the inbox badge lives in the shell and portfolio colours depend on open actions (BR-05)
  revalidatePath('/', 'layout')
  return res
})

/** One item as it is now — after its drafts were confirmed / cancelled the item itself may have moved on (BR-08). */
export const getInboxItemAction = action(z.object({ id: z.uuid() }), async ({ id }, { userId }) => getInboxItem(userId, id))
