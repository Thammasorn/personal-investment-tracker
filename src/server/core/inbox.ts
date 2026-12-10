/**
 * Action Inbox (DASH-03). Every module that wants the user's attention calls `upsertAction`
 * from its rule evaluator. `dedupeKey` makes evaluation idempotent: running the rules twice
 * never creates two cards for the same situation.
 *
 * Lifecycle
 *   OPEN ──accept──▶ ACCEPTED ──(user did it / confirms draft tx)──▶ DONE
 *     │──reject──▶ REJECTED        │──snooze──▶ SNOOZED ──(date passes)──▶ OPEN
 *     └──condition no longer true (resolveActions)──▶ EXPIRED
 * A decided item (ACCEPTED / REJECTED / DONE) is never reopened by the same dedupeKey — put
 * a period (e.g. '2026-12') in the key when the situation should be re-raised next period.
 */
import { and, desc, eq, inArray, like, lte, ne, notInArray, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { actionItems, transactions, type ActionRef } from '@/db/schema'
import { todayBkk, type ISODate } from '@/domain/dates'
import type { ActionKind, ActionSource, ActionStatus, Severity } from '@/domain/enums'
import { notFound } from '../errors'
import { addJournalEntry } from './journal'
import { notify } from './notify'

export type ActionItem = typeof actionItems.$inferSelect

export type ActionDraft = {
  source: ActionSource
  kind: ActionKind | (string & {})
  severity: Severity
  title: string
  body?: string
  ref?: ActionRef
  payload?: Record<string, unknown>
  /** unique per user; include the entity id and, when it should recur, the period */
  dedupeKey: string
  dueDate?: ISODate
  /** send a notification when the item is newly created (CRITICAL always notifies) */
  notify?: boolean
}

export type UpsertResult = { id: string; created: boolean }

function keepAiView(old: Record<string, unknown> | null, next: Record<string, unknown> | undefined): Record<string, unknown> {
  const payload = next ?? {}
  if (old && old.aiView && !('aiView' in payload)) return { ...payload, aiView: old.aiView }
  return payload
}

/**
 * Creates the action, or refreshes title/body/payload/severity of an existing OPEN/SNOOZED
 * one. Decided items are left untouched.
 */
export async function upsertAction(userId: string, draft: ActionDraft): Promise<UpsertResult> {
  const [existing] = await db
    .select()
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), eq(actionItems.dedupeKey, draft.dedupeKey)))
  if (existing) {
    if (existing.status === 'OPEN' || existing.status === 'SNOOZED' || existing.status === 'EXPIRED') {
      await db
        .update(actionItems)
        .set({
          severity: draft.severity,
          title: draft.title,
          body: draft.body ?? null,
          ref: draft.ref ?? {},
          // the AI's view attached to a rule card (src/server/ai/dedupe) survives the rule's refresh
          payload: keepAiView(existing.payload, draft.payload),
          dueDate: draft.dueDate ?? null,
          // an expired situation that is true again comes back
          status: existing.status === 'EXPIRED' ? 'OPEN' : existing.status,
        })
        .where(eq(actionItems.id, existing.id))
    }
    return { id: existing.id, created: false }
  }
  const [row] = await db
    .insert(actionItems)
    .values({
      userId,
      source: draft.source,
      kind: draft.kind,
      severity: draft.severity,
      title: draft.title,
      body: draft.body ?? null,
      ref: draft.ref ?? {},
      payload: draft.payload ?? {},
      dedupeKey: draft.dedupeKey,
      dueDate: draft.dueDate ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: actionItems.id })
  if (!row) {
    const [again] = await db
      .select({ id: actionItems.id })
      .from(actionItems)
      .where(and(eq(actionItems.userId, userId), eq(actionItems.dedupeKey, draft.dedupeKey)))
    return { id: again!.id, created: false }
  }
  if (draft.notify || draft.severity === 'CRITICAL') {
    await notify(userId, {
      kind: draft.kind,
      severity: draft.severity,
      title: draft.title,
      body: draft.body,
      href: `/inbox?action=${row.id}`,
    })
  }
  return { id: row.id, created: true }
}

