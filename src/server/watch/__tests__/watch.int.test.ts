import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { aiRecommendations, aiReports, noteLinks, notePages, theses, watchlistItems } from '@/db/schema'
import { listActions } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { savePolicy } from '@/server/goals'
import { createNotePage } from '@/server/notes'
import { saveContent, softDelete } from '@/server/notes/pages'
import {
  addWatchlistItem,
  ensureThesisNote,
  getConcentration,
  getHealthReport,
  getThesisView,
  listTheses,
  listWatchlist,
  markThesisReviewed,
  removeWatchlistItem,
  saveThesis,
  updateWatchlistItem,
} from '../index'
import { evaluate } from '../rules'

const t = useTestDb()
const TODAY = '2026-06-10'
const daysAgo = (n: number) => new Date(new Date(`${TODAY}T05:00:00Z`).getTime() - n * 86_400_000)

async function ctxFor(userId: string, today = TODAY): Promise<RuleContext> {
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  return { userId, today, valuation, settings }
}
const run = async (userId: string, today = TODAY) => evaluate(await ctxFor(userId, today))
const open = (userId: string, kind: string) => listActions(userId, { kinds: [kind] })

let seq = 0
/** A US portfolio: ETF core + big stocks + tiny positions (shape of Flow D). */
async function messyPortfolio(userId: string) {
  const pf = await makePortfolio(userId, { type: 'US_STOCK', name: 'หุ้น US', benchmarkSymbol: `BM${++seq}` })
  const mk = async (symbol: string, value: number, extra: Parameters<typeof makeInstrument>[0] = {}, prices: [number, number] = [100, 100]) => {
    const inst = await makeInstrument({ symbol: `${symbol}${seq}`, market: 'US', ...extra })
    await addTx(userId, pf.id, 'BUY', '2025-01-06', { instrumentId: inst.id, quantity: value / prices[1], price: prices[0] })
    await setPrice(inst.id, '2025-01-06', prices[0])
    await setPrice(inst.id, '2025-12-01', prices[0])
    await setPrice(inst.id, TODAY, prices[1])
    return inst
  }
  const etf = await mk('BM', 60_000, { assetClass: 'ETF', sector: 'ETF' }, [100, 110])
  const big = await mk('BIG', 30_000, { sector: 'Technology' }, [100, 125])
  const fall = await mk('FALL', 7_000, { sector: 'Autos' }, [100, 70])
  const tiny1 = await mk('TINY', 1_500, { sector: 'Technology' })
  const tiny2 = await mk('WEE', 1_500, { sector: 'Media' })
  return { pf, etf, big, fall, tiny1, tiny2 }
}

