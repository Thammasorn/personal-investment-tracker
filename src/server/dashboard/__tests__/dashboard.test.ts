import { describe, expect, it } from 'vitest'
import { buildAllocationView, countryOf, groupAllocation, topMovers, type AllocationSource } from '../allocation'
import { buildUpcoming, nextMonthlyDate } from '../upcoming'

const TODAY = '2026-12-05'

describe('upcoming events builder', () => {
  it('DASH-05: next monthly date rolls to next month and clamps to the month length', () => {
    expect(nextMonthlyDate('2026-12-05', 25)).toBe('2026-12-25')
    expect(nextMonthlyDate('2026-12-25', 25)).toBe('2026-12-25')
    expect(nextMonthlyDate('2026-12-26', 25)).toBe('2027-01-25')
    expect(nextMonthlyDate('2027-02-10', 31)).toBe('2027-02-28')
    expect(nextMonthlyDate('2027-01-31', 30)).toBe('2027-01-30' < '2027-01-31' ? '2027-02-28' : '')
  })

  it('DASH-05: XD / pay dates of holdings, bucket due + top-up, thesis review and DCA day inside 14 days, sorted', () => {
    const events = buildUpcoming({
      today: TODAY,
      days: 14,
      dividends: [
        { instrumentId: 'i-ptt', symbol: 'PTT', xdDate: '2026-12-08', payDate: '2026-12-24', amountPerUnit: '0.9', currency: 'THB', quantity: 5000 },
        { instrumentId: 'i-adv', symbol: 'ADVANC', xdDate: '2026-11-26', payDate: '2026-12-10', amountPerUnit: '6.9', currency: 'THB', quantity: 400 },
        { instrumentId: 'i-ko', symbol: 'KO', xdDate: '2026-12-19', payDate: null, amountPerUnit: '0.485', currency: 'USD', quantity: 30 },
        { instrumentId: 'i-sold', symbol: 'SOLD', xdDate: '2026-12-09', payDate: null, amountPerUnit: '1', currency: 'THB', quantity: 0 },
        { instrumentId: 'i-far', symbol: 'FAR', xdDate: '2026-12-20', payDate: null, amountPerUnit: '1', currency: 'THB', quantity: 10 },
      ],
      buckets: [
        { id: 'b-ins', name: 'ประกัน', dueDate: '2026-12-15', targetAmount: '45000', monthlyContribution: '3750', contributionDay: 25 },
        { id: 'b-tax', name: 'ลดหย่อน', dueDate: '2027-11-30', targetAmount: '200000', monthlyContribution: '18000', contributionDay: 6 },
        { id: 'b-idle', name: 'ไม่เติม', dueDate: '2027-06-30', targetAmount: '1000', monthlyContribution: '0', contributionDay: 6 },
      ],
      theses: [
        { instrumentId: 'i-dis', symbol: 'DIS', nextReviewDate: '2026-12-12' },
        { instrumentId: 'i-old', symbol: 'OLD', nextReviewDate: '2026-12-01' },
        { instrumentId: 'i-none', symbol: 'NONE', nextReviewDate: null },
      ],
      policies: [
        { portfolioId: 'p-us', portfolioName: 'หุ้น US', monthlyDca: '20000', dcaDay: 5 },
        { portfolioId: 'p-th', portfolioName: 'หุ้นไทย', monthlyDca: '5000', dcaDay: 1 },
        { portfolioId: 'p-none', portfolioName: 'ไม่มี DCA', monthlyDca: null, dcaDay: 5 },
      ],
    })
    expect(events.map((e) => `${e.date} ${e.kind} ${e.name}`)).toEqual([
      '2026-12-05 DCA หุ้น US',
      '2026-12-06 BUCKET_CONTRIBUTION ลดหย่อน',
      '2026-12-08 XD PTT',
      '2026-12-10 DIVIDEND_PAY ADVANC',
      '2026-12-12 THESIS_REVIEW DIS',
      '2026-12-15 BUCKET_DUE ประกัน',
      '2026-12-19 XD KO',
    ])
    const xd = events.find((e) => e.kind === 'XD' && e.name === 'PTT')!
    expect(xd).toMatchObject({ daysLeft: 3, amount: 4500, currency: 'THB', entity: { type: 'INSTRUMENT', id: 'i-ptt' } })
    expect(events.find((e) => e.name === 'KO')).toMatchObject({ amount: 14.55, currency: 'USD', daysLeft: 14 })
    expect(events[0]).toMatchObject({ daysLeft: 0, amount: 20000, entity: { type: 'PORTFOLIO', id: 'p-us' } })
    expect(events.find((e) => e.kind === 'BUCKET_DUE')).toMatchObject({ amount: 45000, entity: { type: 'BUCKET', id: 'b-ins' } })
    // the insurance bucket's 25th falls after its own due date and outside the window → no top-up row
    expect(events.some((e) => e.kind === 'BUCKET_CONTRIBUTION' && e.name === 'ประกัน')).toBe(false)
  })

  it('DASH-05: macro and earnings events from the latest Claude report join the list; LOW and out-of-window ones do not', () => {
    const events = buildUpcoming({
      today: TODAY,
      dividends: [],
      buckets: [],
      theses: [{ instrumentId: 'i-dis', symbol: 'DIS', nextReviewDate: '2026-12-11' }],
      policies: [],
      marketEvents: {
        reportId: 'r-1',
        events: [
          { kind: 'MACRO', date: '2026-12-11', time: '20:30', name: 'CPI สหรัฐ', importance: 'HIGH', note: 'กระทบหุ้นเทค' },
          { kind: 'MACRO', date: '2026-12-11', time: '08:00', name: 'GDP จีน', importance: 'MEDIUM' },
          { kind: 'EARNINGS', date: '2026-12-09', name: 'TSLA', instrumentId: 'i-tsla' },
          { kind: 'EARNINGS', date: '2026-12-10', name: 'AAPL', instrumentId: null },
          { kind: 'MACRO', date: '2026-12-08', name: 'ยอดค้าปลีก', importance: 'LOW' },
          { kind: 'MACRO', date: '2026-12-04', name: 'เมื่อวาน' },
          { kind: 'MACRO', date: '2026-12-30', name: 'ไกลเกิน' },
          { kind: 'MACRO', date: '2026-12-11', time: '20:30', name: 'CPI สหรัฐ', importance: 'HIGH' },
        ],
      },
    })
    expect(events.map((e) => `${e.date} ${e.kind} ${e.name}`)).toEqual([
      '2026-12-09 EARNINGS TSLA',
      '2026-12-10 EARNINGS AAPL',
      '2026-12-11 THESIS_REVIEW DIS',
      '2026-12-11 MACRO GDP จีน',
      '2026-12-11 MACRO CPI สหรัฐ',
    ])
    expect(events[0]).toMatchObject({ entity: { type: 'INSTRUMENT', id: 'i-tsla' }, amount: null, daysLeft: 4 })
    expect(events[1]!.entity).toEqual({ type: 'AI_REPORT', id: 'r-1' })
    expect(events[4]).toMatchObject({ time: '20:30', detail: 'กระทบหุ้นเทค', entity: { type: 'AI_REPORT', id: 'r-1' } })
  })

  it('MKT-05: earnings dates from the data source win over Claude’s date for the same company; Claude’s note stays as the reason', () => {
    const events = buildUpcoming({
      today: TODAY,
      dividends: [],
      buckets: [],
      theses: [],
      policies: [],
      earnings: [
        { instrumentId: 'i-msft', symbol: 'MSFT', date: '2026-12-12' },
        { instrumentId: 'i-tsla', symbol: 'TSLA', date: '2027-01-27' },
      ],
      marketEvents: {
        reportId: 'r-1',
        events: [
          { kind: 'EARNINGS', date: '2026-12-11', name: 'MSFT', instrumentId: 'i-msft', note: 'ดูยอด Azure' },
          { kind: 'EARNINGS', date: '2026-12-09', name: 'TSLA', instrumentId: 'i-tsla' },
          { kind: 'EARNINGS', date: '2026-12-10', name: 'NVDA', instrumentId: 'i-nvda' },
        ],
      },
    })
    expect(events.map((e) => `${e.date} ${e.kind} ${e.name}`)).toEqual(['2026-12-10 EARNINGS NVDA', '2026-12-12 EARNINGS MSFT'])
    expect(events[1]).toMatchObject({ entity: { type: 'INSTRUMENT', id: 'i-msft' }, detail: 'ดูยอด Azure', fromAi: true })
    expect(events[0]!.fromAi).toBe(true)
    const plain = buildUpcoming({ today: TODAY, dividends: [], buckets: [], theses: [], policies: [], earnings: [{ instrumentId: 'i-msft', symbol: 'MSFT', date: '2026-12-12' }] })
    expect(plain).toHaveLength(1)
    expect(plain[0]!.fromAi).toBeUndefined()
  })

  it('DASH-05: nothing scheduled → empty list', () => {
    expect(buildUpcoming({ today: TODAY, dividends: [], buckets: [], theses: [], policies: [] })).toEqual([])
  })
})

