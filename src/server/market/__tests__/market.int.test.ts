/**
 * MKT service integration tests — real Postgres (throw-away DB), mock provider, no network.
 * Mock rules used below: `FAIL*` symbols throw, `EMPTY*` return nothing, `DIV*` pay dividends.
 */
import { and, count, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { dividendEvents, fundPeers, fxRates, instruments, portfolios, priceHistory, theses, watchlistItems } from '@/db/schema'
import { addDays, addYears, todayBkk } from '@/domain/dates'
import { getLatestPrices, getUsdThb } from '@/server/core/prices'
import {
  createManualInstrument,
  ensureBenchmarkInstrument,
  ensureInstrument,
  quoteOn,
  refreshDividends,
  refreshFundDetails,
  refreshFx,
  refreshPrices,
  searchInstruments,
  storeDividends,
  storedPriceRange,
  trackedInstrumentIds,
  type InstrumentCandidate,
} from '../index'
import { mockClose } from '../providers/mock'
import { findPeerCandidates, getPerformanceStats } from '../stats'

const t = useTestDb()
const TODAY = todayBkk()

const priceRows = async (instrumentId: string) => {
  const [r] = await db.select({ n: count() }).from(priceHistory).where(eq(priceHistory.instrumentId, instrumentId))
  return r!.n
}
const priceOn = async (instrumentId: string, date: string) => {
  const [r] = await db
    .select()
    .from(priceHistory)
    .where(and(eq(priceHistory.instrumentId, instrumentId), eq(priceHistory.date, date)))
  return r
}
/** last weekday on or before `d` — the mock market is open Monday–Friday */
const lastWeekday = (d: string) => {
  let x = d
  while (mockClose('AAPL', x) === undefined) x = addDays(x, -1)
  return x
}
const candidate = (over: Partial<InstrumentCandidate> = {}): InstrumentCandidate => ({
  symbol: 'ZTEST', market: 'US', name: 'Z Test Corp', currency: 'USD', assetClass: 'EQUITY', source: 'mock', ...over,
})

describe('ensureInstrument', () => {
  it('MKT-01: creates the instrument and back-fills ~5 years of closes and dividends', async () => {
    const row = await ensureInstrument(candidate({ symbol: 'divco', providerRef: { yahoo: 'DIVCO' } }))
    expect(row).toMatchObject({ symbol: 'DIVCO', market: 'US', currency: 'USD', manualPrice: false, providerRef: { yahoo: 'DIVCO' } })
    const range = await storedPriceRange(row.id)
    expect(range!.last).toBe(lastWeekday(TODAY))
    expect(range!.first <= addDays(addYears(TODAY, -5), 4)).toBe(true)
    expect(await priceRows(row.id)).toBeGreaterThan(1250)
    const stored = await priceOn(row.id, range!.last)
    expect(Number(stored!.close)).toBe(mockClose('DIVCO', range!.last))
    expect(stored!.source).toBe('mock')
    const divs = await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, row.id))
    expect(divs.length).toBeGreaterThanOrEqual(19) // quarterly for 5 years
    expect(divs[0]).toMatchObject({ currency: 'USD', source: 'mock' })
  })

  it('is idempotent: the same candidate (any letter case, with or without id) returns the same row and writes nothing', async () => {
    const first = await ensureInstrument(candidate({ symbol: 'IDEM' }))
    const before = await priceRows(first.id)
    const again = await ensureInstrument(candidate({ symbol: 'IDEM', name: 'Another name' }))
    const lower = await ensureInstrument(candidate({ symbol: ' idem ' }))
    const byId = await ensureInstrument({ ...candidate({ symbol: 'WHATEVER' }), id: first.id })
    expect([again.id, lower.id, byId.id]).toEqual([first.id, first.id, first.id])
    expect(again.name).toBe('Z Test Corp')
    expect(await priceRows(first.id)).toBe(before)
    const rows = await db.select().from(instruments).where(eq(instruments.symbol, 'IDEM'))
    expect(rows).toHaveLength(1)
  })

  it('parallel calls for a new symbol create one row', async () => {
    const rows = await Promise.all([1, 2, 3, 4].map(() => ensureInstrument(candidate({ symbol: 'RACE' }))))
    expect(new Set(rows.map((r) => r.id)).size).toBe(1)
    expect(await db.select().from(instruments).where(eq(instruments.symbol, 'RACE'))).toHaveLength(1)
  })

  it('MKT-07: still returns the instrument when the provider is down — just without prices', async () => {
    const row = await ensureInstrument(candidate({ symbol: 'FAILNEW' }))
    expect(row.symbol).toBe('FAILNEW')
    expect(await priceRows(row.id)).toBe(0)
  })

  it('MKT-04: stores fund facts for a Thai fund and keeps the fund code as typed', async () => {
    const [c] = await searchInstruments('K-USXNDQRMF', { market: 'TH_FUND' })
    expect(c).toMatchObject({ symbol: 'K-USXNDQRMF', fundType: 'RMF', taxEligible: true, assetClass: 'FUND_EQUITY', category: 'US Equity' })
    expect(c!.id).toBeUndefined()
    const row = await ensureInstrument(c!)
    expect(row).toMatchObject({
      symbol: 'K-USXNDQRMF', market: 'TH_FUND', currency: 'THB', fundType: 'RMF', taxEligible: true, amc: 'KASSET', category: 'US Equity', riskLevel: 6,
    })
    expect(row.meta).toMatchObject({ feeMgmtPct: 0.8, dividendPolicy: 'ไม่จ่าย', detailFetchedAt: TODAY, detailSource: 'mock' })
    expect(await priceRows(row.id)).toBeGreaterThan(1250)
  })

  it('a CASH instrument is manual and never fetched', async () => {
    const row = await ensureInstrument(candidate({ symbol: 'CASH-THB', market: 'CASH', currency: 'THB', assetClass: 'CASH' }))
    expect(row.manualPrice).toBe(true)
    expect(await priceRows(row.id)).toBe(0)
  })
})

