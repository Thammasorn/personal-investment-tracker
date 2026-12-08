import { describe, expect, it } from 'vitest'
import {
  HEALTH_MAX,
  aiSignalPoints,
  concentration,
  gradeOf,
  healthScore,
  hygieneCheck,
  needsThesis,
  type HealthInput,
  type HygieneHolding,
} from '../health'

const healthy: HealthInput = {
  weightPct: 8,
  drawdownPct: -4,
  returnPct: 14,
  benchmarkReturnPct: 12,
  benchmarkLabel: 'VOO',
  minWeightPct: 2,
  maxWeightPct: 20,
  thesis: { exists: true, daysSinceReview: 30, reviewOverdueDays: null },
  thesisStaleDays: 90,
}
const codes = (h: HealthInput) => healthScore(h).deductions.map((d) => d.code)
const pts = (h: HealthInput, code: string) => healthScore(h).deductions.find((d) => d.code === code)?.points ?? 0

describe('WATCH-02 / D-15 holding health score', () => {
  it('a healthy holding scores 100 with no deductions', () => {
    const r = healthScore(healthy)
    expect(r).toEqual({ score: 100, grade: 'GOOD', deductions: [] })
  })

  it('performance vs benchmark: half a point per point behind, capped at 25', () => {
    expect(pts({ ...healthy, returnPct: 2 }, 'UNDERPERFORM')).toBe(5)
    expect(pts({ ...healthy, returnPct: -80 }, 'UNDERPERFORM')).toBe(HEALTH_MAX.PERFORMANCE)
    expect(healthScore({ ...healthy, returnPct: 2 }).deductions[0]!.reason.th).toContain('VOO')
    // no benchmark → only an outright loss costs points
    expect(codes({ ...healthy, benchmarkReturnPct: null, returnPct: 3 })).toEqual([])
    expect(pts({ ...healthy, benchmarkReturnPct: null, returnPct: -20 }, 'NEGATIVE_RETURN')).toBe(10)
    // no price history → no judgement
    expect(codes({ ...healthy, returnPct: null })).toEqual([])
  })

  it('drawdown: free up to 10 %, full 25 points at 40 %', () => {
    expect(pts({ ...healthy, drawdownPct: -10 }, 'DRAWDOWN')).toBe(0)
    expect(pts({ ...healthy, drawdownPct: -25 }, 'DRAWDOWN')).toBe(13)
    expect(pts({ ...healthy, drawdownPct: -60 }, 'DRAWDOWN')).toBe(HEALTH_MAX.DRAWDOWN)
  })

  it('weight: below the threshold or above the intended maximum, capped at 15', () => {
    expect(pts({ ...healthy, weightPct: 1 }, 'WEIGHT_SMALL')).toBe(10)
    expect(pts({ ...healthy, weightPct: 0.1 }, 'WEIGHT_SMALL')).toBe(15)
    expect(pts({ ...healthy, weightPct: 24 }, 'WEIGHT_LARGE')).toBe(9)
    expect(pts({ ...healthy, weightPct: 60 }, 'WEIGHT_LARGE')).toBe(HEALTH_MAX.WEIGHT)
    expect(codes({ ...healthy, weightPct: 60, maxWeightPct: null })).toEqual([])
  })

  it('thesis: missing −20, never reviewed −10, stale −10…−20, review date passed −5', () => {
    expect(pts({ ...healthy, thesis: { exists: false, daysSinceReview: null } }, 'THESIS_MISSING')).toBe(20)
    expect(pts({ ...healthy, thesis: { exists: true, daysSinceReview: null } }, 'THESIS_NEVER_REVIEWED')).toBe(10)
    expect(pts({ ...healthy, thesis: { exists: true, daysSinceReview: 135 } }, 'THESIS_STALE')).toBe(15)
    expect(pts({ ...healthy, thesis: { exists: true, daysSinceReview: 400 } }, 'THESIS_STALE')).toBe(HEALTH_MAX.THESIS)
    expect(pts({ ...healthy, thesis: { exists: true, daysSinceReview: 30, reviewOverdueDays: 12 } }, 'THESIS_REVIEW_OVERDUE')).toBe(5)
    expect(codes({ ...healthy, needsThesis: false, thesis: { exists: false, daysSinceReview: null } })).toEqual([])
  })

  it('AI signal is optional: trim / sell / review cost points, hold / add do not', () => {
    expect(pts({ ...healthy, aiSignal: { kind: 'TRIM', note: 'แพงเกินไป' } }, 'AI_SIGNAL')).toBe(10)
    expect(healthScore({ ...healthy, aiSignal: { kind: 'TRIM', note: 'แพงเกินไป' } }).deductions[0]!.reason.th).toContain('แพงเกินไป')
    expect(aiSignalPoints({ kind: 'SELL', severity: 'CRITICAL' })).toBe(HEALTH_MAX.AI)
    expect(aiSignalPoints({ kind: 'SWITCH_FUND' })).toBe(10)
    expect(aiSignalPoints({ kind: 'SWITCH_FUND', severity: 'CRITICAL' })).toBe(15)
    expect(aiSignalPoints({ kind: 'REVIEW_THESIS' })).toBe(6)
    expect(aiSignalPoints({ kind: 'REVIEW_THESIS', severity: 'CRITICAL' })).toBe(10)
    expect(codes({ ...healthy, aiSignal: { kind: 'HOLD' } })).toEqual([])
    expect(codes({ ...healthy, aiSignal: null })).toEqual([])
  })

  it('every deduction explains itself in Thai and English; the score never drops below 0', () => {
    const r = healthScore({
      weightPct: 0.05,
      drawdownPct: -70,
      returnPct: -60,
      benchmarkReturnPct: 20,
      minWeightPct: 2,
      maxWeightPct: 20,
      thesis: { exists: false, daysSinceReview: null },
      thesisStaleDays: 90,
      aiSignal: { kind: 'SELL', severity: 'CRITICAL' },
    })
    expect(r.score).toBe(0)
    expect(r.grade).toBe('WEAK')
    expect(r.deductions.map((d) => d.factor)).toEqual(['PERFORMANCE', 'DRAWDOWN', 'WEIGHT', 'THESIS', 'AI'])
    for (const d of r.deductions) {
      expect(d.points).toBe(d.max)
      expect(d.reason.th.length).toBeGreaterThan(5)
      expect(d.reason.en.length).toBeGreaterThan(5)
    }
    expect([gradeOf(80), gradeOf(79), gradeOf(60), gradeOf(59)]).toEqual(['GOOD', 'WATCH', 'WATCH', 'WEAK'])
  })
})

