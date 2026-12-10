/**
 * Notification preferences — pure helpers (no IO) shared by the dispatcher, the digest and
 * the settings UI (ALERT-02/03/04).
 *
 * Channel model
 *  - IN_APP is always on: every notification is stored and shown in the notification centre.
 *  - PUSH / EMAIL are chosen per notification *group* (a handful of plain-language groups
 *    instead of 20+ technical kinds). A per-kind key in `notificationPrefs.channels` still
 *    wins over the group key, so other code may store finer settings.
 *  - Only CRITICAL notifications are delivered immediately; everything else waits for the
 *    one daily digest (ALERT-03).
 */
import type { NotificationPrefs } from '@/db/schema'
import { BANGKOK_TZ } from '@/domain/dates'
import type { NotificationChannel, Severity } from '@/domain/enums'

export const DIGEST_KIND = 'DAILY_DIGEST'

export const NOTIFICATION_GROUPS = [
  'DIGEST',
  'PORTFOLIO',
  'PRICE',
  'DIVIDEND',
  'BUCKETS',
  'TAX',
  'AI',
  'REVIEW',
  'SYSTEM',
] as const
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number]

const KIND_GROUP: Record<string, NotificationGroup> = {
  [DIGEST_KIND]: 'DIGEST',
  REBALANCE: 'PORTFOLIO',
  DRAWDOWN: 'PORTFOLIO',
  HYGIENE: 'PORTFOLIO',
  DCA_DUE: 'PORTFOLIO',
  GOAL_EVENT: 'PORTFOLIO',
  GOAL_SPLIT_REVIEW: 'PORTFOLIO',
  GLIDE_DOWN: 'PORTFOLIO',
  PENDING_TRANSACTION: 'PORTFOLIO',
  DRIFT_BAND: 'PORTFOLIO',
  PRICE_ALERT: 'PRICE',
  WATCHLIST_HIT: 'PRICE',
  DIVIDEND: 'DIVIDEND',
  DIVIDEND_XD: 'DIVIDEND',
  BUCKET_SHORTFALL: 'BUCKETS',
  BUCKET_CONTRIBUTION: 'BUCKETS',
  BUCKET_DUE: 'BUCKETS',
  BUCKET_PLACEMENT: 'BUCKETS',
  TAX_ROOM: 'TAX',
  TAX_CHECKLIST: 'TAX',
  TAX_ROOM_YEAR_END: 'TAX',
  SWITCH_FUND: 'TAX',
  AI_RECOMMENDATION: 'AI',
  AI_STALE: 'AI',
  STOCK_IDEAS: 'AI',
  AI_REPORT_NEW: 'AI',
  THESIS_REVIEW: 'REVIEW',
  THESIS_REVIEW_DUE: 'REVIEW',
  REVIEW_DUE: 'REVIEW',
  DATA_STALE: 'SYSTEM',
}

export function groupOf(kind: string): NotificationGroup {
  return KIND_GROUP[kind] ?? 'SYSTEM'
}

/** Filter chips of the notification history: a few plain categories + everything else. */
export const NOTIFICATION_FILTERS = ['ALL', 'PRICE', 'DIVIDEND', 'DIGEST', 'AI', 'OTHER'] as const
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number]
const NAMED_FILTER_GROUPS = ['PRICE', 'DIVIDEND', 'DIGEST', 'AI'] as const satisfies readonly NotificationGroup[]

/** Known kinds that belong to a named filter (OTHER = every kind not listed by the named filters). */
export function kindsOfFilter(filter: Exclude<NotificationFilter, 'ALL' | 'OTHER'>): string[] {
  return Object.keys(KIND_GROUP).filter((k) => KIND_GROUP[k] === filter)
}

/** All kinds covered by the named filters — the complement is "อื่น ๆ". */
export function namedFilterKinds(): string[] {
  return NAMED_FILTER_GROUPS.flatMap((g) => kindsOfFilter(g))
}

export function filterOfKind(kind: string): NotificationFilter {
  const g = groupOf(kind)
  return (NAMED_FILTER_GROUPS as readonly string[]).includes(g) ? (g as NotificationFilter) : 'OTHER'
}

/** Key under which a group's channels are stored in `notificationPrefs.channels`. */
export const groupKey = (g: NotificationGroup) => `G_${g}`

