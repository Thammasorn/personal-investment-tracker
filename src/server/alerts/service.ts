/** Notification centre + alert-rule CRUD + delivery settings (ALERT-01/02/04/06). */
import { and, desc, eq, inArray, isNull, notInArray, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { alertRules, instruments, notifications, portfolios, type NotificationPrefs } from '@/db/schema'
import type { AlertRuleType, Currency, Market, NotificationChannel, Severity } from '@/domain/enums'
import { getSettings, updateSettings } from '@/server/core/settings'
import { invalid, notFound } from '@/server/errors'
import { isEmailConfigured } from './email'
import { NOTIFICATION_GROUPS, channelsForGroup, groupKey, isHHmm, kindsOfFilter, namedFilterKinds, type NotificationFilter, type NotificationGroup } from './prefs'
import { countDevices, isPushConfigured, vapidPublicKey } from './push'
import { USER_RULE_TYPES, ruleKeyPrefix, type UserRuleType } from './rules'
import { resolveActions } from '@/server/core/inbox'

/* ───────────── notifications ───────────── */

export type NotificationView = {
  id: string
  kind: string
  severity: Severity
  title: string
  body: string | null
  href: string | null
  read: boolean
  pushed: boolean
  createdAt: string
}

function filterWhere(filter: NotificationFilter | undefined): SQL | undefined {
  if (!filter || filter === 'ALL') return undefined
  if (filter === 'OTHER') return notInArray(notifications.kind, namedFilterKinds())
  return inArray(notifications.kind, kindsOfFilter(filter))
}

export type NotificationPage = { items: NotificationView[]; hasMore: boolean }

/** A page of the notification history, newest first; `before` = the last row of the previous page. */
export async function listNotificationPage(
  userId: string,
  opts: { limit?: number; filter?: NotificationFilter; /** id of the last row already shown */ before?: string } = {},
): Promise<NotificationPage> {
  const limit = Math.max(1, Math.min(200, opts.limit ?? 50))
  // compare in SQL: created_at has microseconds, a JS Date only milliseconds
  const before = opts.before
    ? sql`(${notifications.createdAt}, ${notifications.id}) < (select n2.created_at, n2.id from ${notifications} n2 where n2.id = ${opts.before} and n2.user_id = ${userId})`
    : undefined
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), filterWhere(opts.filter), before))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit + 1)
  return { items: rows.slice(0, limit).map(toView), hasMore: rows.length > limit }
}

function toView(n: typeof notifications.$inferSelect): NotificationView {
  return {
    id: n.id,
    kind: n.kind,
    severity: n.severity,
    title: n.title,
    body: n.body,
    href: n.href,
    read: !!n.readAt,
    pushed: !!n.pushedAt,
    createdAt: n.createdAt.toISOString(),
  }
}

export async function listNotifications(userId: string, opts: { limit?: number; unreadOnly?: boolean } = {}): Promise<NotificationView[]> {
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), opts.unreadOnly ? isNull(notifications.readAt) : undefined))
    .orderBy(desc(notifications.createdAt))
    .limit(opts.limit ?? 100)
  return rows.map(toView)
}

export async function countUnread(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
  return row?.n ?? 0
}

/** Marks the given notifications (or all, when `ids` is omitted) as read. */
export async function markNotificationsRead(userId: string, ids?: string[]): Promise<number> {
  if (ids && ids.length === 0) return 0
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), ids ? inArray(notifications.id, ids) : undefined))
    .returning({ id: notifications.id })
  return rows.length
}

/* ───────────── alert rules ───────────── */

export type AlertRuleView = {
  id: string
  type: AlertRuleType
  origin: 'USER' | 'IPS_DEFAULT'
  enabled: boolean
  urgent: boolean
  /** the one number of the rule: price, % or days — null when the type has none */
  value: number | null
  params: Record<string, number | string | boolean>
  instrument: { id: string; symbol: string; name: string; market: Market; currency: Currency; assetClass: (typeof instruments.$inferSelect)['assetClass'] } | null
  portfolio: { id: string; name: string } | null
  lastTriggeredAt: string | null
  /** a level rule that has fired and is waiting for the value to move back */
  waitingToRearm: boolean
}

const valueOf = (type: string, params: Record<string, unknown>): number | null => {
  const raw = type.startsWith('PRICE_') ? params.price : type === 'DIVIDEND_XD' ? params.daysBefore : (params.pct ?? params.bandPct ?? params.days ?? params.daysBefore)
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw !== '' ? Number(raw) : NaN
  return Number.isFinite(n) ? n : null
}

