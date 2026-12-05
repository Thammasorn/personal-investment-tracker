// REV-01 / REV-02 / REV-04 / NOTE-14 — review sessions, finish → note page, journal → note, REVIEW_DUE rule.
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { db } from '@/db'
import { actionItems, journalEntries, noteLinks, notePages, reviewSessions } from '@/db/schema'
import { todayBkk } from '@/domain/dates'
import type { RuleContext } from '@/server/core/rules'
import { useTestDb } from '../../../../tests/helpers/db'
import { makeInstrument, makePortfolio } from '../../../../tests/helpers/factories'
import { finishReview, REVIEW_FOLDER } from '../finish'
import { createJournalEntry, expandJournalToNote, listJournalView, removeJournalEntry } from '../journal'
import { periodFor } from '../periods'
import { evaluate } from '../rules'
import { getReviewStatus, getSession, listReviewHistory, saveProgress } from '../sessions'

const t = useTestDb()
const ctx = (userId: string, today: string) => ({ userId, today }) as unknown as RuleContext

describe('REV-01 / REV-02: wizard progress', () => {
  it('REV-01: progress is saved, merged and resumed from review_sessions.state', async () => {
    const u = await t.user()
    const key = periodFor('WEEKLY', todayBkk()).periodKey
    expect(await getSession(u, 'WEEKLY', key)).toBeNull()

    await saveProgress(u, 'WEEKLY', key, { step: 1 })
    await saveProgress(u, 'WEEKLY', key, { step: 3, note: 'ยังทำตามแผน' })
    const resumed = await getSession(u, 'WEEKLY', key)
    expect(resumed?.state).toMatchObject({ step: 3, note: 'ยังทำตามแผน' })
    expect(resumed?.completedAt).toBeNull()

    const rows = await db.select().from(reviewSessions).where(eq(reviewSessions.userId, u))
    expect(rows).toHaveLength(1)

    const status = await getReviewStatus(u)
    expect(status.weekly.started).toBe(true)
    expect(status.weekly.timing).not.toBe('DONE')
    expect(status.monthly.started).toBe(false)
  })

  it('REV-02: invalid state is rejected', async () => {
    const u = await t.user()
    await expect(saveProgress(u, 'MONTHLY', '2026-12', { step: -1 })).rejects.toThrow()
  })
})

describe('NOTE-14: finishing a review creates a REVIEW note page', () => {
  it('NOTE-14 / REV-01: weekly finish → REVIEW page under the "ทบทวน" folder, session stamped, idempotent', async () => {
    const u = await t.user()
    const key = periodFor('WEEKLY', todayBkk()).periodKey
    await saveProgress(u, 'WEEKLY', key, { step: 2 })
    const res = await finishReview(u, 'WEEKLY', key, { note: 'สัปดาห์นี้ไม่ทำอะไรตามอารมณ์' })

    expect(res.alreadyDone).toBe(false)
    expect(res.notePageId).toBeTruthy()
    expect(res.session.completedAt).not.toBeNull()
    expect(res.session.notePageId).toBe(res.notePageId)

    const [page] = await db.select().from(notePages).where(eq(notePages.id, res.notePageId!))
    expect(page!.type).toBe('REVIEW')
    expect(page!.title).toContain('ทบทวนประจำสัปดาห์')
    expect(page!.contentText).toContain('สัปดาห์นี้ไม่ทำอะไรตามอารมณ์')
    const [folder] = await db.select().from(notePages).where(eq(notePages.id, page!.parentId!))
    expect(folder!.props).toMatchObject({ systemKey: REVIEW_FOLDER.systemKey })
    expect(folder!.title).toBe('ทบทวน')

    const again = await finishReview(u, 'WEEKLY', key)
    expect(again.alreadyDone).toBe(true)
    expect(again.notePageId).toBe(res.notePageId)
    expect(await db.select().from(notePages).where(and(eq(notePages.userId, u), eq(notePages.type, 'REVIEW')))).toHaveLength(1)

    expect((await getReviewStatus(u)).weekly.timing).toBe('DONE')
    expect((await listReviewHistory(u)).map((h) => h.periodKey)).toEqual([key])
  })

  it('REV-02 / Flow D: monthly hygiene decisions go to the decision journal', async () => {
    const u = await t.user()
    const pf = await makePortfolio(u, { type: 'US_STOCK', currency: 'USD' })
    const inst = await makeInstrument({ market: 'US', currency: 'USD', symbol: `HYG${Date.now() % 100000}` })
    const key = periodFor('MONTHLY', todayBkk()).periodKey
    const res = await finishReview(u, 'MONTHLY', key, {
      ipsChange: true,
      hygiene: [{ instrumentId: inst.id, portfolioId: pf.id, symbol: inst.symbol, decision: 'TRIM', note: 'น้ำหนักน้อยเกินไป' }],
    })
    expect(res.notePageId).toBeTruthy()
    const [page] = await db.select().from(notePages).where(eq(notePages.id, res.notePageId!))
    expect(page!.title).toContain('ทบทวนประจำเดือน')
    expect(page!.contentText).toContain(inst.symbol)

    const journal = await listJournalView(u, { kind: 'REVIEW' })
    expect(journal).toHaveLength(1)
    expect(journal[0]!.note).toContain(inst.symbol)
    expect(journal[0]!.instrument?.id).toBe(inst.id)
    expect(journal[0]!.portfolio?.id).toBe(pf.id)
  })
})