describe('searchInstruments', () => {
  it('puts stored instruments first with their id and de-duplicates provider hits', async () => {
    const stored = await ensureInstrument(candidate({ symbol: 'PTT', market: 'SET', currency: 'THB', name: 'บริษัท ปตท. จำกัด (มหาชน)' }))
    const res = await searchInstruments('ptt')
    expect(res.filter((c) => c.symbol === 'PTT')).toHaveLength(1)
    expect(res[0]).toMatchObject({ id: stored.id, symbol: 'PTT', source: 'local', name: 'บริษัท ปตท. จำกัด (มหาชน)' })
  })

  it('finds a stored instrument by its Thai name, and attaches the id to a provider hit it did not match by name', async () => {
    const kbank = await ensureInstrument(candidate({ symbol: 'KBANK', market: 'SET', currency: 'THB', name: 'ธนาคารกสิกรไทย' }))
    expect((await searchInstruments('กสิกร')).map((c) => c.id)).toEqual([kbank.id])
    // the mock catalogue knows it as "Kasikornbank …" — our row has a Thai name only
    const viaProvider = await searchInstruments('kasikornbank')
    expect(viaProvider).toHaveLength(1)
    expect(viaProvider[0]).toMatchObject({ id: kbank.id, source: 'local' })
  })

  it('returns provider-only results without id, filtered by market, ranked by match', async () => {
    const res = await searchInstruments('k-us', { market: 'TH_FUND' })
    expect(res.every((c) => c.market === 'TH_FUND')).toBe(true)
    expect(res.map((c) => c.symbol)).toContain('K-USARMF')
    expect(res.find((c) => c.symbol === 'K-USARMF')!.id).toBeUndefined()
    expect(res[0]!.symbol).toBe('K-USXNDQRMF') // stored by the test above → local first
    expect(await searchInstruments('   ')).toEqual([])
    expect(await searchInstruments('100%_nope')).toEqual([])
    expect((await searchInstruments('a', { limit: 3 })).length).toBeLessThanOrEqual(3)
  })
})

