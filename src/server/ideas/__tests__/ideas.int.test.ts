// IDEAS module — lens board, market regime, Claude's stock ideas and what the owner does with them
// (real Postgres, mock market data, no network).
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db'
import { actionItems, aiRecommendations, aiReports, instrumentFundamentals, instruments, notePages, notifications, stockIdeas, user, watchFollows, watchlistItems } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import type { ApiScope } from '@/domain/enums'
import { GET as contextGet } from '@/app/api/ai/ideas-context/route'
import { POST as reportsPost } from '@/app/api/ai/reports/route'
import { resetRateLimits } from '@/server/ai/http'
import { evaluate as evaluateAiRules } from '@/server/ai/rules'
import { createApiToken } from '@/server/ai/tokens'
import { createTransaction } from '@/server/core/ledger-write'
import { runRules } from '@/server/core/rules'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { refreshPrices } from '@/server/market'
import { refreshFundamentals } from '@/server/market/fundamentals'
import { refreshRegimeIndices } from '@/server/market/regime'
import { makeInstrument, makePortfolio } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import type { IdeasContext } from '../ai-contract'
import { computeIdeasBoard, getInstrumentLenses } from '../lenses'
import { dismissIdea, followIdea, listStockIdeas, reopenIdea, saveIdeaAsNote, saveIdeaSettings } from '../store'

const t = useTestDb()
const BASE = 'http://localhost:3210'
const today = todayBkk()
const uniq = (p: string) => `${p}${Math.random().toString(36).slice(2, 7).toUpperCase()}`

beforeEach(() => resetRateLimits())

async function token(userId: string, scopes: ApiScope[] = ['ai:read', 'ai:write', 'notes:read', 'notes:write']) {
  return (await createApiToken(userId, { name: 'test', scopes, expiresAt: null })).token
}
const req = (path: string, tok: string | null, body?: unknown) =>
  new Request(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

/** A user who holds one US stock and one Thai fund, follows one Thai stock, and has real (mock) price history. */
async function setup() {
  const userId = await t.user({ name: 'Somchai Jaidee', email: `somchai.${Math.random().toString(36).slice(2)}@example.com` })
  const us = await makePortfolio(userId, { type: 'US_STOCK', name: 'หุ้น US ของ Somchai', currency: 'USD' })
  const funds = await makePortfolio(userId, { type: 'MUTUAL_FUND', name: 'กองทุน' })
  const held = await makeInstrument({ symbol: uniq('HLD'), market: 'US', currency: 'USD', name: 'Held Co', sector: 'Technology' })
  const fund = await makeInstrument({ symbol: uniq('K-RMF'), market: 'TH_FUND', assetClass: 'FUND_EQUITY', name: 'Some fund' })
  const followed = await makeInstrument({ symbol: uniq('DIV'), market: 'SET', name: 'Followed Co' })
  await refreshPrices({ instrumentIds: [held.id, fund.id, followed.id] })
  await refreshFundamentals({ instrumentIds: [held.id, followed.id] })
  const d0 = addDays(today, -300)
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: d0, instrumentId: held.id, quantity: 10, price: 100, fxRate: 35 })
  await createTransaction(userId, { portfolioId: funds.id, type: 'BUY', tradeDate: d0, instrumentId: fund.id, quantity: 1000, price: 10 })
  await db.insert(watchFollows).values({ userId, instrumentId: followed.id })
  return { userId, held, fund, followed }
}

const ideasReport = (reportId: string, ideas: unknown[]) => ({
  report_id: reportId,
  type: 'STOCK_IDEAS',
  summary: ['ตลาด US ยังเป็นขาขึ้น', 'รอบนี้มี 2 ไอเดีย', 'ดูงบไตรมาสหน้า'],
  ideas,
  recommendations: [],
})
const idea = (symbol: string, over: Record<string, unknown> = {}) => ({
  symbol,
  market: 'US',
  name: `${symbol} Inc.`,
  lenses: ['GROWTH'],
  headline: `${symbol} โตสม่ำเสมอ`,
  why: '- ธุรกิจ: ดี',
  risks: '- ราคา: แพง',
  what_to_check: '- งบไตรมาสหน้า',
  entry_note: '- รอย่อ',
  conviction: 4,
  price: 120.5,
  sources: ['https://example.com/a', 'javascript:alert(1)'],
  ...over,
})

