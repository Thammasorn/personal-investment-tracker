/**
 * Inbox page service (DASH-03, AI-05, ALERT-06): the lists behind the three tabs and the
 * decision flow (รับ / ปฏิเสธ / เลื่อน / ทำแล้ว / เปิดใหม่) on top of `@/server/core/inbox`.
 */
import { z } from 'zod'
import type { ActionRef } from '@/db/schema'
import { addDays, addMonths, isValidISODate, todayBkk, type ISODate } from '@/domain/dates'
import type { ActionSource, ActionStatus, Severity } from '@/domain/enums'
import { onAcceptAiAction } from '@/server/ai/accept'
import { decideAction, getAction, listActions, type ActionItem, type Decision } from '@/server/core/inbox'
import { cancelDraftsForAction } from '@/server/core/ledger-write'
import { AppError, invalid } from '@/server/errors'
import { onAcceptRebalanceAction } from '@/server/goals'
import { listDraftsForActions, type TxView } from '@/server/portfolio'
import { onAcceptRuleAction } from '@/server/watch/buy-plans'

/** Client-safe view of an action item. */
export type ActionView = {
  id: string
  source: ActionSource
  kind: string
  severity: Severity
  title: string
  body: string | null
  ref: ActionRef
  payload: Record<string, unknown>
  status: ActionStatus
  snoozedUntil: ISODate | null
  dueDate: ISODate | null
  decidedAt: string | null
  decisionNote: string | null
  createdAt: string
  /** BR-08: draft transactions made for this item that still wait for the user's confirmation */
  drafts: TxView[]
}

export function toActionView(a: ActionItem, drafts: TxView[] = []): ActionView {
  return {
    id: a.id,
    source: a.source,
    kind: a.kind,
    severity: a.severity,
    title: a.title,
    body: a.body,
    ref: a.ref ?? {},
    payload: a.payload ?? {},
    status: a.status,
    snoozedUntil: a.snoozedUntil,
    dueDate: a.dueDate,
    decidedAt: a.decidedAt?.toISOString() ?? null,
    decisionNote: a.decisionNote,
    createdAt: a.createdAt.toISOString(),
    drafts,
  }
}

/** Only an accepted item can have drafts waiting. */
async function withDrafts(userId: string, a: ActionItem): Promise<ActionView> {
  return toActionView(a, a.status === 'ACCEPTED' ? await listDraftsForActions(userId, [a.id]) : [])
}

export type InboxData = {
  /** OPEN — waiting for a decision */
  open: ActionView[]
  /** ACCEPTED — "รับแล้ว รอทำ" until marked done */
  accepted: ActionView[]
  snoozed: ActionView[]
  /** DONE / REJECTED / EXPIRED, newest first */
  decided: ActionView[]
}

export async function getInbox(userId: string): Promise<InboxData> {
  const [open, accepted, snoozed, decided] = await Promise.all([
    listActions(userId, { status: ['OPEN'] }),
    listActions(userId, { status: ['ACCEPTED'] }),
    listActions(userId, { status: ['SNOOZED'] }),
    listActions(userId, { status: ['DONE', 'REJECTED', 'EXPIRED'], limit: 300 }),
  ])
  const byRecent = (a: ActionItem, b: ActionItem) =>
    (b.decidedAt ?? b.updatedAt).getTime() - (a.decidedAt ?? a.updatedAt).getTime()
  const drafts = await listDraftsForActions(userId, accepted.map((a) => a.id))
  return {
    open: open.map((a) => toActionView(a)),
    accepted: accepted.sort(byRecent).map((a) => toActionView(a, drafts.filter((d) => d.actionItemId === a.id))),
    snoozed: snoozed.sort((a, b) => (a.snoozedUntil ?? '9999').localeCompare(b.snoozedUntil ?? '9999')).map((a) => toActionView(a)),
    decided: decided.sort(byRecent).slice(0, 100).map((a) => toActionView(a)),
  }
}

/** One item for the `?action=<id>` deep link; null when it does not exist (or is not the user's). */
export async function getInboxItem(userId: string, id: string): Promise<ActionView | null> {
  if (!z.uuid().safeParse(id).success) return null
  try {
    return await withDrafts(userId, await getAction(userId, id))
  } catch (err) {
    if (err instanceof AppError && err.code === 'NOT_FOUND') return null
    throw err
  }
}

