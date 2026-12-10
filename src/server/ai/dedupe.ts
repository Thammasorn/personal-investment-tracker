/**
 * AI-05 / DASH-03: one inbox card per subject (see ./subject).
 *
 * - `upsertAiRecAction`: the card of a recommendation, keyed on its subject. A decided card
 *   (rejected / done) older than REDECIDE_DAYS is archived under `<key>@<id>` so the same advice
 *   can be raised again later; a fresher decision is respected (no nagging).
 * - `findRuleTwin` / `attachAiView`: when a rule card already covers the subject (e.g. the bucket
 *   glide-path "ย้ายเงินไปที่ปลอดภัย"), the AI's view is attached to it instead of a second card.
 * - `reconcileAiActions`: idempotent clean-up of what older versions left behind — open duplicates
 *   of the same subject, HOLD / info cards, AI cards that duplicate a rule card. Runs from the AI
 *   rule evaluator and after every ingest.
 */
import { and, desc, eq, inArray, like, sql } from 'drizzle-orm'
import { db } from '@/db'
import { actionItems, aiRecommendations } from '@/db/schema'
import type { Severity } from '@/domain/enums'
import { upsertAction, type ActionDraft, type ActionItem, type UpsertResult } from '@/server/core/inbox'
import { AI_REC_PREFIX, recDedupeKey, recNeedsCard, recSubject, ruleTwinOf, shortRationale, type AiView, type RecSubjectInput } from './subject'

/** a rejected / done card is not raised again by a newer report within this many days */
export const REDECIDE_DAYS = 30

export async function upsertAiRecAction(userId: string, draft: ActionDraft, now: Date = new Date()): Promise<UpsertResult> {
  const [existing] = await db
    .select({ id: actionItems.id, status: actionItems.status, decidedAt: actionItems.decidedAt })
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), eq(actionItems.dedupeKey, draft.dedupeKey)))
  if (existing && (existing.status === 'REJECTED' || existing.status === 'DONE')) {
    const age = existing.decidedAt ? (now.getTime() - existing.decidedAt.getTime()) / 86_400_000 : Infinity
    if (age > REDECIDE_DAYS) {
      await db
        .update(actionItems)
        .set({ dedupeKey: `${draft.dedupeKey}@${existing.id}` })
        .where(eq(actionItems.id, existing.id))
    }
  }
  return upsertAction(userId, draft)
}

/** The open (or snoozed) rule card about the same subject, if any. */
export async function findRuleTwin(userId: string, x: RecSubjectInput): Promise<ActionItem | null> {
  const twin = ruleTwinOf(x)
  if (!twin) return null
  const [row] = await db
    .select()
    .from(actionItems)
    .where(
      and(
        eq(actionItems.userId, userId),
        eq(actionItems.source, 'RULE'),
        inArray(actionItems.status, ['OPEN', 'SNOOZED']),
        inArray(actionItems.kind, twin.kinds),
        sql`${actionItems.ref}->>${twin.field} = ${twin.value}`,
      ),
    )
    .orderBy(desc(actionItems.createdAt))
    .limit(1)
  return row ?? null
}

/** Stores the AI's view on a rule card (kept by `upsertAction` when the rule refreshes the card). */
export async function attachAiView(userId: string, actionItemId: string, view: AiView): Promise<void> {
  await db
    .update(actionItems)
    .set({ payload: sql`${actionItems.payload} || ${JSON.stringify({ aiView: view })}::jsonb` })
    .where(and(eq(actionItems.userId, userId), eq(actionItems.id, actionItemId)))
}

export function aiViewOf(rec: { id: string; kind: string; rationale: string | null }, title: string, reportId: string, href: string, at: Date = new Date()): AiView {
  return { recommendationId: rec.id, reportId, kind: rec.kind, title, summary: shortRationale(rec.rationale), href, at: at.toISOString() }
}

