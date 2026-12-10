/**
 * FMP company events (MKT-03 pay dates, MKT-05 earnings dates) and FRED series (MKT-08 proposed)
 * against a real throw-away Postgres. The two sources are mocked — no network.
 */
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { makeInstrument } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import { dividendEvents, instruments, macroObservations } from '@/db/schema'
import { addDays, addMonths, todayBkk } from '@/domain/dates'
import type { DividendDate, EarningsRelease } from '@/domain/company-events'
import { ProviderError } from '../providers/types'

const fmp = vi.hoisted(() => ({
  earnings: new Map<string, EarningsRelease[] | 'PLAN'>(),
  dividends: new Map<string, DividendDate[] | 'PLAN'>(),
  calls: [] as string[],
}))
vi.mock('../providers/fmp', async (importOriginal) => {
  const real = await importOriginal<typeof import('../providers/fmp')>()
  const answer = <T,>(m: Map<string, T[] | 'PLAN'>, symbol: string): T[] => {
    const v = m.get(symbol)
    if (v === 'PLAN') throw new ProviderError('fmp earnings: HTTP 402', { status: 402, provider: 'fmp' })
    return v ?? []
  }
  return {
    ...real,
    fmpEarnings: vi.fn(async (symbol: string) => {
      fmp.calls.push(`earnings:${symbol}`)
      return answer(fmp.earnings, symbol)
    }),
    fmpDividends: vi.fn(async (symbol: string) => {
      fmp.calls.push(`dividends:${symbol}`)
      return answer(fmp.dividends, symbol)
    }),
  }
})

const fred = vi.hoisted(() => ({ series: new Map<string, { date: string; value: number }[] | Error>(), from: [] as string[] }))
vi.mock('../providers/fred', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../providers/fred')>()),
  fredObservations: vi.fn(async (seriesId: string, from: string) => {
    fred.from.push(`${seriesId}:${from}`)
    const v = fred.series.get(seriesId)
    if (v instanceof Error) throw v
    return (v ?? []).filter((p) => p.date >= from)
  }),
}))

const { getCompanyCalendar, refreshCompanyEvents, FMP_UNSUPPORTED_RETRY_DAYS } = await import('../company-events')
const { getMacroIndicators, macroForAi, refreshMacro } = await import('../macro')
const { refreshDividends } = await import('../index')
const { mockProvider } = await import('../providers/mock')

useTestDb()
const TODAY = todayBkk()
const uniq = (p: string) => `${p}${Math.random().toString(36).slice(2, 7).toUpperCase()}`
const metaOf = async (id: string) => (await db.select({ meta: instruments.meta }).from(instruments).where(eq(instruments.id, id)))[0]!.meta
const rel = (date: string, epsActual: number | null, epsEstimated = 1): EarningsRelease => ({ date, epsActual, epsEstimated, revenueActual: null, revenueEstimated: null })

const env = { ...process.env }
beforeAll(() => {
  process.env.MARKET_DATA_MODE = 'live'
  process.env.FMP_API_KEY = 'test-key'
})
afterAll(() => {
  process.env = env
})
beforeEach(() => {
  fmp.earnings.clear()
  fmp.dividends.clear()
  fmp.calls.length = 0
  fred.series.clear()
  fred.from.length = 0
})