export const SNOOZE_PRESETS = ['TOMORROW', 'WEEK', 'MONTH'] as const
export type SnoozePreset = (typeof SNOOZE_PRESETS)[number]

export function snoozeDate(preset: SnoozePreset, today: ISODate = todayBkk()): ISODate {
  return preset === 'TOMORROW' ? addDays(today, 1) : preset === 'WEEK' ? addDays(today, 7) : addMonths(today, 1)
}

export const MOODS = ['CALM', 'CONFIDENT', 'ANXIOUS', 'FOMO', 'UNSURE'] as const

export const decideInput = z.object({
  id: z.uuid(),
  decision: z.enum(['ACCEPT', 'REJECT', 'SNOOZE', 'DONE', 'REOPEN']),
  /** optional reason → decision journal (REV-04) */
  note: z.string().trim().max(1000).optional(),
  mood: z.enum(MOODS).optional(),
  snoozePreset: z.enum(SNOOZE_PRESETS).optional(),
  snoozeUntil: z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง').optional(),
})
export type DecideInput = z.output<typeof decideInput>

export type DecideResult = {
  item: ActionView
  /** ACCEPT drafted the trades the item implies (AI-05, WATCH-14, GOAL-05) — false when there was nothing to draft */
  drafted: boolean
  draftTransactionIds: string[]
  /** REJECT / REOPEN of an accepted item: drafts that were waiting and are now cancelled */
  cancelledDrafts: number
}

const ALLOWED: Record<Decision, ActionStatus[]> = {
  ACCEPT: ['OPEN', 'SNOOZED'],
  REJECT: ['OPEN', 'SNOOZED', 'ACCEPTED'],
  SNOOZE: ['OPEN', 'SNOOZED'],
  DONE: ['OPEN', 'SNOOZED', 'ACCEPTED'],
  REOPEN: ['ACCEPTED', 'REJECTED', 'SNOOZED', 'DONE'],
}

export async function decideInboxItem(userId: string, input: DecideInput, today: ISODate = todayBkk()): Promise<DecideResult> {
  const item = await getAction(userId, input.id)
  if (!ALLOWED[input.decision].includes(item.status)) {
    throw new AppError('CONFLICT', 'รายการนี้ถูกจัดการไปแล้ว ลองรีเฟรชหน้าอีกครั้ง')
  }

  let snoozeUntil: ISODate | undefined
  if (input.decision === 'SNOOZE') {
    snoozeUntil = input.snoozeUntil ?? snoozeDate(input.snoozePreset ?? 'TOMORROW', today)
    if (snoozeUntil <= today) throw invalid('เลือกวันที่ในอนาคต', { snoozeUntil: 'ต้องเป็นวันพรุ่งนี้เป็นต้นไป' })
  }

  // AI-05: accepting an AI recommendation first drafts the transactions (PENDING_CONFIRM) —
  // the app never places orders (BR-08); the user confirms them after acting at the broker.
  let draftTransactionIds: string[] = []
  const accepting = input.decision === 'ACCEPT'
  if (accepting && item.source === 'AI') draftTransactionIds = (await onAcceptAiAction(userId, item)).draftTransactionIds
  // GOAL-05: the IPS rebalance plan's instrument rows
  else if (accepting && item.kind === 'REBALANCE') draftTransactionIds = (await onAcceptRebalanceAction(userId, item)).draftTransactionIds
  // WATCH-14: a READY buy plan drafts its BUY (no-op for every other rule action)
  else if (accepting && item.source === 'RULE') draftTransactionIds = (await onAcceptRuleAction(userId, item)).draftTransactionIds

  // changing your mind after accepting: the drafts made for the item must not stay behind
  const undoing = item.status === 'ACCEPTED' && (input.decision === 'REJECT' || input.decision === 'REOPEN')
  const cancelledDrafts = undoing ? await cancelDraftsForAction(userId, item.id) : 0

  const row = await decideAction(userId, input.id, input.decision, {
    note: input.note || undefined,
    mood: input.note ? input.mood : undefined,
    snoozeUntil,
  })
  return { item: await withDrafts(userId, row), drafted: draftTransactionIds.length > 0, draftTransactionIds, cancelledDrafts }
}
