import { describe, expect, it } from 'vitest'
import type { HealthDeduction } from '@/domain/health'
import { D } from '@/domain/money'
import type { HealthRow } from '@/server/watch/health'
import { alignTrend, rankHoldings, watchList, type PerformerSource, type TrendPart } from '../insights'

const TODAY = '2026-12-09'

const point = (date: string, value: number, cost: number) => ({ date, valueThb: D(value), costThb: D(cost) })

describe('overview trend', () => {
  const parts: TrendPart[] = [
    {
      id: 'us',
      name: 'หุ้น US',
      series: [point('2026-12-05', 100_000, 90_000), point('2026-12-06', 101_000, 90_000), point('2026-12-08', 103_000, 95_000), point(TODAY, 1, 1)],
      live: { valueThb: 104_000.55, costThb: 95_000 },
    },
    {
      id: 'th',
      name: 'หุ้นไทย',
      // opened later, and has no snapshot on the 8th
      series: [point('2026-12-06', 50_000, 50_000), point('2026-12-07', 50_500, 50_000)],
      live: { valueThb: 51_000, costThb: 50_000 },
    },
  ]

  it('DASH-01: every portfolio on the same dates — 0 before it starts, last known value on a gap, live value today', () => {
    const trend = alignTrend(parts, TODAY)
    expect(trend.points.map((p) => p.date)).toEqual(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', TODAY])
    expect(trend.parts).toEqual([
      { id: 'us', name: 'หุ้น US' },
      { id: 'th', name: 'หุ้นไทย' },
    ])
    // the stored row dated today is replaced by the live figures
    expect(trend.partValues).toEqual([
      [100_000, 101_000, 101_000, 103_000, 104_000.55],
      [0, 50_000, 50_500, 50_500, 51_000],
    ])
    expect(trend.points.map((p) => p.value)).toEqual([100_000, 151_000, 151_500, 153_500, 155_000.55])
    expect(trend.points.map((p) => p.cost)).toEqual([90_000, 140_000, 140_000, 145_000, 145_000])
    // the parts always add up to the total
    trend.points.forEach((p, i) => expect(trend.partValues.reduce((a, v) => a + v[i]!, 0)).toBeCloseTo(p.value, 2))
  })

  it('DASH-01: old history is thinned to weekly points, the last 13 months stay daily', () => {
    const series = Array.from({ length: 30 }, (_, i) => point(`2024-01-${String(i + 1).padStart(2, '0')}`, 1000 + i, 1000))
    const trend = alignTrend([{ id: 'a', name: 'A', series: [...series, point('2026-12-08', 2000, 1000)], live: { valueThb: 2100, costThb: 1000 } }], TODAY)
    const old = trend.points.filter((p) => p.date < '2025-01-01').map((p) => p.date)
    expect(old).toEqual(['2024-01-01', '2024-01-02', '2024-01-09', '2024-01-16', '2024-01-23', '2024-01-30'])
    expect(trend.points.slice(-2).map((p) => [p.date, p.value])).toEqual([
      ['2026-12-08', 2000],
      [TODAY, 2100],
    ])
    expect(alignTrend([], TODAY)).toEqual({ points: [], parts: [], partValues: [] })
  })
})

const holding = (symbol: string, costThb: number, unrealizedThb: number, assetClass: PerformerSource['portfolios'][number]['holdings'][number]['assetClass'] = 'EQUITY') => ({
  instrumentId: `i-${symbol}`,
  symbol,
  name: symbol,
  assetClass,
  costThb,
  valueThb: costThb + unrealizedThb,
  unrealizedThb,
})

describe('winners and losers', () => {
  const source: PerformerSource = {
    portfolios: [
      { holdings: [holding('VOO', 400_000, 60_000, 'ETF'), holding('NVDA', 50_000, 40_000), holding('PTT', 100_000, -5_000), holding('FLAT', 10_000, 0)] },
      { holdings: [holding('PTT', 50_000, -10_000), holding('KBANK', 200_000, -12_000), holding('MM', 300_000, 900, 'MONEY_MARKET'), holding('SMALL', 1_000, 500)] },
    ],
  }

  it('PORT-04: ranked by baht and by % of cost — the same instrument in two portfolios is one row', () => {
    const { byAmount, byPct } = rankHoldings(source)
    expect(byAmount.up.map((r) => r.symbol)).toEqual(['VOO', 'NVDA', 'SMALL'])
    expect(byPct.up.map((r) => r.symbol)).toEqual(['NVDA', 'SMALL', 'VOO'])
    // PTT: −5,000 + −10,000 on a cost of 150,000 → worse than KBANK in baht and in %
    expect(byAmount.down.map((r) => r.symbol)).toEqual(['PTT', 'KBANK'])
    expect(byAmount.down[0]).toEqual({ instrumentId: 'i-PTT', symbol: 'PTT', name: 'PTT', valueThb: 135_000, costThb: 150_000, unrealizedThb: -15_000, unrealizedPct: -10 })
    expect(byPct.down.map((r) => [r.symbol, r.unrealizedPct])).toEqual([
      ['PTT', -10],
      ['KBANK', -6],
    ])
  })

  it('PORT-04: flat holdings and cash-like funds are not ranked, and the list is cut to n', () => {
    const all = rankHoldings(source)
    const symbols = [...all.byAmount.up, ...all.byAmount.down].map((r) => r.symbol)
    expect(symbols).not.toContain('FLAT')
    expect(symbols).not.toContain('MM')
    expect(rankHoldings(source, 1).byAmount.up.map((r) => r.symbol)).toEqual(['VOO'])
    expect(rankHoldings({ portfolios: [] })).toEqual({ byAmount: { up: [], down: [] }, byPct: { up: [], down: [] } })
  })
})

describe('starting to need attention', () => {
  const deduction = (code: HealthDeduction['code'], points: number, th: string): HealthDeduction => ({ factor: 'DRAWDOWN', code, points, max: 25, reason: { th, en: th } })
  const row = (symbol: string, score: number, grade: HealthRow['grade'], deductions: HealthDeduction[] = []) =>
    ({ instrumentId: `i-${symbol}`, symbol, name: symbol, portfolioId: 'p1', portfolioName: 'หุ้น US', score, grade, deductions }) as HealthRow

  it('WATCH-02: only holdings below "good", lowest score first, each with the reason that cost the most', () => {
    const list = watchList(
      [
        row('GOOD', 92, 'GOOD'),
        row('TSLA', 71, 'WATCH', [deduction('WEIGHT_SMALL', 6, 'น้ำหนักน้อยเกินไป'), deduction('DRAWDOWN', 18, 'ราคาตกจากจุดสูงสุด 31.6%'), deduction('THESIS_MISSING', 5, 'ยังไม่มี thesis')]),
        row('DIS', 48, 'WEAK', [deduction('UNDERPERFORM', 25, 'ผลตอบแทนแพ้ VOO')]),
        row('KO', 79, 'WATCH'),
      ],
      2,
    )
    expect(list.counts).toEqual({ WATCH: 2, WEAK: 1 })
    expect(list.rows.map((r) => [r.symbol, r.grade, r.score])).toEqual([
      ['DIS', 'WEAK', 48],
      ['TSLA', 'WATCH', 71],
    ])
    expect(list.rows[1]).toMatchObject({ reason: { th: 'ราคาตกจากจุดสูงสุด 31.6%' }, moreReasons: 2, portfolioName: 'หุ้น US' })
    expect(list.rows[0]).toMatchObject({ moreReasons: 0 })
    expect(watchList([row('GOOD', 92, 'GOOD')])).toEqual({ rows: [], counts: { WATCH: 0, WEAK: 0 } })
  })
})