describe('refreshCompanyEvents (FMP)', () => {
  it('MKT-05: stores the next and latest earnings release of a US stock; ETFs get dividends only', async () => {
    const stock = await makeInstrument({ symbol: uniq('STK'), market: 'US', currency: 'USD' })
    const etf = await makeInstrument({ symbol: uniq('ETF'), market: 'US', currency: 'USD', assetClass: 'ETF' })
    const thai = await makeInstrument({ symbol: uniq('PTT'), market: 'SET' })
    fmp.earnings.set(stock.symbol, [rel(addDays(TODAY, 40), null, 2.9), rel(addDays(TODAY, -50), 2.5, 2.3)])

    const r = await refreshCompanyEvents({ instrumentIds: [stock.id, etf.id, thai.id] })
    expect(r).toMatchObject({ checked: 2, earnings: 1, unsupported: [], failed: [] })
    expect(fmp.calls.sort()).toEqual([`dividends:${etf.symbol}`, `dividends:${stock.symbol}`, `earnings:${stock.symbol}`].sort())
    const meta = await metaOf(stock.id)
    expect(meta.earnings).toMatchObject({ next: { date: addDays(TODAY, 40), epsEstimated: 2.9 }, last: { epsActual: 2.5 }, source: 'fmp', fetchedAt: TODAY })
    expect(meta.fmp).toEqual({ checkedAt: TODAY })
    expect((await metaOf(etf.id)).earnings).toBeUndefined()

    // asked once a day
    fmp.calls.length = 0
    expect((await refreshCompanyEvents({ instrumentIds: [stock.id] })).checked).toBe(0)
    expect(fmp.calls).toEqual([])

    const cal = await getCompanyCalendar({ id: stock.id, meta })
    expect(cal.earnings.next?.date).toBe(addDays(TODAY, 40))
  })

  it('MKT-05: a symbol outside the key’s plan is marked and left alone for a month (force asks again)', async () => {
    const stock = await makeInstrument({ symbol: uniq('LLY'), market: 'US', currency: 'USD' })
    fmp.earnings.set(stock.symbol, 'PLAN')
    const r = await refreshCompanyEvents({ instrumentIds: [stock.id] })
    expect(r).toMatchObject({ checked: 1, unsupported: [stock.symbol], failed: [] })
    expect((await metaOf(stock.id)).fmp).toEqual({ checkedAt: TODAY, unsupported: true })

    // still unsupported a few days later → skipped; after the retry window → asked again
    await db.update(instruments).set({ meta: { fmp: { checkedAt: addDays(TODAY, -5), unsupported: true } } }).where(eq(instruments.id, stock.id))
    expect((await refreshCompanyEvents({ instrumentIds: [stock.id] })).checked).toBe(0)
    await db.update(instruments).set({ meta: { fmp: { checkedAt: addDays(TODAY, -FMP_UNSUPPORTED_RETRY_DAYS), unsupported: true } } }).where(eq(instruments.id, stock.id))
    fmp.earnings.set(stock.symbol, [rel(addDays(TODAY, 10), null)])
    expect((await refreshCompanyEvents({ instrumentIds: [stock.id] })).earnings).toBe(1)
    expect((await metaOf(stock.id)).fmp).toEqual({ checkedAt: TODAY })
    expect((await refreshCompanyEvents({ instrumentIds: [stock.id], force: true })).checked).toBe(1)
  })

  it('MKT-03: fills the missing pay date of a stored dividend and adds a declared one; keeps a pay date already known', async () => {
    const stock = await makeInstrument({ symbol: uniq('MSFT'), market: 'US', currency: 'USD' })
    const xd = addDays(TODAY, -20)
    const old = addDays(TODAY, -110)
    await db.insert(dividendEvents).values([
      { instrumentId: stock.id, xdDate: xd, payDate: null, amountPerUnit: '0.98', currency: 'USD', source: 'yahoo' },
      { instrumentId: stock.id, xdDate: old, payDate: addDays(old, 20), amountPerUnit: '0.91', currency: 'USD', source: 'manual' },
    ])
    fmp.dividends.set(stock.symbol, [
      { xdDate: addDays(TODAY, 70), payDate: addDays(TODAY, 91), amount: 0.98 },
      { xdDate: addDays(xd, 1), payDate: addDays(TODAY, 1), amount: 0.98 },
      { xdDate: old, payDate: addDays(old, 21), amount: 0.91 },
    ])
    const r = await refreshCompanyEvents({ instrumentIds: [stock.id] })
    expect(r).toMatchObject({ payDates: 1, announced: 1 })
    const rows = await db.select().from(dividendEvents).where(eq(dividendEvents.instrumentId, stock.id)).orderBy(dividendEvents.xdDate)
    expect(rows.map((d) => [d.xdDate, d.payDate, d.source])).toEqual([
      [old, addDays(old, 20), 'manual'],
      [xd, addDays(TODAY, 1), 'yahoo'],
      [addDays(TODAY, 70), addDays(TODAY, 91), 'fmp'],
    ])
    const cal = await getCompanyCalendar({ id: stock.id, meta: {} })
    expect(cal.nextDividend).toMatchObject({ xdDate: xd, payDate: addDays(TODAY, 1), amount: 0.98, currency: 'USD' })
  })

  it('MKT-03: once the price source lists an announced dividend a day apart, its row replaces the announced one', async () => {
    // the mock pays quarterly dividends for `DIV*` symbols
    const symbol = uniq('DIV')
    const events = await mockProvider.dividends({ symbol, market: 'US', currency: 'USD', providerRef: {} }, addMonths(TODAY, -13), TODAY)
    const ev = events[events.length - 1]
    expect(ev).toBeDefined()
    const stock = await makeInstrument({ symbol, market: 'US', currency: 'USD' })
    await db
      .insert(dividendEvents)
      .values({ instrumentId: stock.id, xdDate: addDays(ev!.xdDate, 1), payDate: addDays(ev!.xdDate, 15), amountPerUnit: '1', currency: 'USD', source: 'fmp' })
    process.env.MARKET_DATA_MODE = 'mock'
    try {
      await refreshDividends({ instrumentIds: [stock.id] })
    } finally {
      process.env.MARKET_DATA_MODE = 'live'
    }
    const rows = await db.select().from(dividendEvents).where(and(eq(dividendEvents.instrumentId, stock.id), eq(dividendEvents.xdDate, ev!.xdDate)))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ payDate: ev!.payDate, source: 'mock' })
    expect(await db.select().from(dividendEvents).where(and(eq(dividendEvents.instrumentId, stock.id), eq(dividendEvents.source, 'fmp')))).toEqual([])
  })

  it('MKT-05: without a key nothing is asked', async () => {
    delete process.env.FMP_API_KEY
    try {
      const stock = await makeInstrument({ symbol: uniq('NOKEY'), market: 'US', currency: 'USD' })
      expect((await refreshCompanyEvents({ instrumentIds: [stock.id] })).skipped).toBeTruthy()
      expect(fmp.calls).toEqual([])
    } finally {
      process.env.FMP_API_KEY = 'test-key'
    }
  })
})

