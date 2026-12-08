/** Thesis per instrument (WATCH-01) and the long-form thesis note (NOTE-07). */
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
  notePageId: string | null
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
  notePageId: t.notePageId,
})

export type InstrumentLite = { id: string; symbol: string; name: string; market: Market; assetClass: AssetClass; currency: Currency }

export function thesisViewOf(
  inst: InstrumentLite,
  t: ThesisRow | undefined,
  held: { weightOfTotalPct: number; valueThb: number } | undefined,
  quote: { price: number; date: ISODate | null } | undefined,
  today: ISODate,
  staleDays: number,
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
    upsidePct: d?.targetPrice && price && price > 0 ? Math.round((d.targetPrice / price - 1) * 10000) / 100 : null,
    reviewDue: !!d?.nextReviewDate && d.nextReviewDate <= today,
    reviewOverdueDays: overdue,
    stale: !!d && staleDays > 0 && d.daysSinceReview !== null && d.daysSinceReview > staleDays,
  }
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
  const out: ThesisView[] = []
  for (const h of held.values()) {
    out.push(thesisViewOf(h.inst, thesisBy.get(h.inst.id), h, { price: h.price, date: h.date }, today, settings.resolvedThresholds.thesisStaleDays))
  }
  const notHeld = rows.filter((t) => !held.has(t.instrumentId)).map((t) => t.instrumentId)
  if (notHeld.length) {
    const [insts, prices] = await Promise.all([db.select().from(instruments).where(inArray(instruments.id, notHeld)), getLatestPrices(notHeld)])
    for (const i of insts) {
      const q = prices.get(i.id)
      out.push(thesisViewOf(i, thesisBy.get(i.id), undefined, q ? { price: q.close.toNumber(), date: q.date } : undefined, today, settings.resolvedThresholds.thesisStaleDays))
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
  return thesisViewOf(inst, row, held, q ? { price: q.close.toNumber(), date: q.date } : undefined, v.today, settings.resolvedThresholds.thesisStaleDays)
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

const ROLE_TH: Record<ThesisRole, string> = { CORE: 'Core — แกนหลัก', GROWTH: 'Growth — เติบโต', DIVIDEND: 'Dividend — ปันผล', SPECULATIVE: 'Speculative — เก็งกำไร' }

function thesisMarkdown(symbol: string, name: string, t: ThesisRow): string {
  return [
    `> หน้านี้คือ thesis ฉบับเต็มของ **${symbol}** (${name}) — สรุปสั้นอยู่ที่หน้า "ติดตามหุ้น"`,
    '',
    '## ทำไมถึงถือตัวนี้',
    t.reason ?? '_ยังไม่ได้เขียน_',
    '',
    '## บทบาทในพอร์ต',
    ROLE_TH[t.role],
    '',
    '## ราคาเป้าหมาย & มูลค่าที่เหมาะสม',
    t.targetPrice ? `ราคาเป้าหมาย: ${Number(t.targetPrice)}` : '_ยังไม่ได้ตั้ง_',
    '',
    '## จะขายเมื่อไร',
    t.exitCondition ?? '_ยังไม่ได้เขียน_',
    '',
    '## ความเสี่ยงที่ต้องจับตา',
    '- ',
    '',
    '## บันทึกการทบทวน',
    '- ',
  ].join('\n')
}

/**
 * NOTE-07 "เขียน thesis ฉบับเต็ม": returns the THESIS note page linked to the instrument,
 * creating it (and the short thesis row, if missing) on first use. Throws
 * `AppError('UNAVAILABLE')` while the notes module cannot create pages.
 */
export async function ensureThesisNote(userId: string, instrumentId: string): Promise<{ pageId: string; created: boolean }> {
  const inst = await instrumentOrThrow(instrumentId)
  let [row] = await db
    .select()
    .from(theses)
    .where(and(eq(theses.userId, userId), eq(theses.instrumentId, instrumentId)))
  if (!row) row = await saveThesis(userId, { instrumentId, role: 'CORE' })
  const notes = await import('@/server/notes')
  if (row.notePageId) {
    try {
      await notes.getNotePageMarkdown(userId, row.notePageId)
      return { pageId: row.notePageId, created: false }
    } catch (err) {
      // the page was deleted (or the notes module is not there yet) → fall through and try to create it
      if (!(err instanceof AppError) && !(err instanceof Error && /not implemented/.test(err.message))) {
        console.warn('[watch] thesis note lookup failed, creating a new page', err)
      }
    }
  }
  let pageId: string
  try {
    const page = await notes.createNotePage(userId, {
      type: 'THESIS',
      title: `Thesis: ${inst.symbol}`,
      icon: '🧭',
      markdown: thesisMarkdown(inst.symbol, inst.name, row),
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
  await db.update(theses).set({ notePageId: pageId }).where(eq(theses.id, row.id))
  return { pageId, created: true }
}
