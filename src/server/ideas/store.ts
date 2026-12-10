/**
 * Stock ideas (IDEA-06, IDEA-07 proposed): what Claude's weekly scout proposed and what the
 * owner did with each one — follow it, keep it as an idea note, or dismiss it. Nothing here
 * trades (BR-08): "follow" only adds the name to the watch list and the daily research queue.
 */
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiReports, instruments, stockIdeas, userSettings, watchFollows } from '@/db/schema'
import { safeSources } from '@/domain/ai-report'
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import type { Market } from '@/domain/enums'
import { LENSES, type Lens } from '@/domain/lenses'
import {
  DISMISS_QUIET_DAYS,
  IDEA_NOTE_MAX,
  MAX_STYLES,
  ideaKey,
  ideaNoteMarkdown,
  resolveIdeaSettings,
  type IdeaSettingsResolved,
  type StockIdea,
  type StockIdeaStatus,
} from '@/domain/stock-ideas'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import { getLatestPrices } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { getValuation } from '@/server/core/valuation'
import { invalid, notFound } from '@/server/errors'
import { ensureInstrument, searchInstruments } from '@/server/market'
import { refreshFundamentals } from '@/server/market/fundamentals'
import { getWatchlistInstrumentsForAi } from '@/server/watch/ai-contract'
import { followInstrument } from '@/server/watch/follows'

export type StockIdeaRow = typeof stockIdeas.$inferSelect

export type IdeaView = {
  id: string
  symbol: string
  market: Market
  name: string | null
  /** set once the instrument exists in the app (links to its page) */
  instrumentId: string | null
  lenses: Lens[]
  headline: string
  why: string | null
  risks: string | null
  whatToCheck: string | null
  entryNote: string | null
  conviction: number | null
  sources: string[]
  priceAtIdea: number | null
  status: StockIdeaStatus
  /** the owner follows this instrument now (whatever the idea's status) */
  following: boolean
  notePageId: string | null
  reportId: string
  /** date the idea arrived */
  asOf: ISODate
}

export const INBOX_PREFIX = 'ideas:report:'
const LENS_SET: readonly string[] = LENSES

function viewOf(r: StockIdeaRow, receivedAt: Date, following: Set<string>): IdeaView {
  return {
    id: r.id,
    symbol: r.symbol,
    market: r.market,
    name: r.name,
    instrumentId: r.instrumentId,
    lenses: r.lenses.filter((l) => LENS_SET.includes(l)),
    headline: r.headline,
    why: r.why,
    risks: r.risks,
    whatToCheck: r.whatToCheck,
    entryNote: r.entryNote,
    conviction: r.conviction,
    sources: r.sources,
    priceAtIdea: r.priceAtIdea === null ? null : Number(r.priceAtIdea),
    status: r.status,
    following: r.instrumentId !== null && following.has(r.instrumentId),
    notePageId: r.notePageId,
    reportId: r.aiReportId,
    asOf: todayBkk(receivedAt),
  }
}

/** Ideas, newest report first, in the order Claude ranked them. */
export async function listStockIdeas(userId: string, opts: { statuses?: StockIdeaStatus[]; limit?: number } = {}): Promise<IdeaView[]> {
  const [rows, follows] = await Promise.all([
    db
      .select({ idea: stockIdeas, receivedAt: aiReports.receivedAt })
      .from(stockIdeas)
      .innerJoin(aiReports, eq(aiReports.id, stockIdeas.aiReportId))
      .where(and(eq(stockIdeas.userId, userId), opts.statuses ? inArray(stockIdeas.status, opts.statuses) : undefined))
      .orderBy(desc(aiReports.receivedAt), stockIdeas.position)
      .limit(opts.limit ?? 60),
    db.select({ id: watchFollows.instrumentId }).from(watchFollows).where(eq(watchFollows.userId, userId)),
  ])
  const following = new Set(follows.map((f) => f.id))
  return rows.map((r) => viewOf(r.idea, r.receivedAt, following))
}