describe('createManualInstrument', () => {
  it('creates a manual instrument with an optional first price and refuses duplicates', async () => {
    const row = await createManualInstrument({
      symbol: 'KKP-FIXED-12M', name: 'เงินฝากประจำ 12 เดือน', market: 'CASH', currency: 'THB', assetClass: 'DEPOSIT', initialPrice: 1,
    })
    expect(row).toMatchObject({ manualPrice: true, assetClass: 'DEPOSIT', symbol: 'KKP-FIXED-12M' })
    expect(await priceOn(row.id, TODAY)).toMatchObject({ close: '1.000000', source: 'manual' })
    await expect(
      createManualInstrument({ symbol: 'kkp-fixed-12m', name: 'x', market: 'CASH', currency: 'THB', assetClass: 'DEPOSIT' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(
      createManualInstrument({ symbol: 'NEG', name: 'x', market: 'CASH', currency: 'THB', assetClass: 'DEPOSIT', initialPrice: 0 }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(
      createManualInstrument({ symbol: '  ', name: 'x', market: 'CASH', currency: 'THB', assetClass: 'DEPOSIT' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })
  })
})

describe('refreshPrices', () => {
  it('MKT-06: writes daily history for everything tracked — transactions, watchlist, theses, fund peers, benchmarks', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { benchmarkSymbol: '^GSPC' })
    const held = await makeInstrument({ symbol: 'HELD1', market: 'US', currency: 'USD' })
    const watched = await makeInstrument({ symbol: 'WATCH1' })
    const thesis = await makeInstrument({ symbol: 'THESIS1' })
    const fund = await makeInstrument({ symbol: 'FUNDA', market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    const peer = await makeInstrument({ symbol: 'FUNDB', market: 'TH_FUND', assetClass: 'FUND_EQUITY' })
    const untracked = await makeInstrument({ symbol: 'NOBODY' })
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: held.id, quantity: 1, price: 10 })
    await db.insert(watchlistItems).values({ userId, instrumentId: watched.id })
    await db.insert(theses).values({ userId, instrumentId: thesis.id })
    await db.insert(fundPeers).values({ userId, instrumentId: fund.id, peerInstrumentId: peer.id })

    const tracked = await trackedInstrumentIds()
    for (const i of [held, watched, thesis, fund, peer]) expect(tracked).toContain(i.id)
    expect(tracked).not.toContain(untracked.id)

    const stats = await refreshPrices()
    expect(stats.failed).toEqual([])
    const last = lastWeekday(TODAY)
    for (const i of [held, watched, thesis, fund, peer]) {
      const range = await storedPriceRange(i.id)
      expect(range, i.symbol).not.toBeNull()
      expect(range!.last).toBe(last)
      // no history yet → the first refresh is a full back-fill
      expect(range!.first <= addDays(addYears(TODAY, -5), 4)).toBe(true)
      expect(Number((await priceOn(i.id, last))!.close)).toBe(mockClose(i.symbol, last))
    }
    expect(await priceRows(untracked.id)).toBe(0)

    // the benchmark symbol became an instrument with history
    const [bench] = await db.select().from(instruments).where(eq(instruments.symbol, '^GSPC'))
    expect(bench).toMatchObject({ market: 'INDEX', currency: 'USD', providerRef: { yahoo: '^GSPC' } })
    expect(await priceRows(bench!.id)).toBeGreaterThan(1250)
    expect(stats.instruments).toBeGreaterThanOrEqual(6)
    // five full back-fills; the benchmark was back-filled when it was created, so only its last days count here
    expect(stats.pricesWritten).toBeGreaterThan(5 * 1250)
    expect(stats.pricesWritten).toBeLessThan(5 * 1320 + 10)

    // running it again is cheap (last 10 days only) and changes nothing
    const before = await priceRows(held.id)
    const again = await refreshPrices({ instrumentIds: [held.id] })
    expect(again).toMatchObject({ instruments: 1, failed: [] })
    expect(again.pricesWritten).toBeLessThanOrEqual(9)
    expect(await priceRows(held.id)).toBe(before)
  })

  it('MKT-07: one failing instrument is reported, the others are written, and the old price stays in use', async () => {
    const good = await makeInstrument({ symbol: 'GOODCO' })
    const bad = await makeInstrument({ symbol: 'FAILCO' })
    const empty = await makeInstrument({ symbol: 'EMPTYCO' })
    const oldDate = addDays(TODAY, -40)
    await setPrice(bad.id, oldDate, 12.34)
    await setPrice(empty.id, oldDate, 56.78)

    const stats = await refreshPrices({ instrumentIds: [good.id, bad.id, empty.id] })

    expect(stats.instruments).toBe(3)
    expect(stats.failed.map((f) => f.symbol).sort()).toEqual(['EMPTYCO', 'FAILCO'])
    expect(stats.failed.find((f) => f.symbol === 'FAILCO')).toMatchObject({ instrumentId: bad.id })
    expect(stats.failed.find((f) => f.symbol === 'FAILCO')!.error).toMatch(/unavailable/)
    expect(stats.failed.find((f) => f.symbol === 'EMPTYCO')!.error).toMatch(/no prices/)
    expect(await priceRows(good.id)).toBeGreaterThan(1250)
    expect(stats.pricesWritten).toBe(await priceRows(good.id))

    // the last known price is untouched and still what the app reads — with its date (MKT-07)
    const latest = await getLatestPrices([bad.id, empty.id])
    expect(latest.get(bad.id)).toMatchObject({ date: oldDate })
    expect(latest.get(bad.id)!.close.toNumber()).toBe(12.34)
    expect(latest.get(empty.id)!.close.toNumber()).toBe(56.78)
  })

  it('never throws when every instrument fails, and does nothing for an empty list', async () => {
    const a = await makeInstrument({ symbol: 'FAILA' })
    const b = await makeInstrument({ symbol: 'FAILB' })
    await expect(refreshPrices({ instrumentIds: [a.id, b.id] })).resolves.toMatchObject({ instruments: 2, pricesWritten: 0 })
    expect(await refreshPrices({ instrumentIds: [] })).toEqual({ instruments: 0, pricesWritten: 0, failed: [] })
  })

  it('never fetches manual instruments, cash or deposits', async () => {
    const manual = await makeInstrument({ symbol: 'MANUALFUND', market: 'TH_FUND', assetClass: 'FUND_EQUITY', manualPrice: true })
    const cash = await makeInstrument({ symbol: 'CASH-USD', market: 'CASH', currency: 'USD', assetClass: 'CASH' })
    const deposit = await makeInstrument({ symbol: 'FIXED6M', market: 'TH_FUND', assetClass: 'DEPOSIT' })
    await setPrice(manual.id, addDays(TODAY, -3), 10.5)
    const stats = await refreshPrices({ instrumentIds: [manual.id, cash.id, deposit.id] })
    expect(stats).toEqual({ instruments: 0, pricesWritten: 0, failed: [] })
    expect(await priceRows(manual.id)).toBe(1)
    expect(await priceRows(cash.id)).toBe(0)
    expect(await priceRows(deposit.id)).toBe(0)
  })

  it('refreshes from 10 days before the last stored close by default; `backfillDays` overrides', async () => {
    const inst = await makeInstrument({ symbol: 'WINDOW' })
    const lastStored = addDays(TODAY, -30)
    await setPrice(inst.id, lastStored, 1)
    await refreshPrices({ instrumentIds: [inst.id] })
    let range = await storedPriceRange(inst.id)
    // the gap since the last stored close is healed, starting 10 days before it
    expect(range!.first >= addDays(lastStored, -10)).toBe(true)
    expect(range!.first <= addDays(lastStored, -7)).toBe(true)
    expect(range!.last).toBe(lastWeekday(TODAY))
    // a wrong stored value inside the window is corrected by the provider (it only was a fallback)
    const corrected = await priceOn(inst.id, lastWeekday(lastStored))
    expect(Number(corrected!.close)).toBe(mockClose('WINDOW', lastWeekday(lastStored)))

    await refreshPrices({ instrumentIds: [inst.id], backfillDays: 200 })
    range = await storedPriceRange(inst.id)
    expect(range!.first <= addDays(TODAY, -197)).toBe(true)
    expect(range!.first >= addDays(TODAY, -200)).toBe(true)
  })

  it('mock mode keeps a seeded (synthetic) demo series and continues it without a price jump', async () => {
    const inst = await makeInstrument({ symbol: 'SEEDED' })
    const seededLast = lastWeekday(addDays(TODAY, -6))
    const rows = [addDays(seededLast, -3), addDays(seededLast, -2), addDays(seededLast, -1), seededLast]
      .filter((d) => mockClose('SEEDED', d) !== undefined)
      .map((date, i) => ({ instrumentId: inst.id, date, close: String(1000 + i), source: 'synthetic' }))
    await db.insert(priceHistory).values(rows)
    const seededClose = Number(rows.at(-1)!.close)

    const stats = await refreshPrices({ instrumentIds: [inst.id] })
    expect(stats.failed).toEqual([])
    // seeded rows are untouched…
    expect(await priceOn(inst.id, seededLast)).toMatchObject({ close: `${seededClose}.000000`, source: 'synthetic' })
    // …and the appended days continue from the seeded level (the raw mock walk is far away from 1000)
    const latest = (await getLatestPrices([inst.id])).get(inst.id)!
    expect(latest.date).toBe(lastWeekday(TODAY))
    expect(latest.date > seededLast).toBe(true)
    expect(Math.abs(latest.close.toNumber() / seededClose - 1)).toBeLessThan(0.15)
    expect(Math.abs(mockClose('SEEDED', latest.date)! / seededClose - 1)).toBeGreaterThan(0.15)
  })
})

describe('refreshFx', () => {
  it('MKT-02: stores daily USD/THB and keeps running after the first back-fill', async () => {
    const first = await refreshFx()
    expect(first.error).toBeUndefined()
    expect(first.written).toBeGreaterThan(1250)
    const fx = await getUsdThb()
    expect(fx.date).toBe(lastWeekday(TODAY))
    expect(fx.rate.toNumber()).toBe(mockClose('USDTHB', fx.date!))
    const [row] = await db.select().from(fxRates).where(and(eq(fxRates.pair, 'USDTHB'), eq(fxRates.date, fx.date!)))
    expect(row!.source).toBe('mock')

    const second = await refreshFx()
    expect(second.written).toBeLessThanOrEqual(9)
    expect((await refreshFx({ backfillDays: 30 })).written).toBeGreaterThanOrEqual(20)
  })
})

describe('refreshDividends', () => {
  it('MKT-03: stores XD date, pay date and amount per unit, idempotently', async () => {
    const payer = await makeInstrument({ symbol: 'DIVPAY', market: 'US', currency: 'USD' })
    const nonPayer = await makeInstrument({ symbol: 'NOPAY' })
    const broken = await makeInstrument({ symbol: 'FAILDIV' })
    const index = await makeInstrument({ symbol: '^DIVIDX', market: 'INDEX' })
    const r1 = await refreshDividends({ instrumentIds: [payer.id, nonPayer.id, broken.id, index.id] })
    expect(r1.written).toBeGreaterThanOrEqual(19)
    expect(r1.failed).toEqual([expect.objectContaining({ symbol: 'FAILDIV' })])
    const rows = await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, payer.id))
    expect(rows).toHaveLength(r1.written)
    const sample = rows.sort((a, b) => (a.xdDate < b.xdDate ? 1 : -1))[0]!
    expect(sample).toMatchObject({ currency: 'USD', source: 'mock', payDate: addDays(sample.xdDate, 14) })
    expect(Number(sample.amountPerUnit)).toBeGreaterThan(0)
    expect(await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, index.id))).toHaveLength(0)

    // a second run only re-reads the last ~13 months and creates no duplicates
    const r2 = await refreshDividends({ instrumentIds: [payer.id] })
    expect(r2.written).toBeLessThanOrEqual(5)
    expect(r2.failed).toBeUndefined()
    expect(await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, payer.id))).toHaveLength(rows.length)
  })

  it('does not erase a known pay date when the source has none (Yahoo), but updates the amount', async () => {
    const inst = await makeInstrument({ symbol: 'PAYDATE', market: 'US', currency: 'USD' })
    await storeDividends(inst, [{ xdDate: '2026-03-16', payDate: '2026-04-01', amount: 9 }], 'manual')
    // the same event arrives from a source that only knows the XD date and the amount
    const written = await storeDividends(
      inst,
      [
        { xdDate: '2026-03-16', payDate: null, amount: 0.53 },
        { xdDate: '2026-06-15', payDate: null, amount: 0.53 },
      ],
      'yahoo',
    )
    expect(written).toBe(2)
    const rows = (await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, inst.id))).sort((a, b) =>
      a.xdDate < b.xdDate ? -1 : 1,
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ xdDate: '2026-03-16', payDate: '2026-04-01', amountPerUnit: '0.530000', source: 'yahoo', currency: 'USD' })
    expect(rows[1]).toMatchObject({ xdDate: '2026-06-15', payDate: null, amountPerUnit: '0.530000' })
    // a later source that does know the pay date fills it in
    await storeDividends(inst, [{ xdDate: '2026-06-15', payDate: '2026-07-01', amount: 0.53 }], 'manual')
    const [filled] = await db
      .select()
      .from(dividendEvents)
      .where(and(eq(dividendEvents.instrumentId, inst.id), eq(dividendEvents.xdDate, '2026-06-15')))
    expect(filled!.payDate).toBe('2026-07-01')
    expect(await storeDividends(inst, [], 'yahoo')).toBe(0)
  })

  it('MKT-03: hand-entered or seeded events do not count as back-filled; `backfill` re-reads the whole window', async () => {
    const inst = await makeInstrument({ symbol: 'DIVSEED', market: 'US', currency: 'USD' })
    await storeDividends(inst, [{ xdDate: addDays(TODAY, 6), payDate: addDays(TODAY, 12), amount: 0.5 }], 'demo')
    // only a seeded upcoming event is stored → the first provider run still fetches ~5 years
    const first = await refreshDividends({ instrumentIds: [inst.id] })
    expect(first.written).toBeGreaterThanOrEqual(19)
    const all = await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, inst.id))
    // drop the old events: a normal run reads ~13 months, `backfill: true` restores everything
    const cutoff = addDays(TODAY, -400)
    for (const e of all.filter((e) => e.xdDate < cutoff)) await db.delete(dividendEvents).where(eq(dividendEvents.id, e.id))
    await refreshDividends({ instrumentIds: [inst.id] })
    const short = await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, inst.id))
    expect(short.every((e) => e.xdDate >= cutoff)).toBe(true)
    await refreshDividends({ instrumentIds: [inst.id], backfill: true })
    expect(await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, inst.id))).toHaveLength(all.length)
  })

  it('refreshes tracked instruments when no ids are given', async () => {
    const userId = await t.user()
    const inst = await makeInstrument({ symbol: 'DIVTRACK' })
    await db.insert(watchlistItems).values({ userId, instrumentId: inst.id })
    await refreshDividends()
    expect((await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, inst.id))).length).toBeGreaterThan(10)
  })
})

