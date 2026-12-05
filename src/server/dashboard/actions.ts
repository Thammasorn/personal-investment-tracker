'use server'
import { revalidatePath } from 'next/cache'
import { action } from '@/server/action'
import { decideInboxItem, decideInput } from './inbox'

/** รับ / ปฏิเสธ / เลื่อน / ทำแล้ว / เปิดใหม่ on an action item (DASH-03, AI-05). */
export const decideAction = action(decideInput, async (input, { userId }) => {
  const res = await decideInboxItem(userId, input)
  // the inbox badge lives in the shell and portfolio colours depend on open actions (BR-05)
  revalidatePath('/', 'layout')
  return res
})