/**
 * Expires OPEN/SNOOZED actions whose condition is no longer true: every action whose
 * dedupeKey starts with `prefix` and is not in `keepKeys` becomes EXPIRED.
 * Typical evaluator: compute current drafts → upsert each → resolveActions(prefix, keys).
 *
 * `includeAccepted`: also expire ACCEPTED items ("รับแล้ว รอทำ") once the condition is gone, so
 * they do not wait forever for a "ทำแล้ว" — except while they still have draft transactions to
 * confirm (BR-08).
 */
export async function resolveActions(userId: string, prefix: string, keepKeys: string[], opts: { includeAccepted?: boolean } = {}): Promise<number> {
  const noPendingDrafts = sql`not exists (select 1 from ${transactions} where ${transactions.actionItemId} = ${actionItems.id} and ${transactions.status} = 'PENDING_CONFIRM')`
  const rows = await db
    .update(actionItems)
    .set({ status: 'EXPIRED' })
    .where(
      and(
        eq(actionItems.userId, userId),
        like(actionItems.dedupeKey, `${prefix}%`),
        opts.includeAccepted
          ? or(inArray(actionItems.status, ['OPEN', 'SNOOZED']), and(eq(actionItems.status, 'ACCEPTED'), noPendingDrafts))
          : inArray(actionItems.status, ['OPEN', 'SNOOZED']),
        keepKeys.length ? notInArray(actionItems.dedupeKey, keepKeys) : undefined,
      ),
    )
    .returning({ id: actionItems.id })
  return rows.length
}

/**
 * BR-08: keeps an ACCEPTED item in step with the draft transactions made for it. Called by the
 * ledger after a draft is confirmed or cancelled:
 *   no draft left to confirm, at least one confirmed → DONE (the user did it)
 *   every draft cancelled                             → back to OPEN (decide again)
 */
export async function syncActionAfterDrafts(userId: string, actionItemId: string): Promise<ActionStatus | null> {
  const [item] = await db
    .select({ status: actionItems.status })
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), eq(actionItems.id, actionItemId)))
  if (!item || item.status !== 'ACCEPTED') return null
  const [n] = await db
    .select({
      pending: sql<number>`count(*) filter (where ${transactions.status} = 'PENDING_CONFIRM')::int`,
      confirmed: sql<number>`count(*) filter (where ${transactions.status} = 'CONFIRMED')::int`,
    })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.actionItemId, actionItemId)))
  if (!n || n.pending > 0) return null
  const status: ActionStatus = n.confirmed > 0 ? 'DONE' : 'OPEN'
  await db
    .update(actionItems)
    .set({ status, decidedAt: status === 'DONE' ? new Date() : null })
    .where(and(eq(actionItems.userId, userId), eq(actionItems.id, actionItemId)))
  return status
}

/** Snoozed items whose date has passed return to OPEN. Called by the daily job. */
export async function wakeSnoozed(userId: string, today: ISODate = todayBkk()): Promise<number> {
  const rows = await db
    .update(actionItems)
    .set({ status: 'OPEN', snoozedUntil: null })
    .where(and(eq(actionItems.userId, userId), eq(actionItems.status, 'SNOOZED'), lte(actionItems.snoozedUntil, today)))
    .returning({ id: actionItems.id })
  return rows.length
}

const SEVERITY_RANK = sql`case ${actionItems.severity} when 'CRITICAL' then 0 when 'NORMAL' then 1 else 2 end`

export async function listActions(
  userId: string,
  opts: { status?: ActionStatus[]; kinds?: string[]; portfolioId?: string; limit?: number } = {},
): Promise<ActionItem[]> {
  const status = opts.status ?? ['OPEN']
  return db
    .select()
    .from(actionItems)
    .where(
      and(
        eq(actionItems.userId, userId),
        inArray(actionItems.status, status),
        opts.kinds?.length ? inArray(actionItems.kind, opts.kinds) : undefined,
        opts.portfolioId ? sql`${actionItems.ref}->>'portfolioId' = ${opts.portfolioId}` : undefined,
      ),
    )
    .orderBy(SEVERITY_RANK, sql`${actionItems.dueDate} asc nulls last`, desc(actionItems.createdAt))
    .limit(opts.limit ?? 200)
}