describe('REV-04: decision journal → note', () => {
  it('REV-04 / NOTE-14: add, filter, expand to a JOURNAL note linked to the instrument and portfolio, delete', async () => {
    const u = await t.user()
    const pf = await makePortfolio(u)
    const inst = await makeInstrument()
    const a = await createJournalEntry(u, { kind: 'BUY', note: 'ซื้อเพิ่มตามแผน DCA', mood: 'CALM', instrumentId: inst.id, portfolioId: pf.id })
    await createJournalEntry(u, { kind: 'NOTE', note: 'อ่านงบแล้ว', mood: 'UNSURE' })

    expect(await listJournalView(u)).toHaveLength(2)
    expect((await listJournalView(u, { kind: 'BUY' })).map((e) => e.id)).toEqual([a.id])
    expect((await listJournalView(u, { mood: 'UNSURE' })).map((e) => e.note)).toEqual(['อ่านงบแล้ว'])
    expect((await listJournalView(u, { instrumentId: inst.id })).map((e) => e.id)).toEqual([a.id])

    const first = await expandJournalToNote(u, a.id)
    expect(first.created).toBe(true)
    const [page] = await db.select().from(notePages).where(eq(notePages.id, first.notePageId))
    expect(page!.type).toBe('JOURNAL')
    expect(page!.title).toContain(inst.symbol)
    expect(page!.contentText).toContain('ซื้อเพิ่มตามแผน DCA')
    const links = await db.select().from(noteLinks).where(eq(noteLinks.pageId, first.notePageId))
    expect(links.map((l) => l.entityType).sort()).toEqual(['INSTRUMENT', 'PORTFOLIO'])

    const [row] = await db.select().from(journalEntries).where(eq(journalEntries.id, a.id))
    expect(row!.notePageId).toBe(first.notePageId)
    const second = await expandJournalToNote(u, a.id)
    expect(second).toEqual({ notePageId: first.notePageId, created: false })

    await removeJournalEntry(u, a.id)
    expect(await listJournalView(u)).toHaveLength(1)
  })

  it('REV-04: entries of another user are invisible and cannot be expanded', async () => {
    const owner = await t.user()
    const other = await t.user()
    const e = await createJournalEntry(owner, { kind: 'NOTE', note: 'ของฉัน' })
    expect(await listJournalView(other)).toHaveLength(0)
    await expect(expandJournalToNote(other, e.id)).rejects.toThrow()
  })
})

describe('REVIEW_DUE rule', () => {
  async function reviewActions(u: string) {
    return db.select().from(actionItems).where(and(eq(actionItems.userId, u), eq(actionItems.kind, 'REVIEW_DUE')))
  }

  it('REVIEW_DUE: weekly reminder on Sunday, none before, expires next week', async () => {
    const u = await t.user()
    await evaluate(ctx(u, '2026-12-05')) // Saturday
    expect((await reviewActions(u)).filter((a) => a.dedupeKey.startsWith('review:weekly'))).toHaveLength(0)

    await evaluate(ctx(u, '2026-12-06')) // Sunday
    const weekly = (await reviewActions(u)).filter((a) => a.dedupeKey === 'review:weekly:2026-W49')
    expect(weekly).toHaveLength(1)
    expect(weekly[0]!.status).toBe('OPEN')
    expect(weekly[0]!.ref.href).toBe('/review/weekly')
    expect(weekly[0]!.dueDate).toBe('2026-12-06')

    await evaluate(ctx(u, '2026-12-06')) // idempotent
    expect((await reviewActions(u)).filter((a) => a.dedupeKey === 'review:weekly:2026-W49')).toHaveLength(1)

    await evaluate(ctx(u, '2026-12-07')) // Monday → new week, old reminder expires
    const [old] = (await reviewActions(u)).filter((a) => a.dedupeKey === 'review:weekly:2026-W49')
    expect(old!.status).toBe('EXPIRED')
  })

  it('REVIEW_DUE: monthly reminder from the 3rd unless the review is done', async () => {
    const u = await t.user()
    await evaluate(ctx(u, '2026-12-02'))
    expect((await reviewActions(u)).filter((a) => a.dedupeKey === 'review:monthly:2026-12')).toHaveLength(0)
    await evaluate(ctx(u, '2026-12-03'))
    expect((await reviewActions(u)).filter((a) => a.dedupeKey === 'review:monthly:2026-12' && a.status === 'OPEN')).toHaveLength(1)

    // done → the next evaluation expires it
    await saveProgress(u, 'MONTHLY', '2026-12', { step: 6 })
    await db.update(reviewSessions).set({ completedAt: new Date() }).where(eq(reviewSessions.userId, u))
    await evaluate(ctx(u, '2026-12-04'))
    const [m] = (await reviewActions(u)).filter((a) => a.dedupeKey === 'review:monthly:2026-12')
    expect(m!.status).toBe('EXPIRED')
  })

  it('REVIEW_DUE: finishing the review marks the open reminder done', async () => {
    const u = await t.user()
    const p = periodFor('WEEKLY', todayBkk())
    await evaluate(ctx(u, p.dueDate))
    expect((await reviewActions(u)).find((a) => a.dedupeKey === `review:weekly:${p.periodKey}`)?.status).toBe('OPEN')
    await finishReview(u, 'WEEKLY', p.periodKey)
    expect((await reviewActions(u)).find((a) => a.dedupeKey === `review:weekly:${p.periodKey}`)?.status).toBe('DONE')
  })
})
