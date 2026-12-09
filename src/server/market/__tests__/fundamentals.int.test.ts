/**
 * Fundamentals, market-regime indices and volume — real Postgres (throw-away DB), mock provider,
 * no network. Mock rules: `FAIL*` symbols throw, `EMPTY*` return nothing.
 */
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { makeInstrument } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { instrumentFundamentals, instruments, priceHistory, watchFollows } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import { hasFundamentals, type Fundamentals } from '@/domain/fundamentals'
import { getBars, upsertPrice } from '@/server/core/prices'
import { FUNDAMENTALS_MAX_AGE_DAYS, getFundamentals, refreshFundamentals } from '../fundamentals'
import { ensureInstrument, refreshPrices, trackedInstrumentIds } from '../index'
import { mockVolume } from '../providers/mock'
import { REGIME_INDEX_SYMBOLS, getRegimeIndexRows, refreshRegimeIndices } from '../regime'

const t = useTestDb()
const TODAY = todayBkk()
const uniq = (p: string) => `${p}${Math.random().toString(36).slice(2, 7).toUpperCase()}`
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

describe('refreshFundamentals', () => {
  it('IDEA-02: fetches statements for listed stocks only and stores the period they belong to', async () => {
    const stock = await makeInstrument({ symbol: uniq('STK'), market: 'US', currency: 'USD' })
    const etf = await makeInstrument({ symbol: uniq('ETF'), market: 'US', currency: 'USD', assetClass: 'ETF' })
    const fund = await makeInstrument({ symbol: uniq('K-RMF'), market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    const r = await refreshFundamentals({ instrumentIds: [stock.id, etf.id, fund.id] })
    expect(r).toEqual({ updated: 1, failed: [] })
    const stored = await getFundamentals([stock.id, etf.id, fund.id])
    expect([...stored.keys()]).toEqual([stock.id])
    const s = stored.get(stock.id)!
    expect(hasFundamentals(s.data)).toBe(true)
    expect(s).toMatchObject({ source: 'mock', error: null, currency: 'USD', periodEnd: `${Number(TODAY.slice(0, 4)) - 1}-12-31` })
    expect(s.fetchedAt).toBeInstanceOf(Date)
    expect(await getFundamentals([])).toEqual(new Map())
  })

  it('IDEA-02: fresh rows are skipped, week-old rows are refreshed, force refreshes anyway', async () => {
    const stock = await makeInstrument({ symbol: uniq('STK'), market: 'SET' })
    expect((await refreshFundamentals({ instrumentIds: [stock.id] })).updated).toBe(1)
    expect((await refreshFundamentals({ instrumentIds: [stock.id] })).updated).toBe(0)
    expect((await refreshFundamentals({ instrumentIds: [stock.id], force: true })).updated).toBe(1)
    await db
      .update(instrumentFundamentals)
      .set({ checkedAt: daysAgo(FUNDAMENTALS_MAX_AGE_DAYS + 1) })
      .where(eq(instrumentFundamentals.instrumentId, stock.id))
    expect((await refreshFundamentals({ instrumentIds: [stock.id] })).updated).toBe(1)
  })

  it('IDEA-02: a row stored before a series was added is fetched again at once, then left alone', async () => {
    const stock = await makeInstrument({ symbol: uniq('OLD'), market: 'US' })
    await refreshFundamentals({ instrumentIds: [stock.id] })
    const stored = (await getFundamentals([stock.id])).get(stock.id)!.data
    const { totalAssets: _dropped, ...annual } = stored.annual
    await db.update(instrumentFundamentals).set({ data: { ...stored, annual } as Fundamentals }).where(eq(instrumentFundamentals.instrumentId, stock.id))
    expect((await getFundamentals([stock.id])).get(stock.id)!.data.annual.totalAssets).toEqual([])
    expect((await refreshFundamentals({ instrumentIds: [stock.id] })).updated).toBe(1)
    expect((await getFundamentals([stock.id])).get(stock.id)!.data.annual.totalAssets.length).toBeGreaterThan(0)
    expect((await refreshFundamentals({ instrumentIds: [stock.id] })).updated).toBe(0)
  })

  it('MKT-07: a failing source is recorded, keeps the last good statements and is retried a day later', async () => {
    const good = await makeInstrument({ symbol: uniq('STK'), market: 'US', currency: 'USD' })
    await refreshFundamentals({ instrumentIds: [good.id] })
    const before = (await getFundamentals([good.id])).get(good.id)!
    // the source starts failing for this symbol
    await db.update(instruments).set({ symbol: uniq('FAIL') }).where(eq(instruments.id, good.id))
    const r = await refreshFundamentals({ instrumentIds: [good.id], force: true })
    expect(r.updated).toBe(0)
    expect(r.failed).toHaveLength(1)
    const after = (await getFundamentals([good.id])).get(good.id)!
    expect(after.error).toContain('unavailable')
    expect(after.data).toEqual(before.data)
    expect(after.fetchedAt).toEqual(before.fetchedAt)
    // not retried on the very next run …
    expect((await refreshFundamentals({ instrumentIds: [good.id] })).failed).toEqual([])
    // … but a day later it is
    await db.update(instrumentFundamentals).set({ checkedAt: daysAgo(2) }).where(eq(instrumentFundamentals.instrumentId, good.id))
    expect((await refreshFundamentals({ instrumentIds: [good.id] })).failed).toHaveLength(1)

    const never = await makeInstrument({ symbol: uniq('FAIL'), market: 'US', currency: 'USD' })
    await refreshFundamentals({ instrumentIds: [never.id] })
    const row = (await getFundamentals([never.id])).get(never.id)!
    expect(row.fetchedAt).toBeNull()
    expect(hasFundamentals(row.data)).toBe(false)
  })

  it('IDEA-02: without ids it covers tracked instruments, a few per run, never-checked first', async () => {
    const userId = await t.user()
    const a = await makeInstrument({ symbol: uniq('AAA'), market: 'US', currency: 'USD' })
    const b = await makeInstrument({ symbol: uniq('BBB'), market: 'US', currency: 'USD' })
    const untracked = await makeInstrument({ symbol: uniq('ZZZ'), market: 'US', currency: 'USD' })
    await db.insert(watchFollows).values([
      { userId, instrumentId: a.id },
      { userId, instrumentId: b.id },
    ])
    await refreshFundamentals({ instrumentIds: [a.id] })
    await db.update(instrumentFundamentals).set({ checkedAt: daysAgo(30) }).where(eq(instrumentFundamentals.instrumentId, a.id))
    expect((await refreshFundamentals({ maxPerRun: 1 })).updated).toBe(1)
    const stored = await getFundamentals([a.id, b.id, untracked.id])
    expect(stored.has(b.id)).toBe(true) // never checked → first
    expect(stored.has(untracked.id)).toBe(false)
    expect((await refreshFundamentals({ maxPerRun: 5 })).updated).toBe(1) // then the stale one
  })
})

describe('market-regime indices', () => {
  it('IDEA-04: are created and back-filled once, refreshed afterwards, and never tracked as holdings', async () => {
    expect(await getRegimeIndexRows()).toEqual({ US: null, TH: null, VIX: null })
    const first = await refreshRegimeIndices()
    expect(first).toMatchObject({ instruments: REGIME_INDEX_SYMBOLS.length, failed: [] })
    const rows = await getRegimeIndexRows()
    expect(rows.US).toMatchObject({ symbol: '^GSPC', market: 'INDEX', assetClass: 'OTHER', currency: 'USD' })
    // Thailand: the SET50 ETF stands for the market (the source has no history for the index itself)
    expect(rows.TH).toMatchObject({ symbol: 'TDEX', market: 'SET', assetClass: 'ETF', currency: 'THB', providerRef: { yahoo: 'TDEX.BK' } })
    expect(rows.VIX).toMatchObject({ symbol: '^VIX', market: 'INDEX' })
    const bars = await getBars([rows.US!.id, rows.VIX!.id], addDays(TODAY, -400), TODAY)
    expect(bars.get(rows.US!.id)!.length).toBeGreaterThan(250)
    // an index reports no volume; the mock fear gauge stays in a believable band
    expect(bars.get(rows.US!.id)!.every((b) => b.volume === null)).toBe(true)
    expect(bars.get(rows.VIX!.id)!.every((b) => b.close >= 11 && b.close <= 45)).toBe(true)
    expect(await trackedInstrumentIds()).not.toContain(rows.US!.id)
    const again = await refreshRegimeIndices()
    expect(again.instruments).toBe(REGIME_INDEX_SYMBOLS.length)
    expect((await getRegimeIndexRows()).US!.id).toBe(rows.US!.id)
  })
})

describe('volume', () => {
  it('MKT-01: bars are stored with their volume; a later bar without one does not erase it', async () => {
    const row = await ensureInstrument({ symbol: uniq('VOL'), market: 'US', name: 'Vol Co', currency: 'USD', assetClass: 'EQUITY', source: 'mock' })
    const bars = (await getBars([row.id], addDays(TODAY, -30), TODAY)).get(row.id)!
    expect(bars.length).toBeGreaterThan(15)
    const last = bars.at(-1)!
    expect(last.volume).toBe(mockVolume(row.symbol, last.date))
    expect(typeof last.close).toBe('number')
    // a hand-entered close for the same day keeps the volume
    await upsertPrice(row.id, last.date, 123.45, 'manual')
    const [stored] = await db.select().from(priceHistory).where(eq(priceHistory.instrumentId, row.id)).orderBy(priceHistory.date).limit(1)
    expect(stored).toBeDefined()
    expect((await getBars([row.id], last.date, last.date)).get(row.id)![0]).toEqual({ date: last.date, close: 123.45, volume: last.volume })
    // and the next refresh brings the real close back, volume intact
    await refreshPrices({ instrumentIds: [row.id] })
    expect((await getBars([row.id], last.date, last.date)).get(row.id)![0]!.volume).toBe(last.volume)
    expect(await getBars([], TODAY, TODAY)).toEqual(new Map())
  })
})
