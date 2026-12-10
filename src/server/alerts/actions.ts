'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { routes } from '@/lib/routes'
import { action, actionNoInput } from '@/server/action'
import { AppError } from '@/server/errors'
import { NOTIFICATION_FILTERS } from './prefs'
import { sendPushToUser } from './push'

const PAGE_SIZE = 50
import {
  alertRuleInput,
  countUnread,
  deleteAlertRule,
  deliverySettingsInput,
  listNotificationPage,
  listNotifications,
  markNotificationsRead,
  saveAlertRule,
  saveDeliverySettings,
  setAlertRuleEnabled,
  type NotificationView,
} from './service'

/** Data for the bell in the top bar: unread count + the latest few notifications. */
export const getBellAction = actionNoInput(async ({ userId }): Promise<{ unread: number; items: NotificationView[] }> => {
  const [unread, items] = await Promise.all([countUnread(userId), listNotifications(userId, { limit: 8 })])
  return { unread, items }
})

/** Next page / another filter of the notification history (ALERT-02). */
export const listNotificationsAction = action(
  z.object({
    filter: z.enum(NOTIFICATION_FILTERS).default('ALL'),
    before: z.uuid().optional(),
  }),
  async (input, { userId }) => listNotificationPage(userId, { filter: input.filter, before: input.before, limit: PAGE_SIZE }),
)

export const markReadAction = action(z.object({ ids: z.array(z.uuid()).max(200).optional() }), async (input, { userId }) => {
  const n = await markNotificationsRead(userId, input.ids)
  revalidatePath(routes.alerts())
  return { marked: n }
})

export const saveAlertRuleAction = action(alertRuleInput, async (input, { userId }) => {
  const res = await saveAlertRule(userId, input)
  revalidatePath(routes.alerts())
  return res
})

export const setAlertRuleEnabledAction = action(z.object({ id: z.uuid(), enabled: z.boolean() }), async (input, { userId }) => {
  await setAlertRuleEnabled(userId, input.id, input.enabled)
  revalidatePath(routes.alerts())
  return { ok: true }
})

export const deleteAlertRuleAction = action(z.object({ id: z.uuid() }), async (input, { userId }) => {
  await deleteAlertRule(userId, input.id)
  revalidatePath(routes.alerts())
  return { ok: true }
})

export const saveDeliverySettingsAction = action(deliverySettingsInput, async (input, { userId }) => {
  await saveDeliverySettings(userId, input)
  revalidatePath(routes.alerts())
  return { ok: true }
})

/** Sends a test push to the user's devices so they can check that it arrives. */
export const sendTestPushAction = actionNoInput(async ({ userId }) => {
  const res = await sendPushToUser(userId, {
    title: 'Portracker',
    body: 'การแจ้งเตือนทำงานแล้ว 🎉 แตะเพื่อเปิดแอป',
    href: routes.home(),
    tag: 'test',
  })
  if (!res.configured) throw new AppError('UNAVAILABLE', 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า Web Push (VAPID)')
  if (res.devices === 0) throw new AppError('UNAVAILABLE', 'ยังไม่มีอุปกรณ์ที่เปิดรับการแจ้งเตือน')
  if (res.sent === 0) throw new AppError('UNAVAILABLE', 'ส่งไม่สำเร็จ ลองปิดแล้วเปิดการแจ้งเตือนบนอุปกรณ์นี้อีกครั้ง')
  return res
})