const h = (o: Partial<AllocationSource['portfolios'][number]['holdings'][number]> & { symbol: string; valueThb: number }) => ({
  instrumentId: `i-${o.symbol}`,
  name: o.symbol,
  assetClass: 'EQUITY' as const,
  market: 'SET' as const,
  currency: 'THB' as const,
  price: 10,
  prevClose: 10 as number | null,
  dayChangePct: 0,
  dayChangeThb: 0,
  stale: false,
  ...o,
})

const SOURCE: AllocationSource = {
  portfolios: [
    {
      currency: 'USD',
      cashThb: 0,
      holdings: [
        h({ symbol: 'VOO', valueThb: 500_000.1, assetClass: 'ETF', market: 'US', currency: 'USD', dayChangePct: 0.4, dayChangeThb: 2000 }),
        h({ symbol: 'NVDA', valueThb: 300_000.2, market: 'US', currency: 'USD', dayChangePct: -3.2, dayChangeThb: -9900 }),
        h({ symbol: 'TSLA', valueThb: 100_000, market: 'US', currency: 'USD', dayChangePct: 5.5, dayChangeThb: 5200, stale: true }),
      ],
    },
    {
      currency: 'THB',
      cashThb: 0,
      holdings: [
        h({ symbol: 'PTT', valueThb: 150_000, dayChangePct: 1.1, dayChangeThb: 1600 }),
        h({ symbol: 'KBANK', valueThb: 50_000, dayChangePct: -0.5, dayChangeThb: -250 }),
        h({ symbol: 'NEW', valueThb: 10_000, prevClose: null }),
      ],
    },
    {
      currency: 'THB',
      cashThb: 40_000,
      holdings: [
        h({ symbol: 'RMF', valueThb: 200_000, assetClass: 'FUND_EQUITY', market: 'TH_FUND', dayChangePct: 0.2, dayChangeThb: 400 }),
        h({ symbol: 'MM', valueThb: 60_000, assetClass: 'MONEY_MARKET', market: 'TH_FUND', dayChangePct: 0.01, dayChangeThb: 6 }),
        // the same stock held in a second portfolio is one row in the movers list
        h({ symbol: 'PTT', valueThb: 30_000, dayChangePct: 1.1, dayChangeThb: 320 }),
      ],
    },
  ],
}