const DEFAULT_CHANNELS: NotificationChannel[] = ['IN_APP', 'PUSH']
/** The digest also goes out by email as soon as SMTP is configured (D-08). */
const DEFAULT_DIGEST_CHANNELS: NotificationChannel[] = ['IN_APP', 'PUSH', 'EMAIL']

export function defaultChannels(group: NotificationGroup): NotificationChannel[] {
  return group === 'DIGEST' ? DEFAULT_DIGEST_CHANNELS : DEFAULT_CHANNELS
}

/** Effective channels of a group (IN_APP is always included). */
export function channelsForGroup(prefs: NotificationPrefs | null | undefined, group: NotificationGroup): NotificationChannel[] {
  return withInApp(prefs?.channels?.[groupKey(group)] ?? defaultChannels(group))
}

/** Effective channels of a notification kind: kind key → group key → default. */
export function channelsFor(prefs: NotificationPrefs | null | undefined, kind: string): NotificationChannel[] {
  const own = prefs?.channels?.[kind]
  return own ? withInApp(own) : channelsForGroup(prefs, groupOf(kind))
}

function withInApp(list: NotificationChannel[]): NotificationChannel[] {
  return list.includes('IN_APP') ? list : ['IN_APP', ...list]
}

/* ───────────── time helpers (Asia/Bangkok, NFR-06) ───────────── */

const HHMM = new Intl.DateTimeFormat('en-GB', { timeZone: BANGKOK_TZ, hour: '2-digit', minute: '2-digit', hour12: false })

/** 'HH:mm' wall-clock time in Bangkok. */
export function hhmmBkk(now: Date): string {
  const s = HHMM.format(now)
  return s.startsWith('24') ? `00${s.slice(2)}` : s
}

export const isHHmm = (s: string | null | undefined): s is string => !!s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)

export function minutesOf(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
}

/**
 * True when `hhmm` falls inside [start, end). The window may wrap midnight (22:00 → 07:00).
 * No window (either bound missing, or start === end) → never quiet.
 */
export function inQuietHours(hhmm: string, start: string | null | undefined, end: string | null | undefined): boolean {
  if (!isHHmm(start) || !isHHmm(end) || start === end) return false
  const t = minutesOf(hhmm)
  const s = minutesOf(start)
  const e = minutesOf(end)
  return s < e ? t >= s && t < e : t >= s || t < e
}

/** The instant at which the Bangkok calendar day of `now` began (Bangkok is UTC+7, no DST). */
export function bkkDayStart(now: Date): Date {
  const shifted = new Date(now.getTime() + 7 * 3_600_000)
  shifted.setUTCHours(0, 0, 0, 0)
  return new Date(shifted.getTime() - 7 * 3_600_000)
}

/* ───────────── delivery decision ───────────── */

export type PushDecision =
  /** deliver now */
  | 'SEND'
  /** not urgent → waits for the daily digest (ALERT-03) */
  | 'DIGEST'
  /** the user switched push off for this kind (ALERT-02) */
  | 'OFF'
  /** urgent, but inside quiet hours → retried when they end (ALERT-04) */
  | 'QUIET'
  /** urgent, but today's push budget is used up → goes into the digest (ALERT-04) */
  | 'CAPPED'

export function decidePush(input: {
  severity: Severity
  channels: NotificationChannel[]
  nowHHmm: string
  quietStart: string | null | undefined
  quietEnd: string | null | undefined
  pushedToday: number
  maxPushPerDay: number
}): PushDecision {
  if (!input.channels.includes('PUSH')) return 'OFF'
  if (input.severity !== 'CRITICAL') return 'DIGEST'
  if (inQuietHours(input.nowHHmm, input.quietStart, input.quietEnd)) return 'QUIET'
  if (input.pushedToday >= input.maxPushPerDay) return 'CAPPED'
  return 'SEND'
}

/**
 * The digest is due once the user's chosen time has passed today. When the server was down
 * at that time we still catch up later the same day — but not in the middle of the night.
 */
export function isDigestDue(input: {
  nowHHmm: string
  digestTime: string
  quietStart: string | null | undefined
  quietEnd: string | null | undefined
}): boolean {
  const digestTime = isHHmm(input.digestTime) ? input.digestTime : '07:30'
  const late = minutesOf(input.nowHHmm) - minutesOf(digestTime)
  if (late < 0) return false
  if (late <= 30) return true
  return !inQuietHours(input.nowHHmm, input.quietStart, input.quietEnd)
}