/**
 * Keys ("MARKET:SYMBOL") Claude must not propose: held, followed, on a buy plan, or dismissed
 * within the quiet period.
 */
export async function excludedIdeaKeys(userId: string, today: ISODate = todayBkk()): Promise<Set<string>> {
  const [valuation, watched, dismissed] = await Promise.all([
    getValuation(userId),
    getWatchlistInstrumentsForAi(userId),
    db
      .select({ symbol: stockIdeas.symbol, market: stockIdeas.market })
      .from(stockIdeas)
      .where(
        and(
          eq(stockIdeas.userId, userId),
          eq(stockIdeas.status, 'DISMISSED'),
          gte(stockIdeas.decidedAt, new Date(`${addDays(today, -DISMISS_QUIET_DAYS)}T00:00:00+07:00`)),
        ),
      ),
  ])
  const keys = new Set<string>()
  for (const p of valuation.portfolios) for (const h of p.holdings) if (h.quantity > 0) keys.add(ideaKey(h.symbol.toUpperCase(), h.market))
  for (const w of watched) keys.add(ideaKey(w.symbol.toUpperCase(), w.market))
  for (const d of dismissed) keys.add(ideaKey(d.symbol, d.market))
  return keys
}

/** SET and mai share Yahoo's `.BK` suffix, so a symbol on one is the same company on the other. */
const sameListing = (a: string, b: string) => a === b || (['SET', 'MAI'].includes(a) && ['SET', 'MAI'].includes(b))

async function findInstrument(symbol: string, market: Market) {
  const rows = await db
    .select({ id: instruments.id, market: instruments.market })
    .from(instruments)
    .where(eq(sql`upper(${instruments.symbol})`, symbol))
  return rows.find((r) => r.market === market) ?? rows.find((r) => sameListing(r.market, market)) ?? null
}

/**
 * Stores the ideas of one report. Names the owner already holds / follows, or dismissed
 * recently, are skipped with a reason; no instrument is created here (that happens on follow).
 */
export async function applyStockIdeas(
  userId: string,
  aiReportId: string,
  ideas: readonly StockIdea[],
): Promise<{ stored: number; ignored: { symbol: string; reason: string }[] }> {
  const ignored: { symbol: string; reason: string }[] = []
  if (ideas.length === 0) return { stored: 0, ignored }
  const excluded = await excludedIdeaKeys(userId)
  const rows: (typeof stockIdeas.$inferInsert)[] = []
  for (const idea of ideas) {
    const twin = idea.market === 'SET' ? 'MAI' : idea.market === 'MAI' ? 'SET' : null
    if (excluded.has(ideaKey(idea.symbol, idea.market)) || (twin && excluded.has(ideaKey(idea.symbol, twin)))) {
      ignored.push({ symbol: idea.symbol, reason: 'ALREADY_KNOWN' })
      continue
    }
    const inst = await findInstrument(idea.symbol, idea.market)
    const stored = inst ? (await getLatestPrices([inst.id])).get(inst.id) : undefined
    rows.push({
      userId,
      aiReportId,
      position: rows.length,
      symbol: idea.symbol,
      market: idea.market,
      name: idea.name,
      instrumentId: inst?.id ?? null,
      lenses: idea.lenses,
      headline: idea.headline,
      why: idea.why,
      risks: idea.risks,
      whatToCheck: idea.whatToCheck,
      entryNote: idea.entryNote,
      conviction: idea.conviction,
      sources: safeSources(idea.sources),
      priceAtIdea: idea.price !== null ? idea.price.toFixed(6) : (stored?.close.toFixed(6) ?? null),
    })
  }
  if (rows.length) await db.insert(stockIdeas).values(rows).onConflictDoNothing()
  return { stored: rows.length, ignored }
}

/**
 * One inbox card for the newest report that still has undecided ideas (never one per idea);
 * older reports' cards expire, and the card goes away once every idea was decided.
 */
