/** Thesis per instrument (WATCH-01) and its note, written like a note page (NOTE-07). */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, theses } from '@/db/schema'
import { addDays, diffDays, todayBkk, type ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market, ThesisRole } from '@/domain/enums'
import { needsThesis } from '@/domain/health'
import { getLatestPrices } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { getValuation, type Valuation } from '@/server/core/valuation'
import { AppError, notFound } from '@/server/errors'
import { createNotePage, ensureSystemFolder, findThesisNotes } from '@/server/notes'
import { daysSince } from './health'

export type ThesisRow = typeof theses.$inferSelect

export type ThesisDetail = {
  id: string
  role: ThesisRole
  reason: string | null
  targetPrice: number | null
  exitCondition: string | null
  nextReviewDate: ISODate | null
  /** business date of the last review (null = never) */
  lastReviewedDate: ISODate | null
  daysSinceReview: number | null
}

/** NOTE-07: the thesis written out like a note page — free text, tables, pasted charts. */
export type ThesisNote = {
  pageId: string
  /** first ~160 characters of the text (empty for a note of pictures only) */
  excerpt: string
  /** ISO timestamp of the last edit */
  updatedAt: string
}

export type ThesisView = {
  instrumentId: string
  symbol: string
  name: string
  market: Market
  assetClass: AssetClass
  currency: Currency
  held: boolean
  /** share of the user's total value across all portfolios */
  weightOfTotalPct: number
  valueThb: number
  price: number | null
  priceDate: ISODate | null
  thesis: ThesisDetail | null
  /** the note of this instrument — it can exist before the short thesis does */
  note: ThesisNote | null
  /** (target − price) ÷ price, % — room left to the target price */
  upsidePct: number | null
  /** next review date is today or in the past */
  reviewDue: boolean
  /** days past the review date (0 when not due) */
  reviewOverdueDays: number
  /** not reviewed for longer than the threshold (Settings) */
  stale: boolean
}

export type ThesisInput = {
  instrumentId: string
  role: ThesisRole
  reason?: string | null
  targetPrice?: number | null
  exitCondition?: string | null
  nextReviewDate?: ISODate | null
}

const detail = (t: ThesisRow, today: ISODate): ThesisDetail => ({
  id: t.id,
  role: t.role,
  reason: t.reason,
  targetPrice: t.targetPrice === null ? null : Number(t.targetPrice),
  exitCondition: t.exitCondition,
  nextReviewDate: t.nextReviewDate,
  lastReviewedDate: t.lastReviewedAt ? todayBkk(t.lastReviewedAt) : null,
  daysSinceReview: daysSince(t.lastReviewedAt, today),
})

export type InstrumentLite = { id: string; symbol: string; name: string; market: Market; assetClass: AssetClass; currency: Currency }

export function thesisViewOf(
  inst: InstrumentLite,
  t: ThesisRow | undefined,
  held: { weightOfTotalPct: number; valueThb: number } | undefined,
  quote: { price: number; date: ISODate | null } | undefined,
  today: ISODate,
  staleDays: number,
  note?: ThesisNote,
): ThesisView {
  const d = t ? detail(t, today) : null
  const price = quote?.price ?? null
  const overdue = d?.nextReviewDate ? Math.max(0, diffDays(d.nextReviewDate, today)) : 0
  return {
    instrumentId: inst.id,
    symbol: inst.symbol,
    name: inst.name,
    market: inst.market,
    assetClass: inst.assetClass,
    currency: inst.currency,
    held: !!held,
    weightOfTotalPct: held?.weightOfTotalPct ?? 0,
    valueThb: held?.valueThb ?? 0,
    price,
    priceDate: quote?.date ?? null,
    thesis: d,
    note: note ?? null,
    upsidePct: d?.targetPrice && price && price > 0 ? Math.round((d.targetPrice / price - 1) * 10000) / 100 : null,
    reviewDue: !!d?.nextReviewDate && d.nextReviewDate <= today,
    reviewOverdueDays: overdue,
    stale: !!d && staleDays > 0 && d.daysSinceReview !== null && d.daysSinceReview > staleDays,
  }
}

/**
 * NOTE-07: the note of each instrument (key = instrumentId) — the page its thesis points to, else the newest THESIS
 * note linked to the instrument. A thesis whose pointer is empty or dead takes the page found for it, so that page
 * stays its note when another one is linked later.
 */