describe('quoteOn', () => {
  it('returns the close on or before a date from the provider', async () => {
    const inst = await makeInstrument({ symbol: 'QUOTE1' })
    expect(await quoteOn(inst.id, '2026-06-10')).toEqual({ close: mockClose('QUOTE1', '2026-06-10'), date: '2026-06-10' })
    // a Sunday → Friday's close
    expect(await quoteOn(inst.id, '2026-06-07')).toEqual({ close: mockClose('QUOTE1', '2026-06-05'), date: '2026-06-05' })
  })

  it('MKT-07: falls back to the stored price for manual instruments and during an outage', async () => {
    const manual = await makeInstrument({ symbol: 'MANUALQ', manualPrice: true })
    const down = await makeInstrument({ symbol: 'FAILQ' })
    await setPrice(manual.id, '2026-05-29', 10.25)
    await setPrice(down.id, '2026-06-01', 77)
    expect(await quoteOn(manual.id, '2026-06-10')).toEqual({ close: 10.25, date: '2026-05-29' })
    expect(await quoteOn(down.id, '2026-06-10')).toEqual({ close: 77, date: '2026-06-01' })
    expect(await quoteOn(down.id, '2026-05-01')).toBeNull()
    expect(await quoteOn('00000000-0000-0000-0000-000000000000', '2026-06-10')).toBeNull()
  })
})