export async function syncIdeasInbox(userId: string): Promise<void> {
  const fresh = await db
    .select({ reportId: stockIdeas.aiReportId, symbol: stockIdeas.symbol, lenses: stockIdeas.lenses, receivedAt: aiReports.receivedAt })
    .from(stockIdeas)
    .innerJoin(aiReports, eq(aiReports.id, stockIdeas.aiReportId))
    .where(and(eq(stockIdeas.userId, userId), eq(stockIdeas.status, 'NEW')))
    .orderBy(desc(aiReports.receivedAt), stockIdeas.position)
  const latest = fresh[0]?.reportId
  if (!latest) {
    await resolveActions(userId, INBOX_PREFIX, [])
    return
  }
  const ideas = fresh.filter((f) => f.reportId === latest)
  const key = `${INBOX_PREFIX}${latest}`
  const names = ideas.slice(0, 4).map((i) => i.symbol).join(', ')
  await upsertAction(userId, {
    source: 'AI',
    kind: 'STOCK_IDEAS',
    severity: 'INFO',
    title: `Claude เสนอ ${ideas.length} ไอเดียหุ้นใหม่ให้ดู`,
    body: [
      `รอบนี้มี ${names}${ideas.length > 4 ? ' และอื่น ๆ' : ''} — เป็นรายชื่อให้ศึกษาต่อ ไม่ใช่คำแนะนำให้ซื้อทันที`,
      'เปิดอ่านเหตุผลและความเสี่ยงของแต่ละตัว แล้วเลือกว่าจะ "ติดตาม" (ระบบจะดึงราคาและให้ AI ไล่ดูทุกวัน) "เก็บเป็นโน้ตไอเดีย" หรือ "ไม่สนใจ"',
    ].join('\n'),
    ref: { href: routes.ideas(), aiReportId: latest },
    payload: { aiReportId: latest, symbols: ideas.map((i) => i.symbol) },
    dedupeKey: key,
  })
  await resolveActions(userId, INBOX_PREFIX, [key])
}

async function ownIdea(userId: string, id: string): Promise<StockIdeaRow> {
  const [row] = await db.select().from(stockIdeas).where(and(eq(stockIdeas.id, id), eq(stockIdeas.userId, userId)))
  if (!row) throw notFound('ไม่พบไอเดียนี้')
  return row
}

/** The instrument behind an idea, created (with ~5 years of prices) when the app has not seen it yet. */
async function resolveIdeaInstrument(idea: StockIdeaRow): Promise<string> {
  if (idea.instrumentId) return idea.instrumentId
  const known = await findInstrument(idea.symbol, idea.market)
  if (known) return known.id
  const found = await searchInstruments(idea.symbol, { market: idea.market, limit: 10 })
  const hit = found.find((c) => c.symbol.toUpperCase() === idea.symbol && sameListing(c.market, idea.market))
  if (!hit) {
    throw notFound(`ยังหา ${idea.symbol} ในแหล่งข้อมูลราคาไม่เจอ — ลองค้นชื่อเองที่หน้า ติดตามหุ้น แล้วกด "ติดตามหุ้น"`)
  }
  return (await ensureInstrument(hit)).id
}

/** "ติดตาม": the name joins the watch list (daily prices + AI research). Idempotent. */
export async function followIdea(userId: string, id: string): Promise<{ instrumentId: string }> {
  const idea = await ownIdea(userId, id)
  const instrumentId = await resolveIdeaInstrument(idea)
  await followInstrument(userId, { instrumentId, note: `ไอเดียจาก Claude: ${idea.headline}`.slice(0, 300) })
  const now = new Date()
  await db
    .update(stockIdeas)
    .set({ status: 'FOLLOWED', instrumentId, followedAt: idea.followedAt ?? now, decidedAt: now })
    .where(eq(stockIdeas.id, id))
  // statements for the lens card — best effort, the daily job retries
  await refreshFundamentals({ instrumentIds: [instrumentId] }).catch((err) => console.warn('[ideas] fundamentals after follow failed', err))
  await syncIdeasInbox(userId)
  return { instrumentId }
}