export async function thesisNotes(userId: string, instrumentIds: readonly string[], rows: readonly ThesisRow[]): Promise<Map<string, ThesisNote>> {
  if (instrumentIds.length === 0) return new Map()
  const rowBy = new Map(rows.map((t) => [t.instrumentId, t]))
  const found = await findThesisNotes(
    userId,
    instrumentIds.map((instrumentId) => ({ instrumentId, notePageId: rowBy.get(instrumentId)?.notePageId ?? null })),
  )
  const adopted = [...found].flatMap(([instrumentId, n]) => {
    const row = rowBy.get(instrumentId)
    return row && row.notePageId !== n.id ? [{ id: row.id, notePageId: n.id }] : []
  })
  await Promise.all(adopted.map((a) => db.update(theses).set({ notePageId: a.notePageId }).where(eq(theses.id, a.id))))
  return new Map([...found].map(([instrumentId, n]) => [instrumentId, { pageId: n.id, excerpt: n.excerpt, updatedAt: n.updatedAt.toISOString() }]))
}

/**
 * WATCH-01 list: every stock / ETF the user holds (with or without a thesis yet) plus theses
 * written for instruments that are not held. Due reviews first, then missing theses, then by size.
 */
export async function listTheses(userId: string, valuation?: Valuation): Promise<ThesisView[]> {
  const v = valuation ?? (await getValuation(userId))
  const today = v.today
  const [rows, settings] = await Promise.all([db.select().from(theses).where(eq(theses.userId, userId)), getSettings(userId)])
  const thesisBy = new Map(rows.map((t) => [t.instrumentId, t]))

  const held = new Map<string, { inst: InstrumentLite; weightOfTotalPct: number; valueThb: number; price: number; date: ISODate | null }>()
  for (const p of v.portfolios) {
    for (const h of p.holdings) {
      if (!needsThesis(h.assetClass) && !thesisBy.has(h.instrumentId)) continue
      const cur = held.get(h.instrumentId)
      if (cur) {
        cur.weightOfTotalPct += h.weightOfTotalPct
        cur.valueThb += h.valueThb
      } else {
        held.set(h.instrumentId, {
          inst: { id: h.instrumentId, symbol: h.symbol, name: h.name, market: h.market, assetClass: h.assetClass, currency: h.currency },
          weightOfTotalPct: h.weightOfTotalPct,
          valueThb: h.valueThb,
          price: h.price,
          date: h.priceDate,
        })
      }
    }
  }
  const notHeld = rows.filter((t) => !held.has(t.instrumentId)).map((t) => t.instrumentId)
  const noteBy = await thesisNotes(userId, [...held.keys(), ...notHeld], rows)
  const staleDays = settings.resolvedThresholds.thesisStaleDays
  const out: ThesisView[] = []
  for (const h of held.values()) {
    out.push(thesisViewOf(h.inst, thesisBy.get(h.inst.id), h, { price: h.price, date: h.date }, today, staleDays, noteBy.get(h.inst.id)))
  }
  if (notHeld.length) {
    const [insts, prices] = await Promise.all([db.select().from(instruments).where(inArray(instruments.id, notHeld)), getLatestPrices(notHeld)])
    for (const i of insts) {
      const q = prices.get(i.id)
      out.push(thesisViewOf(i, thesisBy.get(i.id), undefined, q ? { price: q.close.toNumber(), date: q.date } : undefined, today, staleDays, noteBy.get(i.id)))
    }
  }
  const rank = (t: ThesisView) => (t.reviewDue ? 0 : !t.thesis ? 1 : t.stale ? 2 : 3)
  return out.sort((a, b) => rank(a) - rank(b) || b.reviewOverdueDays - a.reviewOverdueDays || b.valueThb - a.valueThb || a.symbol.localeCompare(b.symbol))
}

/** One instrument's thesis view (for the instrument page); null when the instrument does not exist. */
export async function getThesisView(userId: string, instrumentId: string, valuation?: Valuation): Promise<ThesisView | null> {
  const [inst] = await db.select().from(instruments).where(eq(instruments.id, instrumentId))
  if (!inst) return null
  const v = valuation ?? (await getValuation(userId))
  const [[row], settings, prices] = await Promise.all([
    db
      .select()
      .from(theses)
      .where(and(eq(theses.userId, userId), eq(theses.instrumentId, instrumentId))),
    getSettings(userId),
    getLatestPrices([instrumentId]),
  ])
  const holdings = v.portfolios.flatMap((p) => p.holdings.filter((h) => h.instrumentId === instrumentId))
  const held = holdings.length
    ? { weightOfTotalPct: holdings.reduce((a, h) => a + h.weightOfTotalPct, 0), valueThb: holdings.reduce((a, h) => a + h.valueThb, 0) }
    : undefined
  const q = prices.get(instrumentId)
  const note = (await thesisNotes(userId, [instrumentId], row ? [row] : [])).get(instrumentId)
  return thesisViewOf(inst, row, held, q ? { price: q.close.toNumber(), date: q.date } : undefined, v.today, settings.resolvedThresholds.thesisStaleDays, note)
}