describe('allocation grouping', () => {
  const total = 1_440_000.3

  it('DASH-06: by asset class — includes tracked cash, sorted, percentages add up to 100', () => {
    const slices = groupAllocation(SOURCE, 'assetClass')
    expect(slices.map((s) => s.key)).toEqual(['EQUITY', 'ETF', 'FUND_EQUITY', 'MONEY_MARKET', 'CASH'])
    expect(slices[0]).toMatchObject({ key: 'EQUITY', valueThb: 640_000.2 })
    expect(slices.find((s) => s.key === 'CASH')!.valueThb).toBe(40_000)
    expect(slices.reduce((a, s) => a + s.valueThb, 0)).toBeCloseTo(total, 2)
    expect(slices.reduce((a, s) => a + s.pct, 0)).toBeCloseTo(100, 1)
  })

  it('DASH-06: by country (listing market) and by currency', () => {
    const byCountry = Object.fromEntries(groupAllocation(SOURCE, 'market').map((s) => [s.key, s.valueThb]))
    expect(byCountry).toEqual({ US: 900_000.3, TH_FUND: 260_000, TH: 240_000, CASH: 40_000 })
    const byCurrency = Object.fromEntries(groupAllocation(SOURCE, 'currency').map((s) => [s.key, s.valueThb]))
    expect(byCurrency).toEqual({ USD: 900_000.3, THB: 540_000 })
    expect(countryOf('MAI')).toBe('TH')
    expect(countryOf('INDEX')).toBe('OTHER')
  })

  it('DASH-06: small slices fold into OTHER and an empty account gives no slices', () => {
    const folded = groupAllocation(SOURCE, 'assetClass', { maxSlices: 3 })
    expect(folded.map((s) => s.key)).toEqual(['EQUITY', 'ETF', 'OTHER'])
    expect(folded[2]!.valueThb).toBe(300_000)
    expect(groupAllocation({ portfolios: [] }, 'assetClass')).toEqual([])
    expect(groupAllocation({ portfolios: [{ currency: 'THB', cashThb: 0, holdings: [] }] }, 'currency')).toEqual([])
  })

  // the three portfolios above with names, plus a savings account: tracked cash and a cash "holding"
  const NAMED: AllocationSource = {
    portfolios: [
      ...SOURCE.portfolios.map((p, i) => ({ ...p, id: `p${i + 1}`, name: ['หุ้น US', 'หุ้นไทย', 'กองทุน'][i] })),
      {
        id: 'p4',
        name: 'เงินสำรอง',
        currency: 'THB',
        cashThb: 10_000,
        holdings: [h({ symbol: 'THB', valueThb: 5_000, assetClass: 'CASH', market: 'CASH' })],
      },
    ],
  }
  const namedTotal = 1_455_000.3

  it('DASH-06: cash can be left out — tracked cash and cash holdings both go, the rest still adds up to 100', () => {
    expect(groupAllocation(NAMED, 'assetClass').find((s) => s.key === 'CASH')!.valueThb).toBe(55_000)
    const invested = groupAllocation(NAMED, 'assetClass', { cash: false })
    expect(invested.map((s) => s.key)).toEqual(['EQUITY', 'ETF', 'FUND_EQUITY', 'MONEY_MARKET'])
    expect(invested.reduce((a, s) => a + s.valueThb, 0)).toBeCloseTo(namedTotal - 55_000, 2)
    expect(invested.reduce((a, s) => a + s.pct, 0)).toBeCloseTo(100, 1)
    // by currency the cash sits in its portfolio's currency — leaving it out shrinks THB only
    const thb = (cash: boolean) => groupAllocation(NAMED, 'currency', { cash }).find((s) => s.key === 'THB')!.valueThb
    expect(thb(true) - thb(false)).toBe(55_000)
  })

  it('DASH-06: a slice lists what it is made of — one row per instrument across portfolios, cash per portfolio', () => {
    const slices = groupAllocation(NAMED, 'assetClass', { members: true })
    const equity = slices.find((s) => s.key === 'EQUITY')!
    // PTT is held in two portfolios → one member with the summed value
    expect(equity.members!.map((m) => [m.label, m.valueThb])).toEqual([
      ['NVDA', 300_000.2],
      ['PTT', 180_000],
      ['TSLA', 100_000],
      ['KBANK', 50_000],
      ['NEW', 10_000],
    ])
    expect(equity.members!.reduce((a, m) => a + m.pct, 0)).toBeCloseTo(equity.pct, 1)
    expect(slices.find((s) => s.key === 'CASH')!.members).toEqual([
      { kind: 'CASH', id: 'p3', label: 'กองทุน', valueThb: 40_000, pct: 2.7491 },
      { kind: 'CASH', id: 'p4', label: 'เงินสำรอง', valueThb: 10_000, pct: 0.6873 },
      { kind: 'INSTRUMENT', id: 'i-THB', label: 'THB', valueThb: 5_000, pct: 0.3436 },
    ])
    // without the option the slices stay as light as before
    expect(groupAllocation(NAMED, 'assetClass')[0]).not.toHaveProperty('members')
  })

  it('DASH-06: by single name — symbols as labels, cash as one slice, the tail folded with its names', () => {
    const slices = groupAllocation(NAMED, 'holding', { members: true, maxSlices: 4 })
    expect(slices.map((s) => s.label ?? s.key)).toEqual(['VOO', 'NVDA', 'RMF', 'OTHER'])
    expect(slices[0]).toEqual({ key: 'i-VOO', label: 'VOO', valueThb: 500_000.1, pct: 34.3643 })
    const other = slices[3]!
    expect(other.members!.map((m) => m.label)).toEqual(['PTT', 'TSLA', 'MM', 'KBANK', 'กองทุน', 'NEW', 'เงินสำรอง', 'THB'])
    expect(slices.reduce((a, s) => a + s.valueThb, 0)).toBeCloseTo(namedTotal, 2)
    // every name fits → the portfolios' own cash is the slice without a symbol
    const cash = groupAllocation(NAMED, 'holding', { maxSlices: 20 }).find((s) => s.key === 'CASH')!
    expect(cash).toEqual({ key: 'CASH', valueThb: 50_000, pct: 3.4364 })
  })

  it('DASH-06: the card view — every dimension with and without cash, and how concentrated the names are', () => {
    const view = buildAllocationView(NAMED, ['assetClass', 'holding'])
    expect(view.totalThb).toBe(namedTotal)
    expect(view.cashThb).toBe(55_000)
    expect(view.modes.map((m) => m.mode)).toEqual(['assetClass', 'holding'])
    expect(view.modes[0]!.all.some((s) => s.key === 'CASH')).toBe(true)
    expect(view.modes[0]!.noCash.some((s) => s.key === 'CASH')).toBe(false)
    // the money-market fund and cash are not "names": 7 instruments, VOO the biggest
    expect(view.concentration.count).toBe(7)
    expect(view.concentration.top).toEqual({ symbol: 'VOO', pct: 34.3643 })
    // VOO + NVDA + RMF + PTT (both portfolios) + TSLA
    expect(view.concentration.top5Pct).toBeCloseTo((1_280_000.3 / namedTotal) * 100, 3)
    expect(buildAllocationView({ portfolios: [] }, ['assetClass'])).toMatchObject({ totalThb: 0, cashThb: 0, concentration: { top: null, top5Pct: 0, count: 0 } })
  })
})