/** "เก็บเป็นโน้ตไอเดีย" (NOTE-06): an IDEA page in the pipeline; the existing page is reused. */
export async function saveIdeaAsNote(userId: string, id: string): Promise<{ pageId: string; created: boolean }> {
  const idea = await ownIdea(userId, id)
  const notes = await import('@/server/notes')
  if (idea.notePageId) {
    try {
      await notes.getNotePageMarkdown(userId, idea.notePageId)
      return { pageId: idea.notePageId, created: false }
    } catch {
      // the page was deleted → create a new one
    }
  }
  const [report] = await db.select({ receivedAt: aiReports.receivedAt }).from(aiReports).where(eq(aiReports.id, idea.aiReportId))
  const instrumentId = idea.instrumentId ?? (await findInstrument(idea.symbol, idea.market))?.id ?? null
  // "เก็บเข้าบอร์ด": a card on the notes board "ไอเดียที่กำลังศึกษา" via the notes contract (NOTE-06) — tagged
  // "จากไอเดียหุ้น", and an instrument already on the board keeps its one live card
  const page = await notes.addIdeaCard(userId, {
    title: `ไอเดีย: ${idea.symbol}`,
    instrumentId,
    symbols: [idea.symbol],
    source: 'STOCK_IDEAS',
    markdown: ideaNoteMarkdown({ ...idea, lenses: idea.lenses.filter((l) => LENS_SET.includes(l)) }, todayBkk(report?.receivedAt ?? new Date())),
    conviction: idea.conviction,
  })
  await db
    .update(stockIdeas)
    .set({ notePageId: page.id, status: idea.status === 'FOLLOWED' ? 'FOLLOWED' : 'NOTED', decidedAt: new Date() })
    .where(eq(stockIdeas.id, id))
  await syncIdeasInbox(userId)
  return { pageId: page.id, created: page.created }
}

/** "ไม่สนใจ": hides the idea and keeps Claude from proposing the name again for a while. */
export async function dismissIdea(userId: string, id: string): Promise<void> {
  await ownIdea(userId, id)
  await db.update(stockIdeas).set({ status: 'DISMISSED', decidedAt: new Date() }).where(eq(stockIdeas.id, id))
  await syncIdeasInbox(userId)
}

/** Undo of a dismissal — back to where it was (followed / noted / new). */
export async function reopenIdea(userId: string, id: string): Promise<void> {
  const idea = await ownIdea(userId, id)
  if (idea.status !== 'DISMISSED') return
  const status: StockIdeaStatus = idea.followedAt ? 'FOLLOWED' : idea.notePageId ? 'NOTED' : 'NEW'
  await db.update(stockIdeas).set({ status, decidedAt: status === 'NEW' ? null : idea.decidedAt }).where(eq(stockIdeas.id, id))
  await syncIdeasInbox(userId)
}

/** IDEA-05: "สไตล์ของฉัน" (up to three lenses) and a free note for Claude. Threshold overrides are kept. */
export async function saveIdeaSettings(userId: string, input: { styles: string[]; note?: string | null }): Promise<IdeaSettingsResolved> {
  const unknown = input.styles.filter((s) => !LENS_SET.includes(s))
  if (unknown.length) throw invalid(`ไม่รู้จักแนวการลงทุน: ${unknown.join(', ')}`)
  if (new Set(input.styles).size > MAX_STYLES) throw invalid(`เลือกได้ไม่เกิน ${MAX_STYLES} แนว`)
  const current = (await getSettings(userId)).ideaSettings
  const next = {
    ...current,
    styles: [...new Set(input.styles)],
    note: input.note === undefined ? (current.note ?? null) : input.note?.trim().slice(0, IDEA_NOTE_MAX) || null,
  }
  await db.update(userSettings).set({ ideaSettings: next }).where(eq(userSettings.userId, userId))
  return resolveIdeaSettings(next)
}