const hh = (symbol: string, weightPct: number, extra: Partial<HygieneHolding> = {}): HygieneHolding => ({
  instrumentId: symbol.toLowerCase(),
  symbol,
  market: 'US',
  assetClass: 'EQUITY',
  sector: null,
  weightPct,
  hasThesis: true,
  daysSinceReview: 10,
  heldDays: 400,
  ...extra,
})
const OPTS = { minWeightPct: 2, thesisStaleDays: 90 }

describe('WATCH-03 portfolio hygiene check', () => {
  it('flags holdings below the weight threshold as a fact, without picking what to merge into', () => {
    const r = hygieneCheck([hh('VOO', 60, { assetClass: 'ETF' }), hh('AAPL', 38.5), hh('PLTR', 1.5)], OPTS)
    expect(r.byType.TOO_SMALL).toHaveLength(1)
    const f = r.byType.TOO_SMALL[0]!
    expect(f).toMatchObject({ symbols: ['PLTR'] })
    expect(f).not.toHaveProperty('mergeInto')
    expect(f).not.toHaveProperty('suggestion')
    expect(f.reason.th).toContain('1.5%')
    expect(r.flaggedSymbols).toEqual(['PLTR'])
    expect(r.holdingCount).toBe(3)
  })

  it('advice says what to check — it never names a holding to merge into or tells the user to cut', () => {
    const r = hygieneCheck(
      [hh('AAPL', 50, { sector: 'Technology' }), hh('AMD', 1, { sector: 'Technology' }), hh('KO', 48), hh('DIS', 1, { sector: 'Media' })],
      OPTS,
    )
    expect(r.byType.TOO_SMALL.map((f) => f.symbols[0])).toEqual(['AMD', 'DIS'])
    for (const f of r.flags) {
      expect(f.advice.th).not.toMatch(/รวมเข้า|ตัดออก/)
      expect(f.advice.th).not.toContain('AAPL')
    }
  })

  it('flags a crowded sector (overlap) without naming a holding to merge into', () => {
    const tech = { sector: 'Technology' }
    const r = hygieneCheck([hh('AAPL', 12, tech), hh('MSFT', 10, tech), hh('NVDA', 9, tech), hh('KO', 30, { sector: 'Staples' }), hh('PG', 39, { sector: 'Staples' })], OPTS)
    expect(r.byType.OVERLAP).toHaveLength(1)
    expect(r.byType.OVERLAP[0]).toMatchObject({ overlapKind: 'SECTOR', symbols: ['AAPL', 'MSFT', 'NVDA'] })
    expect(r.byType.OVERLAP[0]!.reason.th).toContain('31.0%')
    expect(r.byType.OVERLAP[0]).not.toHaveProperty('mergeInto')
    // three names that together are small are not "crowded"
    expect(hygieneCheck([hh('A', 5, tech), hh('B', 5, tech), hh('C', 5, tech), hh('D', 85)], OPTS).byType.OVERLAP).toHaveLength(0)
  })

  it('flags small single stocks duplicated by a broad ETF of the same market only', () => {
    const r = hygieneCheck(
      [hh('VOO', 55, { assetClass: 'ETF' }), hh('AAPL', 30), hh('META', 3), hh('KO', 3.5), hh('PTT', 3, { market: 'SET' }), hh('X', 5.5)],
      OPTS,
    )
    const f = r.byType.OVERLAP.find((x) => x.overlapKind === 'ETF')!
    expect(f.symbols).toEqual(['KO', 'META'])
    expect(f.reason.th).toContain('VOO')
    // a small ETF position is not a "core" yet
    expect(hygieneCheck([hh('VOO', 10, { assetClass: 'ETF' }), hh('AAPL', 87), hh('META', 3)], OPTS).byType.OVERLAP).toHaveLength(0)
  })

  it('flags theses not reviewed for more than N days, and long-held stocks with no thesis', () => {
    const r = hygieneCheck(
      [
        hh('TSLA', 20, { daysSinceReview: 200 }),
        hh('KO', 20, { daysSinceReview: 90 }),
        hh('AMD', 20, { hasThesis: false, daysSinceReview: null, heldDays: 300 }),
        hh('NEW', 20, { hasThesis: false, daysSinceReview: null, heldDays: 20 }),
        hh('OLD', 10, { hasThesis: true, daysSinceReview: null, heldDays: 120 }),
        hh('MMF', 10, { assetClass: 'MONEY_MARKET', hasThesis: false, daysSinceReview: null }),
      ],
      OPTS,
    )
    expect(r.byType.THESIS_STALE.map((f) => f.symbols[0])).toEqual(['TSLA', 'AMD', 'OLD'])
    expect(r.byType.THESIS_STALE[0]!.reason.th).toContain('200 วัน')
    expect(needsThesis('ETF')).toBe(true)
    expect(needsThesis('FUND_EQUITY')).toBe(false)
  })

  it('flags more holdings than the IPS allows and lists the smallest as candidates', () => {
    const r = hygieneCheck([hh('A', 40), hh('B', 30), hh('C', 20), hh('D', 6), hh('E', 4), hh('GONE', 0)], { ...OPTS, maxHoldings: 3 })
    expect(r.byType.TOO_MANY).toHaveLength(1)
    expect(r.byType.TOO_MANY[0]).toMatchObject({ symbols: ['D', 'E'] })
    expect(r.byType.TOO_MANY[0]!.reason.th).toContain('5 ตัว')
    expect(hygieneCheck([hh('A', 60), hh('B', 40)], { ...OPTS, maxHoldings: 3 }).flags).toEqual([])
    expect(hygieneCheck([hh('A', 60), hh('B', 40)], { ...OPTS, maxHoldings: null }).flags).toEqual([])
  })

  it('ETF overlap is grouped per market — a SET stock is never compared with a US ETF', () => {
    const r = hygieneCheck(
      [
        hh('VOO', 30, { assetClass: 'ETF' }),
        hh('SET50', 30, { assetClass: 'ETF', market: 'SET' }),
        hh('AAPL', 30),
        hh('META', 3),
        hh('PTT', 3.5, { market: 'SET' }),
      ],
      OPTS,
    )
    const etf = r.byType.OVERLAP.filter((x) => x.overlapKind === 'ETF')
    expect(etf.map((f) => f.symbols)).toEqual([['PTT'], ['META']])
    expect(etf[0]!.reason.th).toContain('SET50')
    expect(etf[1]!.reason.th).toContain('VOO')
  })

  it('thresholds of 0 switch the corresponding checks off', () => {
    const r = hygieneCheck([hh('A', 0.5, { daysSinceReview: 999 }), hh('B', 99.5)], { minWeightPct: 0, thesisStaleDays: 0 })
    expect(r.flags).toEqual([])
  })
})