export async function listAlertRules(userId: string): Promise<AlertRuleView[]> {
  const rows = await db
    .select({ rule: alertRules, inst: instruments, pf: { id: portfolios.id, name: portfolios.name } })
    .from(alertRules)
    .leftJoin(instruments, eq(instruments.id, alertRules.instrumentId))
    .leftJoin(portfolios, eq(portfolios.id, alertRules.portfolioId))
    .where(eq(alertRules.userId, userId))
    .orderBy(alertRules.origin, desc(alertRules.createdAt))
  return rows.map(({ rule, inst, pf }) => ({
    id: rule.id,
    type: rule.type,
    origin: rule.origin,
    enabled: rule.enabled,
    urgent: rule.params.urgent === true,
    value: valueOf(rule.type, rule.params),
    params: rule.params,
    instrument: inst
      ? { id: inst.id, symbol: inst.symbol, name: inst.name, market: inst.market, currency: inst.currency, assetClass: inst.assetClass }
      : null,
    portfolio: pf?.id ? { id: pf.id, name: pf.name } : null,
    lastTriggeredAt: rule.lastTriggeredAt?.toISOString() ?? null,
    waitingToRearm: rule.params._armed === false,
  }))
}

export const alertRuleInput = z.object({
  id: z.uuid().optional(),
  type: z.enum(USER_RULE_TYPES),
  instrumentId: z.uuid().nullish(),
  portfolioId: z.uuid().nullish(),
  /** price (instrument currency) · percent · days before XD */
  value: z.number().finite(),
  urgent: z.boolean().default(false),
  enabled: z.boolean().default(true),
})
export type AlertRuleInput = z.output<typeof alertRuleInput>

function paramsFor(type: UserRuleType, value: number, urgent: boolean): Record<string, number | string | boolean> {
  const base: Record<string, number | string | boolean> = urgent ? { urgent: true } : {}
  if (type === 'PRICE_ABOVE' || type === 'PRICE_BELOW') return { ...base, price: value }
  if (type === 'DIVIDEND_XD') return { ...base, daysBefore: Math.round(value) }
  return { ...base, pct: value }
}

function validateRule(input: AlertRuleInput) {
  const { type, value } = input
  const hasInstrument = !!input.instrumentId
  const hasPortfolio = !!input.portfolioId
  if (hasInstrument && hasPortfolio) throw invalid('เลือกได้อย่างใดอย่างหนึ่ง: หลักทรัพย์ หรือ พอร์ต')
  if (type === 'PRICE_ABOVE' || type === 'PRICE_BELOW') {
    if (!hasInstrument) throw invalid('เลือกหลักทรัพย์ที่ต้องการเตือน', { instrumentId: 'เลือกหลักทรัพย์' })
    if (value <= 0) throw invalid('ราคาต้องมากกว่า 0', { value: 'ราคาต้องมากกว่า 0' })
  } else if (type === 'DIVIDEND_XD') {
    if (hasPortfolio) throw invalid('เตือน XD ตั้งได้กับหลักทรัพย์เท่านั้น')
    if (value < 0 || value > 30) throw invalid('จำนวนวันต้องอยู่ระหว่าง 0–30', { value: '0–30 วัน' })
  } else {
    if (value <= 0 || value > 100) throw invalid('เปอร์เซ็นต์ต้องอยู่ระหว่าง 0–100', { value: '0–100%' })
    if (type === 'DRAWDOWN_PCT' && !hasInstrument && !hasPortfolio)
      throw invalid('เลือกหลักทรัพย์หรือพอร์ตที่ต้องการเตือน', { instrumentId: 'เลือกหลักทรัพย์หรือพอร์ต' })
  }
}

/** Creates or updates one of the user's own rules. Editing re-arms the rule. */
export async function saveAlertRule(userId: string, input: AlertRuleInput): Promise<{ id: string }> {
  validateRule(input)
  if (input.portfolioId) {
    const [pf] = await db
      .select({ id: portfolios.id })
      .from(portfolios)
      .where(and(eq(portfolios.id, input.portfolioId), eq(portfolios.userId, userId)))
    if (!pf) throw notFound('ไม่พบพอร์ตนี้')
  }
  if (input.instrumentId) {
    const [inst] = await db.select({ id: instruments.id }).from(instruments).where(eq(instruments.id, input.instrumentId))
    if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
  }
  const values = {
    type: input.type,
    instrumentId: input.instrumentId ?? null,
    portfolioId: input.portfolioId ?? null,
    params: paramsFor(input.type, input.value, input.urgent),
    enabled: input.enabled,
  }
  if (input.id) {
    const [existing] = await db
      .select()
      .from(alertRules)
      .where(and(eq(alertRules.id, input.id), eq(alertRules.userId, userId)))
    if (!existing) throw notFound('ไม่พบกฎแจ้งเตือนนี้')
    if (existing.origin !== 'USER') throw invalid('กฎนี้สร้างจากแผนการลงทุน (IPS) — แก้ไขได้ที่หน้ากลยุทธ์ของพอร์ต')
    await db.update(alertRules).set(values).where(eq(alertRules.id, input.id))
    // the old condition no longer exists → its open cards go away; the rule starts fresh
    await resolveActions(userId, ruleKeyPrefix(input.id), [])
    return { id: input.id }
  }
  const [row] = await db
    .insert(alertRules)
    .values({ userId, ...values, origin: 'USER' })
    .returning({ id: alertRules.id })
  return { id: row!.id }
}