describe('ensureBenchmarkInstrument', () => {
  it('maps benchmark symbols to instruments and reuses stored ones', async () => {
    const set = await ensureBenchmarkInstrument('^set.bk')
    expect(set).toMatchObject({ symbol: '^SET.BK', market: 'INDEX', currency: 'THB', assetClass: 'OTHER' })
    const thai = await ensureBenchmarkInstrument('ADVANC.BK')
    expect(thai).toMatchObject({ symbol: 'ADVANC', market: 'SET', currency: 'THB', providerRef: { yahoo: 'ADVANC.BK' } })
    const etf = await ensureBenchmarkInstrument('qqq')
    expect(etf).toMatchObject({ symbol: 'QQQ', market: 'US', currency: 'USD' })
    expect((await ensureBenchmarkInstrument('QQQ')).id).toBe(etf.id)
    expect((await ensureBenchmarkInstrument('advanc.bk')).id).toBe(thai.id) // found through providerRef.yahoo
    await expect(ensureBenchmarkInstrument('  ')).rejects.toMatchObject({ code: 'VALIDATION' })
  })

  it('a benchmark that cannot be created is reported by refreshPrices, not thrown', async () => {
    const userId = await t.user()
    await makePortfolio(userId, { benchmarkSymbol: 'FAILBENCH' })
    const stats = await refreshPrices()
    // the instrument is created; its price fetch fails and is reported under its id
    const [row] = await db.select().from(instruments).where(eq(instruments.symbol, 'FAILBENCH'))
    expect(row).toBeDefined()
    expect(stats.failed.some((f) => f.symbol === 'FAILBENCH')).toBe(true)
    await db.update(portfolios).set({ benchmarkSymbol: null }).where(eq(portfolios.userId, userId))
  })
})