describe('lens board', () => {
  it('IDEA-03: scores what the owner holds or follows through every lens that applies; funds are left out', async () => {
    const { userId, held, fund, followed } = await setup()
    // IDEA-04: before the indices exist the regime is unknown, never a guess
    const early = await computeIdeasBoard(userId, { valuation: await computeValuation(userId) })
    expect(early.regimes.map((r) => [r.market, r.state])).toEqual([['US', 'NO_DATA'], ['TH', 'NO_DATA']])
    expect(early.rows.find((r) => r.instrumentId === held.id)!.lenses.find((l) => l.lens === 'CANSLIM')!.checks.find((c) => c.code === 'CANSLIM_M')!.state).toBe('UNKNOWN')
    await refreshRegimeIndices()
    const board = await computeIdeasBoard(userId, { valuation: await computeValuation(userId) })
    expect(board.rows.map((r) => r.instrumentId).sort()).toEqual([held.id, followed.id].sort())
    expect(board.rows.some((r) => r.instrumentId === fund.id)).toBe(false)

    const h = board.rows.find((r) => r.instrumentId === held.id)!
    expect(h).toMatchObject({ held: true, followed: false, regimeMarket: 'US', currency: 'USD', sector: 'Technology' })
    expect(h.weightOfTotalPct).toBeGreaterThan(0)
    expect(h.lenses.map((l) => l.lens)).toEqual(['MOMENTUM', 'GROWTH', 'GARP', 'VALUE', 'QUALITY', 'FSCORE', 'DIVIDEND', 'LOW_VOL', 'CANSLIM'])
    expect(h.priceDate).not.toBeNull()
    expect(h.fundamentals).toMatchObject({ available: true, error: null })
    expect(h.fundamentals.asOf).not.toBeNull()
    // statements and five years of mock history → the growth and momentum checks are known facts
    expect(h.lenses.find((l) => l.lens === 'GROWTH')!.known).toBeGreaterThanOrEqual(5)
    // balance-sheet lines → quality and all nine F-Score signals; a year of prices → volatility and the deepest fall
    expect(h.lenses.find((l) => l.lens === 'QUALITY')!.known).toBe(8)
    expect(h.lenses.find((l) => l.lens === 'FSCORE')!.known).toBe(9)
    const calm = h.lenses.find((l) => l.lens === 'LOW_VOL')!.checks
    expect(calm.find((c) => c.code === 'LV_DRAWDOWN')!.state).not.toBe('UNKNOWN')
    // two names are too few to rank how calm one is
    expect(calm.find((c) => c.code === 'LV_CALM_RANK')!.state).toBe('UNKNOWN')
    expect(h.lenses.find((l) => l.lens === 'MOMENTUM')!.checks.find((c) => c.code === 'MOM_12_1')!.state).not.toBe('UNKNOWN')
    // two names are too few to rank against each other
    expect(h.rsPercentile).toBeNull()
    expect(h.lenses.find((l) => l.lens === 'CANSLIM')!.checks.find((c) => c.code === 'CANSLIM_S')!.state).not.toBe('UNKNOWN')

    const f = board.rows.find((r) => r.instrumentId === followed.id)!
    expect(f).toMatchObject({ held: false, followed: true, regimeMarket: 'TH', weightOfTotalPct: 0 })
    expect(board.priceAsOf).not.toBeNull()
  })

  it('IDEA-04: market regime per region comes from the stored indices', async () => {
    const { userId } = await setup()
    await refreshRegimeIndices()
    const after = await computeIdeasBoard(userId, { valuation: await computeValuation(userId) })
    const us = after.regimes.find((r) => r.market === 'US')!
    expect(us.indexSymbol).toBe('^GSPC')
    expect(after.regimes.find((r) => r.market === 'TH')!.indexSymbol).toBe('TDEX.BK')
    expect(['UPTREND', 'CAUTION', 'DOWNTREND']).toContain(us.state)
    expect(us.checks.find((c) => c.code === 'REG_VIX')!.state).not.toBe('UNKNOWN')
    expect(after.regimes.find((r) => r.market === 'TH')!.checks.some((c) => c.code === 'REG_VIX')).toBe(false)
    // too few names for breadth → unknown, not a fail
    expect(us.checks.find((c) => c.code === 'REG_BREADTH')!.state).toBe('UNKNOWN')
    // the market check of CANSLIM follows the regime
    const m = after.rows.find((r) => r.regimeMarket === 'US')!.lenses.find((l) => l.lens === 'CANSLIM')!.checks.find((c) => c.code === 'CANSLIM_M')!
    expect(m.state).toBe(us.state === 'UPTREND' ? 'PASS' : 'FAIL')
  })

  it('IDEA-03: the instrument page gets lenses for any stock or ETF — and nothing for a fund', async () => {
    const { userId, held, fund } = await setup()
    expect((await getInstrumentLenses(userId, held.id))!.held).toBe(true)
    const stranger = await makeInstrument({ symbol: uniq('ETF'), market: 'US', currency: 'USD', assetClass: 'ETF' })
    await refreshPrices({ instrumentIds: [stranger.id] })
    const row = (await getInstrumentLenses(userId, stranger.id))!
    expect(row).toMatchObject({ held: false, followed: false, rsPercentile: null })
    expect(row.lenses.map((l) => l.lens)).toEqual(['MOMENTUM', 'DIVIDEND', 'LOW_VOL'])
    expect(row.fundamentals.available).toBe(false)
    expect(await getInstrumentLenses(userId, fund.id)).toBeNull()
    expect(await getInstrumentLenses(userId, '00000000-0000-4000-8000-000000000000')).toBeNull()
  })

  it('IDEA-05: "my styles" — up to three known lenses and a note; overrides change the thresholds used', async () => {
    const { userId, held } = await setup()
    expect((await computeIdeasBoard(userId)).settings).toEqual({ styles: [], thresholds: {}, note: null })
    expect(await saveIdeaSettings(userId, { styles: ['DIVIDEND', 'VALUE'], note: '  ไม่เอาหุ้นจีน ' })).toMatchObject({ styles: ['DIVIDEND', 'VALUE'], note: 'ไม่เอาหุ้นจีน' })
    await expect(saveIdeaSettings(userId, { styles: ['BOGUS'] })).rejects.toThrow(/ไม่รู้จัก/)
    await expect(saveIdeaSettings(userId, { styles: ['MOMENTUM', 'GROWTH', 'VALUE', 'DIVIDEND'] })).rejects.toThrow(/ไม่เกิน 3/)
    // a threshold override is kept when the styles are saved again, and is applied
    const settings = await getSettings(userId)
    await db.update((await import('@/db/schema')).userSettings).set({ ideaSettings: { ...settings.ideaSettings, thresholds: { valuePeMax: 999 } } }).where(eq((await import('@/db/schema')).userSettings.userId, userId))
    await saveIdeaSettings(userId, { styles: ['VALUE'] })
    const board = await computeIdeasBoard(userId)
    expect(board.settings).toMatchObject({ styles: ['VALUE'], thresholds: { valuePeMax: 999 }, note: 'ไม่เอาหุ้นจีน' })
    const pe = board.rows.find((r) => r.instrumentId === held.id)!.lenses.find((l) => l.lens === 'VALUE')!.checks.find((c) => c.code === 'VAL_PE')!
    expect(pe.threshold).toBe(999)
  })
})