/** On/off switch — allowed for IPS-generated rules too (ALERT-05). */
export async function setAlertRuleEnabled(userId: string, id: string, enabled: boolean): Promise<void> {
  const rows = await db
    .update(alertRules)
    .set({ enabled })
    .where(and(eq(alertRules.id, id), eq(alertRules.userId, userId)))
    .returning({ id: alertRules.id, origin: alertRules.origin })
  if (rows.length === 0) throw notFound('ไม่พบกฎแจ้งเตือนนี้')
  if (!enabled && rows[0]!.origin === 'USER') await resolveActions(userId, ruleKeyPrefix(id), [])
}

export async function deleteAlertRule(userId: string, id: string): Promise<void> {
  const [existing] = await db
    .select({ origin: alertRules.origin })
    .from(alertRules)
    .where(and(eq(alertRules.id, id), eq(alertRules.userId, userId)))
  if (!existing) throw notFound('ไม่พบกฎแจ้งเตือนนี้')
  if (existing.origin !== 'USER') throw invalid('กฎที่มาจากแผนการลงทุนลบไม่ได้ — ปิดการใช้งานแทนได้')
  await db.delete(alertRules).where(eq(alertRules.id, id))
  await resolveActions(userId, ruleKeyPrefix(id), [])
}

/* ───────────── delivery settings ───────────── */

export type DeliverySettings = {
  groups: { group: NotificationGroup; push: boolean; email: boolean }[]
  digestTime: string
  quietStart: string | null
  quietEnd: string | null
  maxPushPerDay: number
  pushConfigured: boolean
  emailConfigured: boolean
  vapidPublicKey: string | null
  devices: number
}

export async function getDeliverySettings(userId: string): Promise<DeliverySettings> {
  const [settings, devices] = await Promise.all([getSettings(userId), countDevices(userId)])
  return {
    groups: NOTIFICATION_GROUPS.map((group) => {
      const ch = channelsForGroup(settings.notificationPrefs, group)
      return { group, push: ch.includes('PUSH'), email: ch.includes('EMAIL') }
    }),
    digestTime: settings.digestTime,
    quietStart: settings.quietStart,
    quietEnd: settings.quietEnd,
    maxPushPerDay: settings.maxPushPerDay,
    pushConfigured: isPushConfigured(),
    emailConfigured: isEmailConfigured(),
    vapidPublicKey: isPushConfigured() ? vapidPublicKey() : null,
    devices,
  }
}

const hhmm = z.string().refine(isHHmm, 'เวลาไม่ถูกต้อง (HH:mm)')

export const deliverySettingsInput = z.object({
  groups: z.array(z.object({ group: z.enum(NOTIFICATION_GROUPS), push: z.boolean(), email: z.boolean() })),
  digestTime: hhmm,
  quietStart: hhmm.nullable(),
  quietEnd: hhmm.nullable(),
  maxPushPerDay: z.number().int().min(0).max(50),
})
export type DeliverySettingsInput = z.output<typeof deliverySettingsInput>

export async function saveDeliverySettings(userId: string, input: DeliverySettingsInput): Promise<void> {
  const settings = await getSettings(userId)
  const channels: NotificationPrefs['channels'] = { ...(settings.notificationPrefs?.channels ?? {}) }
  for (const g of input.groups) {
    const list: NotificationChannel[] = ['IN_APP']
    if (g.push) list.push('PUSH')
    if (g.email) list.push('EMAIL')
    channels[groupKey(g.group)] = list
  }
  const quiet = input.quietStart && input.quietEnd ? { quietStart: input.quietStart, quietEnd: input.quietEnd } : { quietStart: null, quietEnd: null }
  await updateSettings(userId, {
    notificationPrefs: { ...settings.notificationPrefs, channels },
    digestTime: input.digestTime,
    maxPushPerDay: input.maxPushPerDay,
    ...quiet,
  })
}