describe('WATCH-04 concentration (light)', () => {
  it('weights per holding and per sector, top-N share and effective number of holdings', () => {
    const c = concentration([
      { symbol: 'VOO', sector: 'ETF', assetClass: 'ETF', valueThb: 400 },
      { symbol: 'AAPL', sector: 'Technology', assetClass: 'EQUITY', valueThb: 200 },
      { symbol: 'AAPL', sector: 'Technology', assetClass: 'EQUITY', valueThb: 100 },
      { symbol: 'MSFT', sector: 'Technology', assetClass: 'EQUITY', valueThb: 200 },
      { symbol: 'XYZ', sector: null, assetClass: 'EQUITY', valueThb: 100 },
      { symbol: 'ZERO', sector: null, assetClass: 'EQUITY', valueThb: 0 },
    ])
    expect(c.totalThb).toBe(1000)
    expect(c.holdings.map((h) => [h.key, h.weightPct])).toEqual([['VOO', 40], ['AAPL', 30], ['MSFT', 20], ['XYZ', 10]])
    expect(c.sectors.map((s) => [s.key, s.weightPct, s.count])).toEqual([['Technology', 50, 3], ['ETF', 40, 1], ['ไม่ระบุกลุ่ม', 10, 1]])
    expect(c.top1Pct).toBe(40)
    expect(c.top5Pct).toBe(100)
    expect(c.top10Pct).toBe(100)
    expect(c.effectiveHoldings).toBeCloseTo(3.33, 2)
  })

  it('an empty portfolio gives zeros', () => {
    const c = concentration([])
    expect(c).toMatchObject({ totalThb: 0, holdings: [], sectors: [], top10Pct: 0, effectiveHoldings: 0 })
  })
})