describe('refreshMacro (FRED)', () => {
  it('MKT-08: back-fills every series, then re-reads only the recent window; a failing series is reported', async () => {
    const months = Array.from({ length: 30 }, (_, i) => addMonths(addMonths(TODAY.slice(0, 8) + '01', -29), i))
    fred.series.set('DGS10', [
      { date: addDays(TODAY, -400), value: 4.2 },
      { date: addDays(TODAY, -2), value: 5.01 },
    ])
    fred.series.set('T10Y2Y', [{ date: addDays(TODAY, -2), value: -0.1 }])
    fred.series.set('CPIAUCSL', months.map((date, i) => ({ date, value: 100 + i })))
    fred.series.set('UNRATE', months.map((date) => ({ date, value: 4 })))
    fred.series.set('DFF', new ProviderError('HTTP 503', { status: 503 }))

    const first = await refreshMacro()
    expect(first.failed).toEqual([{ seriesId: 'DFF', error: 'HTTP 503' }])
    expect(first.written).toBe(2 + 1 + 30 + 30)
    expect(fred.from.every((f) => f.endsWith(`:${addMonths(TODAY, -72)}`))).toBe(true)

    fred.from.length = 0
    await refreshMacro()
    expect(fred.from).toContain(`DGS10:${addDays(addDays(TODAY, -2), -120)}`)
    expect(await db.select().from(macroObservations).where(eq(macroObservations.seriesId, 'DGS10'))).toHaveLength(2)

    const { indicators, asOf } = await getMacroIndicators(TODAY)
    expect(asOf).toBe(addDays(TODAY, -2))
    expect(indicators.find((i) => i.key === 'YIELD_10Y')).toMatchObject({ value: 5.01, change1y: 0.81 })
    expect(indicators.find((i) => i.key === 'CURVE_10Y2Y')?.inverted).toBe(true)
    expect(indicators.find((i) => i.key === 'FED_FUNDS')?.value).toBeNull()
    expect(indicators.find((i) => i.key === 'UNEMPLOYMENT')?.sahm).toEqual({ value: 0, triggered: false })

    const ai = await macroForAi(TODAY)
    expect(ai?.source).toBe('FRED')
    expect(ai?.indicators.map((i) => i.key)).toEqual(['YIELD_10Y', 'CURVE_10Y2Y', 'INFLATION', 'UNEMPLOYMENT'])
    expect(ai?.indicators[1]).toMatchObject({ series_id: 'T10Y2Y', inverted: true })
  })

  it('MKT-08: mock mode never asks FRED', async () => {
    process.env.MARKET_DATA_MODE = 'mock'
    try {
      expect((await refreshMacro()).skipped).toBe('mock mode')
      expect(fred.from).toEqual([])
    } finally {
      process.env.MARKET_DATA_MODE = 'live'
    }
  })
})