async function instrumentOrThrow(instrumentId: string) {
  const [inst] = await db.select().from(instruments).where(eq(instruments.id, instrumentId))
  if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
  return inst
}

/** WATCH-01: create or update the short thesis. A brand-new thesis counts as reviewed today. */
export async function saveThesis(userId: string, input: ThesisInput): Promise<ThesisRow> {
  await instrumentOrThrow(input.instrumentId)
  const values = {
    role: input.role,
    reason: input.reason?.trim() || null,
    targetPrice: input.targetPrice && input.targetPrice > 0 ? String(input.targetPrice) : null,
    exitCondition: input.exitCondition?.trim() || null,
    nextReviewDate: input.nextReviewDate ?? null,
  }
  const [row] = await db
    .insert(theses)
    .values({ userId, instrumentId: input.instrumentId, ...values, lastReviewedAt: new Date() })
    .onConflictDoUpdate({ target: [theses.userId, theses.instrumentId], set: values })
    .returning()
  return row!
}

/**
 * "ทบทวนแล้ว": stamps `lastReviewedAt` and moves the next review date forward
 * (default: today + the thesis-stale threshold from Settings, 90 days).
 */
export async function markThesisReviewed(
  userId: string,
  instrumentId: string,
  opts: { nextReviewDate?: ISODate | null; today?: ISODate } = {},
): Promise<ThesisRow> {
  const today = opts.today ?? todayBkk()
  const settings = await getSettings(userId)
  const next = opts.nextReviewDate ?? addDays(today, settings.resolvedThresholds.thesisStaleDays || 90)
  const [row] = await db
    .update(theses)
    .set({ lastReviewedAt: new Date(), nextReviewDate: next })
    .where(and(eq(theses.userId, userId), eq(theses.instrumentId, instrumentId)))
    .returning()
  if (!row) throw notFound('ยังไม่มี thesis ของตัวนี้')
  return row
}

export async function deleteThesis(userId: string, instrumentId: string): Promise<void> {
  await db.delete(theses).where(and(eq(theses.userId, userId), eq(theses.instrumentId, instrumentId)))
}

/** Where the thesis notes live in the notebook (one page per instrument). */
export const THESIS_FOLDER = { systemKey: 'THESIS_ROOT', title: 'Thesis รายตัว', icon: '🧭' } as const

/**
 * NOTE-07 "จดบันทึก": the note page of the instrument's thesis, written like any note (text, tables, pasted
 * charts). Reuses the page the thesis already has — or a THESIS note already linked to the instrument — and
 * otherwise creates a blank page in the "Thesis รายตัว" folder. The short thesis is left alone: a note can be
 * started first and the role / target price / review date filled in later.
 */
export async function ensureThesisNote(userId: string, instrumentId: string): Promise<{ pageId: string; created: boolean }> {
  const inst = await instrumentOrThrow(instrumentId)
  const [row] = await db
    .select()
    .from(theses)
    .where(and(eq(theses.userId, userId), eq(theses.instrumentId, instrumentId)))
  const existing = (await thesisNotes(userId, [instrumentId], row ? [row] : [])).get(instrumentId)
  if (existing) return { pageId: existing.pageId, created: false }
  let pageId: string
  try {
    const parentId = await ensureSystemFolder(userId, THESIS_FOLDER.systemKey, { title: THESIS_FOLDER.title, icon: THESIS_FOLDER.icon })
    const page = await createNotePage(userId, {
      parentId,
      type: 'THESIS',
      title: `Thesis: ${inst.symbol}`,
      icon: '🧭',
      content: [],
      props: { symbols: [inst.symbol] },
      links: [{ entityType: 'INSTRUMENT', entityId: instrumentId }],
      lastEditedBy: 'USER',
    })
    pageId = page.id
  } catch (err) {
    if (err instanceof AppError) throw err
    console.error('[watch] createNotePage failed', err)
    throw new AppError('UNAVAILABLE', 'ระบบโน้ตยังไม่พร้อมใช้งาน — เขียน thesis แบบย่อไว้ก่อนได้เลย')
  }
  if (row) await db.update(theses).set({ notePageId: pageId }).where(eq(theses.id, row.id))
  return { pageId, created: true }
}