describe('MKT-04: performance stats and peers', () => {
  it('computes statistics from stored history and returns an entry for every id', async () => {
    const inst = await makeInstrument({ symbol: 'PERF1' })
    const none = await makeInstrument({ symbol: 'PERFNONE', manualPrice: true })
    await setPrice(inst.id, '2025-06-10', 80)
    await setPrice(inst.id, '2025-12-31', 96)
    await setPrice(inst.id, '2026-03-10', 100)
    await setPrice(inst.id, '2026-05-08', 110)
    await setPrice(inst.id, '2026-06-10', 121)
    await setPrice(inst.id, '2026-06-20', 500) // after asOf — ignored
    const stats = await getPerformanceStats([inst.id, none.id, inst.id], '2026-06-10')
    expect(stats.size).toBe(2)
    expect(stats.get(inst.id)).toMatchObject({
      instrumentId: inst.id, asOf: '2026-06-10', last: 121, ret1m: 10, ret3m: 21, ret1y: 51.25, retYtd: 26.04, ret3y: null,
    })
    expect(stats.get(none.id)).toMatchObject({ instrumentId: none.id, asOf: null, last: null, ret1y: null, monthly: [] })
    expect((await getPerformanceStats([])).size).toBe(0)
  })

  it('gives real-looking numbers on a back-filled instrument', async () => {
    const inst = await ensureInstrument(candidate({ symbol: 'PERFLONG' }))
    const s = (await getPerformanceStats([inst.id])).get(inst.id)!
    expect(s.asOf).toBe(lastWeekday(TODAY))
    for (const k of ['ret1m', 'ret3m', 'ret6m', 'ret1y', 'ret3y', 'retYtd', 'vol1y'] as const) expect(s[k], k).not.toBeNull()
    expect(s.maxDrawdown1y!).toBeLessThanOrEqual(0)
    expect(s.drawdownFromPeak1y!).toBeGreaterThanOrEqual(s.maxDrawdown1y!)
    expect(s.monthly).toHaveLength(12)
  })

  it('TAX-05: peers are funds of the same tax type and AIMC category; stored ones carry their id', async () => {
    const [selfC] = await searchInstruments('K-USXNDQRMF', { market: 'TH_FUND' })
    const self = await ensureInstrument(selfC!)
    const storedPeer = await ensureInstrument((await searchInstruments('SCBRMS&P500', { market: 'TH_FUND' }))[0]!)
    const otherType = await ensureInstrument((await searchInstruments('K-USA-A(A)', { market: 'TH_FUND' }))[0]!)

    const peers = await findPeerCandidates(self.id)
    expect(peers.map((p) => p.symbol).sort()).toEqual(['K-USARMF', 'KFUSRMF', 'SCBRMS&P500'])
    expect(peers[0]).toMatchObject({ symbol: 'SCBRMS&P500', id: storedPeer.id, source: 'local' }) // stored first
    expect(peers.find((p) => p.symbol === 'K-USARMF')!.id).toBeUndefined()
    expect(peers.some((p) => p.id === otherType.id)).toBe(false) // same category but not an RMF
    expect(peers.every((p) => p.fundType === 'RMF' && p.category === 'US Equity')).toBe(true)

    const sameAmc = await findPeerCandidates(self.id, { sameAmcOnly: true })
    expect(sameAmc.map((p) => p.symbol)).toEqual(['K-USARMF'])
    expect(sameAmc[0]!.amc).toBe('KASSET')
    expect(await findPeerCandidates(self.id, { limit: 1 })).toHaveLength(1)
  })

  it('has no peers for a stock or an unknown id', async () => {
    const stock = await makeInstrument({ symbol: 'NOPEER', market: 'US', currency: 'USD' })
    expect(await findPeerCandidates(stock.id)).toEqual([])
    expect(await findPeerCandidates('00000000-0000-0000-0000-000000000000')).toEqual([])
  })

  it('refreshFundDetails fills facts for funds that have none and skips fresh ones', async () => {
    const fund = await makeInstrument({ symbol: 'KFCASH-A', market: 'TH_FUND', assetClass: 'MONEY_MARKET' })
    const r1 = await refreshFundDetails({ instrumentIds: [fund.id] })
    expect(r1).toEqual({ updated: 1, failed: [] })
    const [row] = await db.select().from(instruments).where(eq(instruments.id, fund.id))
    expect(row).toMatchObject({ amc: 'KSAM', category: 'Money Market Government', riskLevel: 1, assetClass: 'MONEY_MARKET' })
    expect(row!.meta.detailFetchedAt).toBe(TODAY)
    expect(await refreshFundDetails({ instrumentIds: [fund.id] })).toEqual({ updated: 0, failed: [] })
    expect(await refreshFundDetails({ instrumentIds: [fund.id], force: true })).toEqual({ updated: 1, failed: [] })
  })
})

describe('BR-01: same-day FX is available for US closes', () => {
  it('after a refresh every stored US close has a USD/THB rate dated the same day', async () => {
    await setFx('2019-01-01', 32) // make sure the table is not empty before the refresh
    const us = await ensureInstrument(candidate({ symbol: 'BRONE' }))
    await refreshFx({ backfillDays: 400 })
    const closes = await db.select({ date: priceHistory.date }).from(priceHistory).where(eq(priceHistory.instrumentId, us.id))
    const recent = closes.filter((c) => c.date >= addDays(TODAY, -390))
    const fx = new Set((await db.select({ date: fxRates.date }).from(fxRates).where(eq(fxRates.pair, 'USDTHB'))).map((r) => r.date))
    expect(recent.length).toBeGreaterThan(250)
    expect(recent.every((c) => fx.has(c.date))).toBe(true)
  })
})