describe('WATCH-02 holding health score', () => {
  it('WATCH-02 / D-15: scores every holding 0–100, sorted worst → best, with the reasons for each deduction', async () => {
    const userId = await t.user()
    const { pf, etf, big, fall, tiny1 } = await messyPortfolio(userId)
    await db.insert(theses).values([
      { userId, instrumentId: etf.id, role: 'CORE', reason: 'แกนหลัก', lastReviewedAt: daysAgo(10) },
      { userId, instrumentId: big.id, role: 'GROWTH', reason: 'โตดี', lastReviewedAt: daysAgo(20) },
      { userId, instrumentId: fall.id, role: 'SPECULATIVE', lastReviewedAt: daysAgo(200), nextReviewDate: '2026-05-01' },
    ])
    const report = await getHealthReport(userId, (await ctxFor(userId)).valuation)
    expect(report.rows).toHaveLength(5)
    const scores = report.rows.map((r) => r.score)
    expect([...scores].sort((a, b) => a - b)).toEqual(scores)
    expect(report.rows[report.rows.length - 1]!.instrumentId).toBe(etf.id)

    const row = (id: string) => report.rows.find((r) => r.instrumentId === id)!
    expect(row(etf.id)).toMatchObject({ score: 100, grade: 'GOOD', deductions: [], portfolioId: pf.id })
    // BIG beat the benchmark (+25 % vs +10 %) but is 30 % of the portfolio (> 20 % default cap)
    expect(row(big.id).returnPct).toBe(25)
    expect(row(big.id).benchmarkReturnPct).toBe(10)
    expect(row(big.id).deductions.map((d) => d.code)).toEqual(['WEIGHT_LARGE'])
    // FALL: −30 % vs +10 % benchmark, 30 % drawdown, stale thesis
    const f = row(fall.id)
    expect(f.deductions.map((d) => d.code)).toEqual(['UNDERPERFORM', 'DRAWDOWN', 'THESIS_STALE'])
    expect(f.deductions.find((d) => d.code === 'UNDERPERFORM')!.points).toBe(20)
    expect(f.deductions.every((d) => d.reason.th.length > 0 && d.reason.en.length > 0)).toBe(true)
    expect(f.score).toBe(100 - f.deductions.reduce((a, d) => a + d.points, 0))
    // TINY: 1.5 % weight and no thesis
    expect(row(tiny1.id).deductions.map((d) => d.code)).toEqual(['UNDERPERFORM', 'WEIGHT_SMALL', 'THESIS_MISSING'])
    expect(report.counts.GOOD + report.counts.WATCH + report.counts.WEAK).toBe(5)
    expect(report.priceAsOf).toBe(TODAY)
  })

  it('WATCH-02: the latest AI recommendation is an optional input of the score', async () => {
    const userId = await t.user()
    const { big } = await messyPortfolio(userId)
    const v = (await ctxFor(userId)).valuation
    const before = (await getHealthReport(userId, v)).rows.find((r) => r.instrumentId === big.id)!
    const [rep] = await db
      .insert(aiReports)
      .values({ userId, reportId: 'r1', type: 'WEEKLY_PORTFOLIO_REVIEW', summary: [], payload: {}, receivedAt: new Date(`${TODAY}T02:00:00Z`) })
      .returning()
    await db.insert(aiRecommendations).values({ aiReportId: rep!.id, kind: 'TRIM', severity: 'NORMAL', instrumentId: big.id, rationale: 'น้ำหนักสูงเกินไป' })
    const after = (await getHealthReport(userId, v)).rows.find((r) => r.instrumentId === big.id)!
    expect(after.score).toBe(before.score - 10)
    expect(after.deductions.find((d) => d.code === 'AI_SIGNAL')!.reason.th).toContain('น้ำหนักสูงเกินไป')
  })
})

describe('WATCH-03 monthly hygiene check', () => {
  it('WATCH-03 / Flow D: one HYGIENE action per portfolio per month listing the flagged symbols; cleared when the portfolio is clean', async () => {
    const userId = await t.user()
    const { pf, etf, big, fall, tiny1, tiny2 } = await messyPortfolio(userId)
    await savePolicy(userId, pf.id, { maxHoldings: 4, targetAllocation: [] })
    await db.insert(theses).values([
      { userId, instrumentId: etf.id, role: 'CORE', lastReviewedAt: daysAgo(10) },
      { userId, instrumentId: big.id, role: 'GROWTH', lastReviewedAt: daysAgo(20) },
      { userId, instrumentId: fall.id, role: 'SPECULATIVE', lastReviewedAt: daysAgo(200) },
    ])

    const report = await getHealthReport(userId, (await ctxFor(userId)).valuation)
    const h = report.hygiene.find((x) => x.portfolioId === pf.id)!
    expect(h.counts).toEqual({ TOO_SMALL: 2, OVERLAP: 0, THESIS_STALE: 3, TOO_MANY: 1 })
    // facts only — the rule never picks a holding to merge into or to cut (that is Claude's call)
    expect(h.flags.every((f) => !('mergeInto' in f) && !('suggestion' in f))).toBe(true)
    expect(h.flags.find((f) => f.type === 'TOO_MANY')).toMatchObject({ symbols: [expect.any(String)] })

    await run(userId)
    await run(userId)
    const actions = await open(userId, 'HYGIENE')
    expect(actions).toHaveLength(1)
    const a = actions[0]!
    expect(a.dedupeKey).toBe(`hygiene:${pf.id}:2026-06`)
    expect(a.severity).toBe('NORMAL')
    expect(a.ref.href).toContain('/watch?tab=hygiene')
    expect(a.body).toContain(tiny1.symbol)
    expect(a.body).toContain(tiny2.symbol)
    expect(a.body).toContain(fall.symbol)
    expect(a.body).toContain('ถือ 5 ตัว แผนกำหนดไม่เกิน 4 ตัว')
    expect(a.title).toContain('ควรทบทวน')
    expect(a.title).not.toContain('รวม/ตัด')
    expect(a.body).not.toContain('พิจารณารวมเข้า')
    expect(a.body).toContain('Claude จะเสนอ')
    const payload = a.payload as { symbols: string[]; tooSmall: string[]; thesisStale: string[]; flags: Record<string, unknown>[] }
    expect(payload.flags.every((f) => Object.keys(f).sort().join() === 'flagType,reason,symbols')).toBe(true)
    expect(payload.tooSmall.sort()).toEqual([tiny1.symbol, tiny2.symbol].sort())
    expect(payload.thesisStale).toContain(fall.symbol)

    // clean up: sell the tiny ones and review the stale thesis
    await addTx(userId, pf.id, 'SELL', TODAY, { instrumentId: tiny1.id, quantity: 15, price: 100 })
    await addTx(userId, pf.id, 'SELL', TODAY, { instrumentId: tiny2.id, quantity: 15, price: 100 })
    await markThesisReviewed(userId, fall.id, { today: TODAY })
    await run(userId)
    expect(await open(userId, 'HYGIENE')).toHaveLength(0)
  })

  it('WATCH-03: sinking-fund and tax-fund portfolios are not part of the stock hygiene check', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { type: 'TAX_FUND' })
    const fund = await makeInstrument({ market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    await addTx(userId, pf.id, 'BUY', '2025-01-06', { instrumentId: fund.id, quantity: 100, price: 10 })
    await setPrice(fund.id, TODAY, 10)
    const report = await getHealthReport(userId, (await ctxFor(userId)).valuation)
    expect(report.rows).toEqual([])
    expect(report.hygiene).toEqual([])
    expect(report.averageScore).toBeNull()
    await run(userId)
    expect(await open(userId, 'HYGIENE')).toHaveLength(0)
  })
})