describe('top movers', () => {
  it('DASH-04: three biggest gains and drops, one row per instrument, skipping stale / unpriced holdings', () => {
    const { up, down } = topMovers(SOURCE)
    expect(up.map((m) => m.symbol)).toEqual(['PTT', 'VOO', 'RMF'])
    expect(down.map((m) => m.symbol)).toEqual(['NVDA', 'KBANK'])
    // PTT is held in two portfolios → THB change is summed
    expect(up[0]).toMatchObject({ symbol: 'PTT', dayChangePct: 1.1, dayChangeThb: 1920 })
    // TSLA moved most but its price is stale; NEW has no previous close; MM moved less than 0.005 %… kept out
    expect([...up, ...down].some((m) => m.symbol === 'TSLA' || m.symbol === 'NEW')).toBe(false)
    expect(topMovers(SOURCE, 1).up).toHaveLength(1)
  })
})

describe('hero helpers', () => {
  const zero = { pnlThb: 0, pct: 0, since: null }
  it('DASH-01: shows today’s move, else the latest real move, else flat', async () => {
    const { pickMove } = await import('..')
    expect(pickMove({ pnlThb: 120, pct: 1.2, since: null }, { ...zero, date: null }, TODAY)).toEqual({ pnlThb: 120, pct: 1.2, date: TODAY, isToday: true })
    expect(pickMove(zero, { pnlThb: -50, pct: -0.5, since: null, date: '2026-12-04' }, TODAY)).toEqual({ pnlThb: -50, pct: -0.5, date: '2026-12-04', isToday: false })
    expect(pickMove(zero, { ...zero, date: '2026-12-04' }, TODAY)).toEqual({ pnlThb: 0, pct: 0, date: null, isToday: true })
  })

  it('DASH-01: the chart keeps daily points for the last ~13 months and weekly ones before', async () => {
    const { thinSeries } = await import('..')
    const { addDays } = await import('@/domain/dates')
    const points = Array.from({ length: 800 }, (_, i) => ({ d: addDays(TODAY, i - 799), v: i, c: 0 }))
    const thin = thinSeries(points, TODAY)
    const recent = thin.filter((p) => p.d >= addDays(TODAY, -400))
    expect(recent).toHaveLength(401)
    const old = thin.filter((p) => p.d < addDays(TODAY, -400))
    expect(old.length).toBeGreaterThan(50)
    expect(old.length).toBeLessThan(65)
    expect(thin[0]).toEqual(points[0])
  })

  it('AI-05: snooze presets', async () => {
    const { snoozeDate } = await import('../inbox')
    expect(snoozeDate('TOMORROW', TODAY)).toBe('2026-12-06')
    expect(snoozeDate('WEEK', TODAY)).toBe('2026-12-12')
    expect(snoozeDate('MONTH', TODAY)).toBe('2027-01-05')
  })
})