describe('ideas from Claude', () => {
  it('IDEA-06: a STOCK_IDEAS report stores its ideas once, raises ONE inbox card and ONE notification', async () => {
    const { userId, held } = await setup()
    const tok = await token(userId)
    const body = ideasReport('2026-W50-ideas', [idea('MSFT'), idea('PTT.BK', { market: undefined, lenses: ['income'] }), idea(held.symbol), { symbol: 'BROKEN' }])
    const res = await reportsPost(req('/api/ai/reports', tok, body))
    expect(res.status).toBe(201)
    const json = await res.json()
    expect(json.ideas).toEqual({ stored: 2, ignored: [{ symbol: 'BROKEN', reason: 'INVALID' }, { symbol: held.symbol, reason: 'ALREADY_KNOWN' }] })
    expect(json.recommendations).toBe(0)
    expect(json.note_page_id).not.toBeNull()

    const ideas = await listStockIdeas(userId)
    expect(ideas.map((i) => [i.symbol, i.market, i.status])).toEqual([['MSFT', 'US', 'NEW'], ['PTT', 'SET', 'NEW']])
    expect(ideas[0]).toMatchObject({ lenses: ['GROWTH'], conviction: 4, priceAtIdea: 120.5, sources: ['https://example.com/a'], instrumentId: null, following: false, asOf: today })
    expect(ideas[1]!.lenses).toEqual(['DIVIDEND'])

    const cards = await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.kind, 'STOCK_IDEAS')))
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ source: 'AI', status: 'OPEN', severity: 'INFO', dedupeKey: `ideas:report:${json.id}` })
    expect(cards[0]!.title).toContain('2 ไอเดีย')
    expect(cards[0]!.ref).toMatchObject({ href: '/ideas' })
    expect(await db.select().from(aiRecommendations).where(eq(aiRecommendations.aiReportId, json.id))).toHaveLength(0)
    const notes = await db.select().from(notifications).where(eq(notifications.userId, userId))
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ kind: 'AI_REPORT_NEW', href: '/ideas' })

    // BR-N4: the same report_id again creates nothing
    const again = await reportsPost(req('/api/ai/reports', tok, body))
    expect(again.status).toBe(200)
    expect((await again.json()).ideas).toEqual({ stored: 0, ignored: [] })
    expect(await db.select().from(stockIdeas).where(eq(stockIdeas.userId, userId))).toHaveLength(2)
    expect(await db.select().from(notifications).where(eq(notifications.userId, userId))).toHaveLength(1)
    expect(await db.select().from(aiReports).where(eq(aiReports.userId, userId))).toHaveLength(1)
  })

  it('IDEA-06: a report without usable ideas is still stored and says so; other report types are untouched', async () => {
    const { userId } = await setup()
    const tok = await token(userId)
    const res = await reportsPost(req('/api/ai/reports', tok, ideasReport('2026-W51-ideas', [])))
    expect(res.status).toBe(201)
    expect((await res.json()).ideas).toEqual({ stored: 0, ignored: [] })
    expect(await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.kind, 'STOCK_IDEAS')))).toHaveLength(0)
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, userId))
    expect(n!.title).toContain('ยังไม่มีไอเดีย')
    // `ideas` in another report type is ignored
    const adhoc = await reportsPost(req('/api/ai/reports', tok, { report_id: 'adhoc-1', type: 'AD_HOC', summary: ['x'], ideas: [idea('NVDA')] }))
    expect((await adhoc.json()).ideas).toEqual({ stored: 0, ignored: [] })
    expect(await listStockIdeas(userId)).toEqual([])
  })

  it('IDEA-07: follow — a new name is created with prices and statements and joins the watch list; BR-08: nothing is traded', async () => {
    const { userId } = await setup()
    const tok = await token(userId)
    await reportsPost(req('/api/ai/reports', tok, ideasReport('w1', [idea('KO'), idea('NOSUCHCO')])))
    const [ko, ghost] = await listStockIdeas(userId)
    const { instrumentId } = await followIdea(userId, ko!.id)
    const [inst] = await db.select().from(instruments).where(eq(instruments.id, instrumentId))
    expect(inst).toMatchObject({ symbol: 'KO', market: 'US', assetClass: 'EQUITY' })
    const [follow] = await db.select().from(watchFollows).where(and(eq(watchFollows.userId, userId), eq(watchFollows.instrumentId, instrumentId)))
    expect(follow!.note).toContain('KO โตสม่ำเสมอ')
    expect(await db.select().from(instrumentFundamentals).where(eq(instrumentFundamentals.instrumentId, instrumentId))).toHaveLength(1)
    expect(await db.select().from(watchlistItems).where(eq(watchlistItems.userId, userId))).toHaveLength(0)
    const after = (await listStockIdeas(userId)).find((i) => i.id === ko!.id)!
    expect(after).toMatchObject({ status: 'FOLLOWED', following: true, instrumentId })
    // it is now on the lens board, and following again changes nothing
    expect((await computeIdeasBoard(userId)).rows.some((r) => r.instrumentId === instrumentId)).toBe(true)
    await followIdea(userId, ko!.id)
    expect(await db.select().from(watchFollows).where(eq(watchFollows.userId, userId))).toHaveLength(2)

    // a ticker the price source does not know stays an idea, with a plain reason
    await expect(followIdea(userId, ghost!.id)).rejects.toThrow(/ยังหา NOSUCHCO/)
    expect((await listStockIdeas(userId)).find((i) => i.id === ghost!.id)!.status).toBe('NEW')
    // someone else's idea is not found
    const other = await t.user()
    await expect(followIdea(other, ko!.id)).rejects.toThrow(/ไม่พบไอเดีย/)
  })

  it('IDEA-07 / NOTE-06: keep as an idea note, dismiss, reopen — and the inbox card follows', async () => {
    const { userId } = await setup()
    const tok = await token(userId)
    const posted = await (await reportsPost(req('/api/ai/reports', tok, ideasReport('w1', [idea('AAPL'), idea('NVDA')])))).json()
    const [aapl, nvda] = await listStockIdeas(userId)
    const card = async () => (await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.dedupeKey, `ideas:report:${posted.id}`))))[0]!

    const note = await saveIdeaAsNote(userId, aapl!.id)
    expect(note.created).toBe(true)
    const [page] = await db.select().from(notePages).where(eq(notePages.id, note.pageId))
    expect(page).toMatchObject({ type: 'IDEA', title: 'ไอเดีย: AAPL', props: { status: 'NEW', symbols: ['AAPL'], conviction: 4, tags: ['จากไอเดียหุ้น'] } })
    expect(await saveIdeaAsNote(userId, aapl!.id)).toEqual({ pageId: note.pageId, created: false })
    expect((await listStockIdeas(userId)).find((i) => i.id === aapl!.id)).toMatchObject({ status: 'NOTED', notePageId: note.pageId })
    expect((await card()).status).toBe('OPEN')
    expect((await card()).title).toContain('1 ไอเดีย')

    await dismissIdea(userId, nvda!.id)
    expect((await card()).status).toBe('EXPIRED') // every idea decided → nothing left to look at
    await reopenIdea(userId, nvda!.id)
    expect((await listStockIdeas(userId)).find((i) => i.id === nvda!.id)!.status).toBe('NEW')
    expect((await card()).status).toBe('OPEN')
    await reopenIdea(userId, aapl!.id) // not dismissed → no change
    expect((await listStockIdeas(userId)).find((i) => i.id === aapl!.id)!.status).toBe('NOTED')

    // a newer report takes the card over; the rule run keeps it that way
    await dismissIdea(userId, nvda!.id)
    const next = await (await reportsPost(req('/api/ai/reports', tok, ideasReport('w2', [idea('NVDA'), idea('ADVANC', { market: 'SET' })])))).json()
    expect(next.ideas).toEqual({ stored: 1, ignored: [{ symbol: 'NVDA', reason: 'ALREADY_KNOWN' }] }) // dismissed recently
    expect((await runRules(userId)).find((r) => r.module === 'ideas')).toEqual({ module: 'ideas', ok: true })
    const open = await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.kind, 'STOCK_IDEAS'), eq(actionItems.status, 'OPEN')))
    expect(open.map((c) => c.dedupeKey)).toEqual([`ideas:report:${next.id}`])
  })

  it('IDEA-08: the ideas context carries styles, regime, lens facts and the exclude list — and no personal data', async () => {
    const { userId, held, fund, followed } = await setup()
    await refreshRegimeIndices()
    await saveIdeaSettings(userId, { styles: ['GROWTH'], note: 'ติดต่อ somchai@example.com ได้' })
    const tok = await token(userId)
    await reportsPost(req('/api/ai/reports', tok, ideasReport('w1', [idea('QQQ')])))
    await dismissIdea(userId, (await listStockIdeas(userId))[0]!.id)

    const res = await contextGet(req('/api/ai/ideas-context', tok))
    expect(res.status).toBe(200)
    const ctx = (await res.json()) as IdeasContext
    expect(ctx).toMatchObject({ version: 2, as_of: today, styles: ['GROWTH'], max_ideas: 5 })
    expect(ctx.style_note).toBe('ติดต่อ [email] ได้')
    expect(ctx.thresholds.growthRoePct).toBe(15)
    expect(Object.keys(ctx.lens_guide)).toEqual(['MOMENTUM', 'GROWTH', 'GARP', 'VALUE', 'QUALITY', 'FSCORE', 'DIVIDEND', 'LOW_VOL', 'CANSLIM'])
    expect(ctx.market_regime.map((r) => r.market)).toEqual(['US', 'TH'])
    expect(ctx.universe.map((u) => u.symbol).sort()).toEqual([held.symbol, followed.symbol].sort())
    const h = ctx.universe.find((u) => u.symbol === held.symbol)!
    expect(h).toMatchObject({ held: true, market: 'US', asset_class: 'EQUITY' })
    expect(h.lenses.GROWTH!.checks[0]).toMatchObject({ code: 'GRO_REVENUE_YOY' })
    // the meaning, threshold and unit of a check are said once, not on every instrument
    expect(h.lenses.GROWTH!.checks[0]).not.toHaveProperty('text')
    expect(ctx.check_guide.GRO_REVENUE_YOY).toMatchObject({ threshold: 10, unit: 'pct' })
    expect(ctx.check_guide.GRO_REVENUE_YOY!.text).toContain('รายได้')
    expect(Object.keys(ctx.check_guide)).toEqual(expect.arrayContaining(['QUA_ROE', 'FS_ROA', 'GARP_PEG', 'LV_BETA', 'DIV_GROWTH_STREAK']))
    expect(ctx.market_regime[0]!.checks[0]).toHaveProperty('text')
    expect(h.lenses.CANSLIM!.checks.find((c) => c.code === 'CANSLIM_I')).toMatchObject({ state: 'UNKNOWN', value: null })
    expect(h.lenses.VALUE!.checks.find((c) => c.code === 'VAL_PE')!.note).toContain('ราคาล่าสุด')
    expect(ctx.exclude).toEqual([`SET:${followed.symbol}`, `TH_FUND:${fund.symbol.toUpperCase()}`, `US:${held.symbol}`, 'US:QQQ'].sort())
    expect(ctx.recent_ideas).toEqual([{ symbol: 'QQQ', market: 'US', status: 'DISMISSED', date: today, headline: 'QQQ โตสม่ำเสมอ' }])
    const text = JSON.stringify(ctx)
    const [u] = await db.select().from(user).where(eq(user.id, userId))
    expect(text).not.toContain('Somchai')
    expect(text).not.toContain(u!.email)
    expect(text).not.toMatch(/cost|value_thb|quantity/i)

    // scope: a notes-only token may not read it
    expect((await contextGet(req('/api/ai/ideas-context', await token(userId, ['notes:read'])))).status).toBe(403)
    expect((await contextGet(req('/api/ai/ideas-context', null))).status).toBe(401)
  })

  it('AI-10: the weekly scout is not chased as "stale" until the owner turns the expectation on', async () => {
    const { userId } = await setup()
    await token(userId)
    const valuation = await computeValuation(userId)
    await evaluateAiRules({ userId, today: addDays(today, 60), valuation, settings: await getSettings(userId) })
    const stale = await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.kind, 'AI_STALE')))
    expect(stale.some((a) => a.dedupeKey.includes('STOCK_IDEAS'))).toBe(false)
  })
})
