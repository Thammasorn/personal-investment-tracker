/**
 * Decision journal (REV-04, NOTE-14): timeline with filters, add / delete, and "ขยายเป็นโน้ต"
 * → a JOURNAL note page linked to the entry's instrument / portfolio.
 */
import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, journalEntries, portfolios } from '@/db/schema'
import type { NoteLinkEntity } from '@/domain/enums'
import { AUTO_JOURNAL_KINDS, addJournalEntry, deleteJournalEntry, isAutoJournalKind, shouldMergeJournal } from '@/server/core/journal'
import { formatDate } from '@/lib/format'
import { notFound } from '@/server/errors'

/** Kinds written by the app (ledger-write, inbox decisions, reviews) plus a free note. */
export const JOURNAL_KINDS = ['BUY', 'SELL', 'SWITCH', 'ACCEPT', 'REJECT', 'SNOOZE', 'IPS_CHANGE', 'GOAL_SPLIT', 'REVIEW', 'NOTE'] as const
export type JournalKind = (typeof JOURNAL_KINDS)[number]
export const MOODS = ['CALM', 'CONFIDENT', 'ANXIOUS', 'FOMO', 'UNSURE'] as const
export type Mood = (typeof MOODS)[number]

export const JOURNAL_KIND_TH: Record<string, string> = {
  BUY: 'ซื้อ',
  SELL: 'ขาย',
  SWITCH: 'สับเปลี่ยน',
  ACCEPT: 'รับคำแนะนำ',
  REJECT: 'ปฏิเสธคำแนะนำ',
  SNOOZE: 'เลื่อน',
  IPS_CHANGE: 'ปรับแนวทางการลงทุน',
  GOAL_SPLIT: 'แบ่งเงินตามเป้าหมาย',
  REVIEW: 'ทบทวน',
  NOTE: 'บันทึก',
}

export const MOOD_TH: Record<string, string> = {
  CALM: 'สงบ',
  CONFIDENT: 'มั่นใจ',
  ANXIOUS: 'กังวล',
  FOMO: 'กลัวตกรถ (FOMO)',
  UNSURE: 'ไม่แน่ใจ',
}

export const JOURNAL_FOLDER = { systemKey: 'JOURNAL_ROOT', title: 'บันทึกการตัดสินใจ', icon: '📓' } as const

/**
 * `show`: by default the timeline lists the user's own decisions; `'all'` adds the entries the app
 * wrote by itself ("ระบบบันทึก": goal split saved, IPS version). Filtering by an app-only kind shows them too.
 */
export type JournalFilters = { kind?: string; mood?: string; instrumentId?: string; show?: 'all' }

export type JournalEntryView = {
  id: string
  kind: string
  note: string
  mood: string | null
  createdAt: string
  instrument: { id: string; symbol: string; name: string } | null
  portfolio: { id: string; name: string } | null
  notePageId: string | null
  transactionId: string | null
  actionItemId: string | null
  /** written by the app itself ("ระบบบันทึก"), not typed by the user */
  auto: boolean
  /** older repeats folded into this entry (same subject within a few minutes) */
  repeats: number
}

type Row = typeof journalEntries.$inferSelect

/**
 * Pure: folds repeats that were written before the merge-on-write rule existed — an older row that
 * would have been merged into a newer one (same kind + subject within the window, text equal for user
 * entries) is dropped and counted on the newer one. Rows must be newest first.
 */
export function foldJournalRepeats<R extends Pick<Row, 'kind' | 'note' | 'ref' | 'createdAt'>>(rows: R[]): { row: R; repeats: number }[] {
  const out: { row: R; repeats: number; oldest: R }[] = []
  for (const r of rows) {
    const into = out.find((k) => shouldMergeJournal(r, k.row, k.oldest.createdAt.getTime()))
    if (into) {
      into.repeats++
      into.oldest = r
    } else out.push({ row: r, repeats: 0, oldest: r })
  }
  return out.map(({ row, repeats }) => ({ row, repeats }))
}