export async function getAction(userId: string, id: string): Promise<ActionItem> {
  const [row] = await db
    .select()
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), eq(actionItems.id, id)))
  if (!row) throw notFound('ไม่พบรายการที่ต้องทำ')
  return row
}

/**
 * Open items that need a decision. INFO items (price moves, upcoming XD, "hold") are FYIs:
 * they stay listed in the inbox but never count toward the to-do badge (G3 exception-based).
 */
export async function countOpenActions(userId: string): Promise<{ total: number; critical: number; info: number }> {
  const [row] = await db
    .select({
      total: sql<number>`count(*) filter (where ${actionItems.severity} <> 'INFO')::int`,
      critical: sql<number>`count(*) filter (where ${actionItems.severity} = 'CRITICAL')::int`,
      info: sql<number>`count(*) filter (where ${actionItems.severity} = 'INFO')::int`,
    })
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), eq(actionItems.status, 'OPEN')))
  return { total: row?.total ?? 0, critical: row?.critical ?? 0, info: row?.info ?? 0 }
}

export type Decision = 'ACCEPT' | 'REJECT' | 'SNOOZE' | 'DONE' | 'REOPEN'

/**
 * Records the user's decision (AI-05) and writes a journal entry when a note is given
 * (REV-04). Module-specific side effects of ACCEPT (e.g. drafting transactions for an AI
 * recommendation) are done by the caller before/after this.
 */
export async function decideAction(
  userId: string,
  id: string,
  decision: Decision,
  opts: { note?: string; snoozeUntil?: ISODate; mood?: string } = {},
): Promise<ActionItem> {
  const item = await getAction(userId, id)
  const status: ActionStatus =
    decision === 'ACCEPT'
      ? 'ACCEPTED'
      : decision === 'REJECT'
        ? 'REJECTED'
        : decision === 'SNOOZE'
          ? 'SNOOZED'
          : decision === 'DONE'
            ? 'DONE'
            : 'OPEN'
  const [row] = await db
    .update(actionItems)
    .set({
      status,
      snoozedUntil: decision === 'SNOOZE' ? (opts.snoozeUntil ?? null) : null,
      decidedAt: decision === 'REOPEN' ? null : new Date(),
      decisionNote: opts.note ?? item.decisionNote,
    })
    .where(and(eq(actionItems.userId, userId), eq(actionItems.id, id)))
    .returning()
  if (opts.note && decision !== 'REOPEN') {
    await addJournalEntry(userId, {
      kind: decision === 'DONE' ? 'ACCEPT' : decision,
      note: `${item.title} — ${opts.note}`,
      mood: opts.mood,
      ref: { actionItemId: id, portfolioId: item.ref.portfolioId, instrumentId: item.ref.instrumentId },
    })
  }
  return row!
}

/** Open (undecided) actions of other statuses for a list of portfolios — used for BR-05 status colours. */
export async function openActionsByPortfolio(userId: string): Promise<Map<string, { normal: number; critical: number }>> {
  const rows = await db
    .select({
      portfolioId: sql<string | null>`${actionItems.ref}->>'portfolioId'`,
      severity: actionItems.severity,
      n: sql<number>`count(*)::int`,
    })
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), eq(actionItems.status, 'OPEN'), ne(actionItems.severity, 'INFO')))
    .groupBy(sql`${actionItems.ref}->>'portfolioId'`, actionItems.severity)
  const out = new Map<string, { normal: number; critical: number }>()
  for (const r of rows) {
    if (!r.portfolioId) continue
    const cur = out.get(r.portfolioId) ?? { normal: 0, critical: 0 }
    if (r.severity === 'CRITICAL') cur.critical += r.n
    else cur.normal += r.n
    out.set(r.portfolioId, cur)
  }
  return out
}