describe('WATCH-01 thesis', () => {
  it('WATCH-01: thesis CRUD, review-due action, and "ทบทวนแล้ว" sets lastReviewedAt + the next date', async () => {
    const userId = await t.user()
    const { fall, big } = await messyPortfolio(userId)
    await saveThesis(userId, { instrumentId: fall.id, role: 'SPECULATIVE', reason: 'เก็งฟื้นตัว', targetPrice: 105, exitCondition: 'ขาดทุนเกิน 40%', nextReviewDate: '2026-06-01' })
    await saveThesis(userId, { instrumentId: big.id, role: 'GROWTH', nextReviewDate: '2026-09-01' })

    const v = (await ctxFor(userId)).valuation
    const list = await listTheses(userId, v)
    expect(list).toHaveLength(5) // every held stock / ETF has a thesis slot
    expect(list[0]).toMatchObject({ instrumentId: fall.id, reviewDue: true, reviewOverdueDays: 9, upsidePct: 50, held: true })
    expect(list[0]!.thesis).toMatchObject({ role: 'SPECULATIVE', targetPrice: 105, daysSinceReview: 0 })
    expect(list.filter((x) => !x.thesis)).toHaveLength(3)

    await run(userId)
    const [due] = await open(userId, 'THESIS_REVIEW')
    expect(due).toMatchObject({ dedupeKey: `thesis:${fall.id}:2026-06-01`, dueDate: '2026-06-01', severity: 'NORMAL' })
    expect(due!.title).toContain('เลยมา 9 วัน')
    expect(due!.body).toContain('เก็งฟื้นตัว')
    expect(await open(userId, 'THESIS_REVIEW')).toHaveLength(1)

    const reviewed = await markThesisReviewed(userId, fall.id, { today: TODAY })
    expect(reviewed.nextReviewDate).toBe('2026-09-08') // + 90 days (Settings threshold)
    expect(reviewed.lastReviewedAt).toBeInstanceOf(Date)
    await run(userId)
    expect(await open(userId, 'THESIS_REVIEW')).toHaveLength(0)

    const view = await getThesisView(userId, fall.id, v)
    expect(view).toMatchObject({ reviewDue: false, stale: false })
    expect(await getThesisView(userId, '00000000-0000-0000-0000-000000000000', v)).toBeNull()
    await expect(markThesisReviewed(userId, (await makeInstrument()).id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('NOTE-07: "จดบันทึก" opens a blank THESIS note linked to the instrument, in the thesis folder — the same page every time', async () => {
    const userId = await t.user()
    const inst = await makeInstrument()
    await saveThesis(userId, { instrumentId: inst.id, role: 'GROWTH', reason: 'ผู้นำตลาด' })

    const first = await ensureThesisNote(userId, inst.id)
    expect(first.created).toBe(true)
    const [row] = await db.select().from(theses).where(eq(theses.instrumentId, inst.id))
    expect(row!.notePageId).toBe(first.pageId)
    const [page] = await db.select().from(notePages).where(eq(notePages.id, first.pageId))
    expect(page).toMatchObject({ type: 'THESIS', title: `Thesis: ${inst.symbol}`, content: [], lastEditedBy: 'USER' })
    const [folder] = await db.select().from(notePages).where(eq(notePages.id, page!.parentId!))
    expect(folder!.props.systemKey).toBe('THESIS_ROOT')
    expect(await db.select().from(noteLinks).where(eq(noteLinks.pageId, first.pageId))).toMatchObject([{ entityType: 'INSTRUMENT', entityId: inst.id }])

    expect(await ensureThesisNote(userId, inst.id)).toEqual({ pageId: first.pageId, created: false })

    // what is written in the note shows on the thesis (list + instrument page)
    await saveContent(userId, first.pageId, page!.version, [{ type: 'paragraph', content: 'รายได้ data center โตต่อเนื่อง' }])
    const view = await getThesisView(userId, inst.id)
    expect(view!.note).toMatchObject({ pageId: first.pageId, excerpt: 'รายได้ data center โตต่อเนื่อง' })
    expect((await listTheses(userId)).find((x) => x.instrumentId === inst.id)!.note!.pageId).toBe(first.pageId)
  })

  it('NOTE-07: a note can be started before the short thesis — no thesis is made up for it, and a thesis written later takes the note', async () => {
    const userId = await t.user()
    const inst = await makeInstrument()
    const note = await ensureThesisNote(userId, inst.id)
    expect(await db.select().from(theses).where(eq(theses.instrumentId, inst.id))).toHaveLength(0)
    expect(await getThesisView(userId, inst.id)).toMatchObject({ thesis: null, note: { pageId: note.pageId } })

    await saveThesis(userId, { instrumentId: inst.id, role: 'CORE' })
    expect((await getThesisView(userId, inst.id))!.note!.pageId).toBe(note.pageId)
    const [row] = await db.select().from(theses).where(eq(theses.instrumentId, inst.id))
    expect(row!.notePageId).toBe(note.pageId)
  })

  it('NOTE-07: a THESIS note already linked to the instrument is taken instead of a second page; a trashed note is replaced', async () => {
    const userId = await t.user()
    const inst = await makeInstrument()
    await saveThesis(userId, { instrumentId: inst.id, role: 'CORE' })
    const own = await createNotePage(userId, { type: 'THESIS', title: 'ทำไมถือตัวนี้', markdown: 'เขียนไว้ในสมุดโน้ตก่อนแล้ว', links: [{ entityType: 'INSTRUMENT', entityId: inst.id }] })
    // other notes of the instrument are not its thesis
    await createNotePage(userId, { type: 'RESEARCH', title: 'ข่าวล่าสุด', markdown: 'x', links: [{ entityType: 'INSTRUMENT', entityId: inst.id }] })

    expect((await getThesisView(userId, inst.id))!.note).toMatchObject({ pageId: own.id, excerpt: 'เขียนไว้ในสมุดโน้ตก่อนแล้ว' })
    expect(await ensureThesisNote(userId, inst.id)).toEqual({ pageId: own.id, created: false })
    // another user's thesis never sees it
    const other = await t.user()
    expect((await getThesisView(other, inst.id))!.note).toBeNull()

    await softDelete(userId, own.id)
    expect((await getThesisView(userId, inst.id))!.note).toBeNull()
    const fresh = await ensureThesisNote(userId, inst.id)
    expect(fresh.created).toBe(true)
    expect(fresh.pageId).not.toBe(own.id)
  })
})

describe('WATCH-05 watchlist', () => {
  it('WATCH-05: watchlist CRUD with distance to the target buy price; alert when the price reaches it (as a buy plan)', async () => {
    const userId = await t.user()
    const near = await makeInstrument({ symbol: `NEAR${++seq}` })
    const far = await makeInstrument({ symbol: `FAR${seq}` })
    await setPrice(near.id, '2026-06-09', 104)
    await setPrice(near.id, TODAY, 102)
    await setPrice(far.id, TODAY, 150)

    const item = await addWatchlistItem(userId, { instrumentId: near.id, targetBuyPrice: 100, note: 'รอย่อ' })
    await addWatchlistItem(userId, { instrumentId: far.id, targetBuyPrice: 100 })
    await expect(addWatchlistItem(userId, { instrumentId: near.id })).rejects.toMatchObject({ code: 'CONFLICT' })

    const v = (await ctxFor(userId)).valuation
    let list = await listWatchlist(userId, v)
    // every entry is a buy plan now: the target price is a "ราคา ≤ X" condition (WATCH-07); distance = % the price still has to fall
    expect(list.map((w) => [w.symbol, w.distancePct, w.hit, w.near])).toEqual([
      [near.symbol, 1.96, false, true],
      [far.symbol, 33.33, false, false],
    ])
    expect(list[0]!.conditions).toMatchObject([{ type: 'PRICE_AT_OR_BELOW', params: { price: 100 }, state: 'NOT_MET' }])
    expect(list[0]).toMatchObject({ price: 102, priceDate: TODAY, held: false, note: 'รอย่อ' })
    expect(list[0]!.dayChangePct).toBeCloseTo(-1.92, 2)

    await run(userId)
    expect(await open(userId, 'WATCHLIST_HIT')).toHaveLength(0)

    await setPrice(near.id, TODAY, 98)
    await run(userId)
    await run(userId)
    const hits = await open(userId, 'WATCHLIST_HIT')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ dedupeKey: `watchlist:${item.id}:plan:${TODAY}` })
    expect(hits[0]!.title).toContain(near.symbol)
    expect(hits[0]!.ref.href).toBe(`/watch?tab=watchlist&plan=${item.id}`)
    list = await listWatchlist(userId, v)
    expect(list[0]).toMatchObject({ hit: true, ready: true, status: 'READY' })
    expect((await db.select().from(watchlistItems).where(eq(watchlistItems.id, item.id)))[0]!.alertedAt).toBeInstanceOf(Date)

    // lowering the target below the price clears the alert
    await updateWatchlistItem(userId, item.id, { targetBuyPrice: 90, note: 'รอย่อ' })
    await run(userId)
    expect(await open(userId, 'WATCHLIST_HIT')).toHaveLength(0)

    await removeWatchlistItem(userId, item.id)
    expect(await listWatchlist(userId, v)).toHaveLength(1)
  })
})

describe('WATCH-04 concentration (light)', () => {
  it('WATCH-04: weight per holding and sector and the top-10 share, for all watched portfolios or one', async () => {
    const userId = await t.user()
    const { pf, etf } = await messyPortfolio(userId)
    const other = await makePortfolio(userId, { type: 'TH_STOCK' })
    const th = await makeInstrument({ sector: 'Energy' })
    await addTx(userId, other.id, 'BUY', '2025-01-06', { instrumentId: th.id, quantity: 1000, price: 100 })
    await setPrice(th.id, TODAY, 100)
    const v = (await ctxFor(userId)).valuation

    const all = await getConcentration(userId, null, v)
    expect(all.totalThb).toBe(200_000)
    expect(all.holdings[0]).toMatchObject({ key: th.symbol, weightPct: 50 })
    expect(all.top10Pct).toBe(100)
    expect(all.scope.portfolios).toHaveLength(2)

    const one = await getConcentration(userId, pf.id, v)
    expect(one.totalThb).toBe(100_000)
    expect(one.holdings[0]).toMatchObject({ key: etf.symbol, weightPct: 60 })
    expect(one.sectors.find((s) => s.key === 'Technology')).toMatchObject({ weightPct: 31.5, count: 2 })
    expect(one.scope.portfolioId).toBe(pf.id)
  })
})