type OpenAiCard = {
  item: ActionItem
  rec: { id: string; kind: string; severity: Severity; rationale: string | null; aiReportId: string; target: Record<string, unknown>; instrumentId: string | null; confidence: string | null } | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

function subjectInputOf(c: OpenAiCard): RecSubjectInput | null {
  if (!c.rec) return null
  const p = c.item.payload ?? {}
  const t = c.rec.target ?? {}
  return {
    kind: c.rec.kind,
    instrumentId: c.rec.instrumentId ?? c.item.ref.instrumentId ?? null,
    symbol: str(t.symbol) ?? str(t.from),
    fromSymbol: str(p.fromSymbol) ?? str(t.from),
    toSymbol: str(p.toSymbol) ?? str(t.to),
    portfolioId: c.item.ref.portfolioId ?? null,
    bucketId: c.item.ref.bucketId ?? null,
    goalId: c.item.ref.goalId ?? null,
  }
}

/**
 * Idempotent: leaves at most one open AI card per subject, none for HOLD / info advice, and none
 * where a rule card covers the subject. Recommendations of expired duplicates are re-pointed to the
 * card that stays, so every report shows the live decision. Returns how many cards were expired.
 */
export async function reconcileAiActions(userId: string): Promise<number> {
  const rows = await db
    .select({ item: actionItems, rec: aiRecommendations })
    .from(actionItems)
    .leftJoin(aiRecommendations, sql`${aiRecommendations.id}::text = ${actionItems.payload}->>'recommendationId'`)
    .where(
      and(
        eq(actionItems.userId, userId),
        eq(actionItems.source, 'AI'),
        inArray(actionItems.status, ['OPEN', 'SNOOZED']),
        like(actionItems.dedupeKey, `${AI_REC_PREFIX}%`),
      ),
    )
    .orderBy(desc(actionItems.createdAt))
  if (rows.length === 0) return 0
  const cards: OpenAiCard[] = rows.map((r) => ({ item: r.item, rec: r.rec }))

  const expire = new Set<string>()
  const repoint = new Map<string, string | null>() // expired card → the card that stays (null: info only, no card)
  const keepers = new Map<string, OpenAiCard>() // subject → newest card

  for (const c of cards) {
    const x = subjectInputOf(c)
    if (!x || !c.rec) continue
    if (!recNeedsCard(c.rec.kind, c.rec.severity)) {
      expire.add(c.item.id)
      repoint.set(c.item.id, null)
      continue
    }
    const twin = await findRuleTwin(userId, x)
    if (twin) {
      await attachAiView(userId, twin.id, aiViewOf(c.rec, c.item.title, c.rec.aiReportId, c.item.ref.href ?? '', c.item.createdAt))
      expire.add(c.item.id)
      repoint.set(c.item.id, twin.id)
      continue
    }
    const subject = recSubject(x)
    if (!subject) continue
    const keeper = keepers.get(subject)
    if (!keeper) keepers.set(subject, c) // rows are newest first
    else {
      expire.add(c.item.id)
      repoint.set(c.item.id, keeper.item.id)
    }
  }

  // the card that stays carries the subject key, so the next report finds it
  for (const [, c] of keepers) {
    if (expire.has(c.item.id)) continue
    const key = recDedupeKey(subjectInputOf(c)!, c.rec!.id)
    if (c.item.dedupeKey === key) continue
    const [taken] = await db
      .select({ id: actionItems.id, status: actionItems.status })
      .from(actionItems)
      .where(and(eq(actionItems.userId, userId), eq(actionItems.dedupeKey, key)))
    // an expired card may give its key up; a decided one keeps it (its decision still counts)
    if (taken?.status === 'EXPIRED') await db.update(actionItems).set({ dedupeKey: `${key}@${taken.id}` }).where(eq(actionItems.id, taken.id))
    if (!taken || taken.status === 'EXPIRED') await db.update(actionItems).set({ dedupeKey: key }).where(eq(actionItems.id, c.item.id))
  }

  if (expire.size === 0) return 0
  for (const [from, to] of repoint) {
    await db.update(aiRecommendations).set({ actionItemId: to }).where(eq(aiRecommendations.actionItemId, from))
  }
  await db
    .update(actionItems)
    .set({ status: 'EXPIRED' })
    .where(and(eq(actionItems.userId, userId), inArray(actionItems.id, [...expire])))
  return expire.size
}