export async function listJournalView(userId: string, filters: JournalFilters = {}, limit = 300): Promise<JournalEntryView[]> {
  const rows = await db
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.userId, userId),
        filters.kind ? eq(journalEntries.kind, filters.kind) : undefined,
        filters.mood ? eq(journalEntries.mood, filters.mood) : undefined,
        filters.instrumentId ? sql`${journalEntries.ref}->>'instrumentId' = ${filters.instrumentId}` : undefined,
        filters.show === 'all' || filters.kind ? undefined : notInArray(journalEntries.kind, [...AUTO_JOURNAL_KINDS]),
      ),
    )
    .orderBy(desc(journalEntries.createdAt))
    .limit(limit)

  const instIds = [...new Set(rows.map((r) => r.ref?.instrumentId).filter((x): x is string => !!x))]
  const pfIds = [...new Set(rows.map((r) => r.ref?.portfolioId).filter((x): x is string => !!x))]
  const [insts, pfs] = await Promise.all([
    instIds.length
      ? db.select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name }).from(instruments).where(inArray(instruments.id, instIds))
      : Promise.resolve([]),
    pfIds.length
      ? db
          .select({ id: portfolios.id, name: portfolios.name })
          .from(portfolios)
          .where(and(eq(portfolios.userId, userId), inArray(portfolios.id, pfIds)))
      : Promise.resolve([]),
  ])
  const instBy = new Map(insts.map((i) => [i.id, i]))
  const pfBy = new Map(pfs.map((p) => [p.id, p]))

  return foldJournalRepeats(rows).map(({ row: r, repeats }) => ({
    id: r.id,
    kind: r.kind,
    note: r.note,
    mood: r.mood,
    createdAt: r.createdAt.toISOString(),
    instrument: (r.ref?.instrumentId && instBy.get(r.ref.instrumentId)) || null,
    portfolio: (r.ref?.portfolioId && pfBy.get(r.ref.portfolioId)) || null,
    notePageId: r.notePageId,
    transactionId: r.ref?.transactionId ?? null,
    actionItemId: r.ref?.actionItemId ?? null,
    auto: isAutoJournalKind(r.kind),
    repeats,
  }))
}

export type NewJournalEntry = {
  kind: string
  note: string
  mood?: string | null
  instrumentId?: string | null
  portfolioId?: string | null
}

export async function createJournalEntry(userId: string, input: NewJournalEntry) {
  if (input.portfolioId) {
    const [pf] = await db
      .select({ id: portfolios.id })
      .from(portfolios)
      .where(and(eq(portfolios.userId, userId), eq(portfolios.id, input.portfolioId)))
    if (!pf) throw notFound('ไม่พบพอร์ตนี้')
  }
  return addJournalEntry(userId, {
    kind: input.kind,
    note: input.note,
    mood: input.mood ?? null,
    ref: { instrumentId: input.instrumentId ?? undefined, portfolioId: input.portfolioId ?? undefined },
  })
}

export async function removeJournalEntry(userId: string, id: string): Promise<void> {
  await deleteJournalEntry(userId, id)
}

/**
 * "ขยายเป็นโน้ต": creates a JOURNAL note page with the entry as its first paragraph, linked to
 * the instrument / portfolio, and remembers it on the entry. A second call returns the same page.
 */
export async function expandJournalToNote(userId: string, id: string): Promise<{ notePageId: string; created: boolean }> {
  const [entry] = await db
    .select()
    .from(journalEntries)
    .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)))
  if (!entry) throw notFound('ไม่พบบันทึกนี้')
  if (entry.notePageId) return { notePageId: entry.notePageId, created: false }

  const [inst] = entry.ref?.instrumentId
    ? await db.select({ symbol: instruments.symbol }).from(instruments).where(eq(instruments.id, entry.ref.instrumentId))
    : []
  const [pf] = entry.ref?.portfolioId
    ? await db
        .select({ name: portfolios.name })
        .from(portfolios)
        .where(and(eq(portfolios.userId, userId), eq(portfolios.id, entry.ref.portfolioId)))
    : []
  const subject = inst?.symbol ?? pf?.name ?? null
  const kindLabel = JOURNAL_KIND_TH[entry.kind] ?? entry.kind
  const date = formatDate(entry.createdAt, 'th', 'medium')
  const title = `${kindLabel}${subject ? ` ${subject}` : ''} · ${date}`

  const links: { entityType: NoteLinkEntity; entityId: string }[] = []
  if (entry.ref?.instrumentId) links.push({ entityType: 'INSTRUMENT', entityId: entry.ref.instrumentId })
  if (entry.ref?.portfolioId) links.push({ entityType: 'PORTFOLIO', entityId: entry.ref.portfolioId })

  const markdown = [
    '## สิ่งที่ตัดสินใจ',
    entry.note,
    '',
    ...(entry.mood ? [`อารมณ์ตอนนั้น: ${MOOD_TH[entry.mood] ?? entry.mood}`, ''] : []),
    '## เหตุผลเพิ่มเติม',
    '',
    '## จะกลับมาดูเมื่อไร / สัญญาณที่บอกว่าคิดผิด',
    '',
  ].join('\n')

  const notes = await import('@/server/notes')
  const parentId = await notes.ensureSystemFolder(userId, JOURNAL_FOLDER.systemKey, {
    title: JOURNAL_FOLDER.title,
    icon: JOURNAL_FOLDER.icon,
  })
  const page = await notes.createNotePage(userId, { parentId, type: 'JOURNAL', title, icon: '📝', markdown, links })
  await db
    .update(journalEntries)
    .set({ notePageId: page.id })
    .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)))
  return { notePageId: page.id, created: true }
}
