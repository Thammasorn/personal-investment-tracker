import { describe, expect, it } from 'vitest'
import { addDays } from '../dates'
import {
  BUY_TEMPLATES,
  CONDITION_TYPES,
  closeOnOrBefore,
  combine,
  defaultParams,
  describeBoth,
  describeCondition,
  describePlan,
  evaluateCondition,
  evaluatePlan,
  fmtDate,
  fmtPrice,
  highSince,
  isComputed,
  nextXd,
  rsiWilder,
  sma,
  trailingYield,
  tranchesValid,
  type Bar,
  type ConditionResult,
  type MarketData,
  type PlanCondition,
} from '../buy-conditions'

const TODAY = '2026-06-10'

/** StockCharts' Wilder RSI worked example (14 periods). */
const WILDER = [
  44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282, 46.282, 46.0028, 46.0328,
  46.4116, 46.2222, 45.6439, 46.2122, 46.2521, 45.7137, 46.4515, 45.7835, 45.3548, 44.0288, 44.1783, 44.2181, 44.5672, 43.4205, 42.6628, 43.1314,
]

/** daily bars ending today; `fn(i)` gives the close i days before today */
function bars(days: number, fn: (daysAgo: number) => number): Bar[] {
  const out: Bar[] = []
  for (let i = days; i >= 0; i--) out.push({ date: addDays(TODAY, -i), close: fn(i) })
  return out
}
const market = (b: Bar[], extra: Partial<MarketData> = {}): MarketData => ({
  today: TODAY,
  bars: b,
  dividends: [],
  addedOn: addDays(TODAY, -30),
  currency: 'USD',
  ...extra,
})
const cond = (id: string, state: ConditionResult['state'], distancePct: number | null = null, type: PlanCondition['type'] = 'PRICE_AT_OR_BELOW'): PlanCondition => ({
  id,
  type,
  enabled: true,
  result: { state, currentValue: null, distancePct },
})

describe('WATCH-09 / BR-W2 indicators', () => {
  it('BR-W2: SMA of the last N closes; null with fewer closes (BR-W1)', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toBe(4)
    expect(sma([1, 2], 3)).toBeNull()
    expect(sma([1, 2], 0)).toBeNull()
  })

  it('BR-W2: Wilder RSI(14) matches the known worked example', () => {
    expect(rsiWilder(WILDER.slice(0, 15))).toBeCloseTo(70.53, 1)
    expect(rsiWilder(WILDER.slice(0, 16))).toBeCloseTo(66.32, 1)
    expect(rsiWilder(WILDER.slice(0, 20))).toBeCloseTo(57.97, 1)
    expect(rsiWilder(WILDER)).toBeCloseTo(37.77, 1)
    expect(rsiWilder(WILDER.slice(0, 14))).toBeNull()
    expect(rsiWilder([1, 2, 3], 1)).toBeNull()
  })

  it('BR-W2: RSI edge cases — only gains = 100, flat = 50', () => {
    expect(rsiWilder(Array.from({ length: 20 }, (_, i) => 10 + i))).toBe(100)
    expect(rsiWilder(Array.from({ length: 20 }, () => 10))).toBe(50)
  })

  it('WATCH-09: highs, closes on a date, trailing yield (BR-W3) and next XD', () => {
    const b = bars(10, (i) => 100 + i) // falling towards today
    expect(highSince(b, addDays(TODAY, -3))).toBe(103)
    expect(highSince(b, addDays(TODAY, 1))).toBeNull()
    expect(closeOnOrBefore(b, addDays(TODAY, -5))).toEqual({ date: addDays(TODAY, -5), close: 105 })
    expect(closeOnOrBefore(b, addDays(TODAY, -50))).toBeNull()
    const divs = [
      { xdDate: addDays(TODAY, -400), amount: 9 },
      { xdDate: addDays(TODAY, -200), amount: 1.5 },
      { xdDate: addDays(TODAY, -20), amount: 1.5 },
      { xdDate: addDays(TODAY, 12), amount: 2 },
    ]
    expect(trailingYield(divs, TODAY, 100)).toEqual({ ttm: 3, yieldPct: 3 })
    expect(trailingYield(divs, TODAY, 0).yieldPct).toBe(0)
    expect(nextXd(divs, TODAY)).toEqual({ xdDate: addDays(TODAY, 12), amount: 2 })
    expect(nextXd(divs.slice(0, 2), TODAY)).toBeNull()
  })
})

describe('WATCH-09 / WATCH-12 evaluateCondition', () => {
  const flat = market(bars(400, () => 100))

  it('WATCH-09: price ≤ X and ≥ X (breakout) with the distance still to go', () => {
    expect(evaluateCondition({ type: 'PRICE_AT_OR_BELOW', params: { price: 96 } }, flat)).toEqual({ state: 'NOT_MET', currentValue: '$100.00', distancePct: 4 })
    expect(evaluateCondition({ type: 'PRICE_AT_OR_BELOW', params: { price: 100 } }, flat).state).toBe('MET')
    expect(evaluateCondition({ type: 'PRICE_AT_OR_ABOVE', params: { price: 110 } }, flat)).toMatchObject({ state: 'NOT_MET', distancePct: 10 })
    expect(evaluateCondition({ type: 'PRICE_AT_OR_ABOVE', params: { price: 90 } }, flat)).toMatchObject({ state: 'MET', distancePct: -10 })
    expect(evaluateCondition({ type: 'PRICE_AT_OR_BELOW', params: { price: null } }, flat).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'PRICE_AT_OR_ABOVE', params: { price: '0' } }, flat).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'PRICE_AT_OR_BELOW', params: { price: 1 } }, market([])).state).toBe('UNKNOWN')
  })

  it('WATCH-09: drop ≥ X% from the 52-week high, or from the high since the plan was added', () => {
    // high 200 a year ago (inside 52W), 120 within the last 30 days, today 100
    const b = bars(400, (i) => (i === 300 ? 200 : i === 10 ? 120 : 100))
    const m = market(b)
    const w52 = evaluateCondition({ type: 'DROP_FROM_HIGH', params: { pct: 10, window: '52W' } }, m)
    expect(w52).toMatchObject({ state: 'MET', currentValue: '−50% · high $200.00' })
    const since = evaluateCondition({ type: 'DROP_FROM_HIGH', params: { pct: 20, window: 'SINCE_ADDED' } }, m)
    // 100 vs 120 = −16.7 %, needs −20 % (= 96) → 4 % more
    expect(since).toMatchObject({ state: 'NOT_MET', distancePct: 4 })
    // BR-W1: less than a year of history → UNKNOWN for the 52-week window
    expect(evaluateCondition({ type: 'DROP_FROM_HIGH', params: { pct: 10 } }, market(bars(100, () => 100))).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'DROP_FROM_HIGH', params: { pct: 0 } }, m).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'DROP_FROM_HIGH', params: { pct: 10, window: 'SINCE_ADDED' } }, market(b, { addedOn: addDays(TODAY, 5) })).state).toBe('UNKNOWN')
  })

  it('WATCH-09: change ≤ −X% (or ≥ +X%) over N days', () => {
    const b = bars(60, (i) => (i >= 20 ? 100 : 90))
    expect(evaluateCondition({ type: 'CHANGE_OVER_DAYS', params: { pct: -8, days: 20 } }, market(b))).toMatchObject({ state: 'MET', currentValue: '−10% / 20d' })
    expect(evaluateCondition({ type: 'CHANGE_OVER_DAYS', params: { pct: -15, days: 20 } }, market(b))).toMatchObject({ state: 'NOT_MET', distancePct: 5.56 })
    expect(evaluateCondition({ type: 'CHANGE_OVER_DAYS', params: { pct: 5, days: 20 } }, market(b))).toMatchObject({ state: 'NOT_MET' })
    const up = bars(60, (i) => (i >= 20 ? 100 : 110))
    expect(evaluateCondition({ type: 'CHANGE_OVER_DAYS', params: { pct: 5, days: 20 } }, market(up))).toMatchObject({ state: 'MET', currentValue: '+10% / 20d' })
    expect(evaluateCondition({ type: 'CHANGE_OVER_DAYS', params: { pct: -5, days: 90 } }, market(b)).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'CHANGE_OVER_DAYS', params: { pct: 0, days: 20 } }, market(b)).state).toBe('UNKNOWN')
  })

  it('WATCH-09 / BR-W1: below / above the N-day SMA; UNKNOWN with fewer than N closes', () => {
    const b = bars(250, (i) => (i === 0 ? 90 : 100))
    expect(evaluateCondition({ type: 'BELOW_SMA', params: { days: 200 } }, market(b))).toMatchObject({ state: 'MET' })
    expect(evaluateCondition({ type: 'ABOVE_SMA', params: { days: 50 } }, market(b))).toMatchObject({ state: 'NOT_MET' })
    expect(evaluateCondition({ type: 'BELOW_SMA', params: { days: 200 } }, market(bars(150, () => 100))).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'BELOW_SMA', params: { days: 1 } }, market(b)).state).toBe('UNKNOWN')
  })

  it('WATCH-09: RSI(14) below X with the distance in % of the threshold', () => {
    const b: Bar[] = WILDER.map((close, i) => ({ date: addDays(TODAY, i - WILDER.length + 1), close }))
    expect(evaluateCondition({ type: 'RSI_BELOW', params: { value: 40, period: 14 } }, market(b))).toMatchObject({ state: 'MET', currentValue: 'RSI 37.8' })
    const r = evaluateCondition({ type: 'RSI_BELOW', params: { value: 30 } }, market(b))
    expect(r.state).toBe('NOT_MET')
    expect(r.distancePct).toBeCloseTo(25.9, 0)
    expect(evaluateCondition({ type: 'RSI_BELOW', params: { value: 30 } }, market(b.slice(0, 10))).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'RSI_BELOW', params: { value: 0 } }, market(b)).state).toBe('UNKNOWN')
  })

  it('BR-W3: trailing 12-month dividend yield ≥ X% — UNKNOWN without any dividend data', () => {
    const divs = [
      { xdDate: addDays(TODAY, -100), amount: 2 },
      { xdDate: addDays(TODAY, -280), amount: 2 },
    ]
    expect(evaluateCondition({ type: 'DIVIDEND_YIELD_AT_LEAST', params: { pct: 3 } }, market(bars(5, () => 100), { dividends: divs }))).toMatchObject({
      state: 'MET',
      currentValue: '4%',
    })
    // 5 % needs the price at 80 → 20 % to go
    expect(evaluateCondition({ type: 'DIVIDEND_YIELD_AT_LEAST', params: { pct: 5 } }, market(bars(5, () => 100), { dividends: divs }))).toMatchObject({
      state: 'NOT_MET',
      distancePct: 20,
    })
    expect(evaluateCondition({ type: 'DIVIDEND_YIELD_AT_LEAST', params: { pct: 3 } }, flat).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'DIVIDEND_YIELD_AT_LEAST', params: { pct: 3 } }, market(bars(5, () => 100), { hasDividendData: true }))).toMatchObject({
      state: 'NOT_MET',
      distancePct: null,
    })
    expect(evaluateCondition({ type: 'DIVIDEND_YIELD_AT_LEAST', params: { pct: 0 } }, flat).state).toBe('UNKNOWN')
  })

  it('WATCH-09: XD within N days and "after a date"', () => {
    const m = market(bars(5, () => 100), { dividends: [{ xdDate: addDays(TODAY, 10), amount: 1 }] })
    expect(evaluateCondition({ type: 'XD_WITHIN_DAYS', params: { days: 14 } }, m)).toMatchObject({ state: 'MET', currentValue: `XD ${addDays(TODAY, 10)}` })
    expect(evaluateCondition({ type: 'XD_WITHIN_DAYS', params: { days: 7 } }, m).state).toBe('NOT_MET')
    expect(evaluateCondition({ type: 'XD_WITHIN_DAYS', params: { days: 7 } }, flat).state).toBe('NOT_MET')
    expect(evaluateCondition({ type: 'XD_WITHIN_DAYS', params: {} }, flat).state).toBe('UNKNOWN')
    expect(evaluateCondition({ type: 'DATE_ON_OR_AFTER', params: { date: TODAY } }, flat).state).toBe('MET')
    expect(evaluateCondition({ type: 'DATE_ON_OR_AFTER', params: { date: addDays(TODAY, 1) } }, flat).state).toBe('NOT_MET')
    expect(evaluateCondition({ type: 'DATE_ON_OR_AFTER', params: {} }, flat).state).toBe('UNKNOWN')
  })

  it('WATCH-10 / WATCH-11: AI verdicts older than 10 days are UNKNOWN; MANUAL is the user tick', () => {
    const ai = { type: 'AI_CHECK' as const, params: { text: 'P/E ต่ำกว่า 35' }, state: 'MET' as const, currentValue: 'P/E 31' }
    expect(evaluateCondition({ ...ai, evaluatedOn: addDays(TODAY, -10) }, flat)).toEqual({ state: 'MET', currentValue: 'P/E 31', distancePct: null })
    expect(evaluateCondition({ ...ai, evaluatedOn: addDays(TODAY, -11) }, flat).state).toBe('UNKNOWN')
    expect(evaluateCondition({ ...ai, evaluatedOn: null }, flat).state).toBe('UNKNOWN')
    expect(evaluateCondition({ ...ai, state: 'NOT_MET', evaluatedOn: TODAY }, flat).state).toBe('NOT_MET')
    expect(evaluateCondition({ type: 'MANUAL', params: { text: 'โบนัสเข้าแล้ว' }, state: 'MET' }, flat).state).toBe('MET')
    expect(evaluateCondition({ type: 'MANUAL', params: { text: 'x' }, state: 'UNKNOWN' }, flat).state).toBe('NOT_MET')
  })
})

describe('WATCH-08 / BR-W1 / WATCH-12 / WATCH-15 evaluatePlan', () => {
  it('BR-W1: ALL needs every condition MET (UNKNOWN does not count); ANY needs one MET', () => {
    expect(combine(['MET', 'MET'], 'ALL')).toBe(true)
    expect(combine(['MET', 'UNKNOWN'], 'ALL')).toBe(false)
    expect(combine(['NOT_MET', 'MET'], 'ANY')).toBe(true)
    expect(combine(['UNKNOWN', 'NOT_MET'], 'ANY')).toBe(false)
    expect(combine([], 'ANY')).toBe(false)
    const all = evaluatePlan({ match: 'ALL', conditions: [cond('a', 'MET'), cond('b', 'UNKNOWN')], tranches: [] })
    expect(all).toMatchObject({ ready: false, metConditionIds: ['a'], readyPct: 0 })
    const any = evaluatePlan({ match: 'ANY', conditions: [cond('a', 'NOT_MET', 10), cond('b', 'MET')], tranches: [] })
    expect(any).toMatchObject({ ready: true, readyPct: 100, planConditionIds: ['a', 'b'] })
    expect(evaluatePlan({ match: 'ALL', conditions: [], tranches: [] }).ready).toBe(false)
    // disabled conditions are ignored
    expect(evaluatePlan({ match: 'ALL', conditions: [cond('a', 'MET'), { ...cond('b', 'NOT_MET'), enabled: false }], tranches: [] }).ready).toBe(true)
  })

  it('WATCH-12: "ใกล้ถึง" when every computable condition is met or within 3 %', () => {
    expect(evaluatePlan({ match: 'ALL', conditions: [cond('a', 'MET'), cond('b', 'NOT_MET', 2.5)], tranches: [] }).near).toBe(true)
    expect(evaluatePlan({ match: 'ALL', conditions: [cond('a', 'NOT_MET', 2.5), cond('b', 'NOT_MET', 4)], tranches: [] }).near).toBe(false)
    // UNKNOWN / AI / manual conditions are not "computable" and do not block the badge
    expect(
      evaluatePlan({ match: 'ALL', conditions: [cond('a', 'NOT_MET', 1), cond('b', 'UNKNOWN'), cond('c', 'NOT_MET', null, 'AI_CHECK')], tranches: [] }).near,
    ).toBe(true)
    // a computable condition without a distance (date) blocks it
    expect(evaluatePlan({ match: 'ALL', conditions: [cond('a', 'NOT_MET', 1), cond('d', 'NOT_MET', null, 'DATE_ON_OR_AFTER')], tranches: [] }).near).toBe(false)
    expect(evaluatePlan({ match: 'ANY', conditions: [cond('a', 'NOT_MET', 2), cond('b', 'NOT_MET', 30)], tranches: [] }).near).toBe(true)
    expect(evaluatePlan({ match: 'ALL', conditions: [cond('a', 'UNKNOWN')], tranches: [] }).near).toBe(false)
    expect(evaluatePlan({ match: 'ALL', conditions: [cond('a', 'MET')], tranches: [] }).near).toBe(false)
  })

  it('WATCH-15: tranches with their own conditions, bought tranches never ready again', () => {
    const conditions = [cond('plan', 'MET'), cond('t1', 'MET'), cond('t2', 'NOT_MET', 2), cond('t3', 'NOT_MET', 9)]
    const tranches = [
      { id: 'A', label: 'ไม้ 1', pct: 40, conditionIds: ['t1'] },
      { id: 'B', label: 'ไม้ 2', pct: 30, conditionIds: ['t2'] },
      { id: 'C', label: 'ไม้ 3', pct: 30, conditionIds: ['t3'] },
    ]
    const e = evaluatePlan({ match: 'ALL', conditions, tranches })
    expect(e).toMatchObject({ ready: true, readyTrancheIds: ['A'], readyPct: 40, planConditionIds: ['plan'], allBought: false })
    const afterFirst = evaluatePlan({ match: 'ALL', conditions, tranches: [{ ...tranches[0]!, boughtAt: '2026-06-01' }, tranches[1]!, tranches[2]!] })
    expect(afterFirst).toMatchObject({ ready: false, near: true, readyTrancheIds: [] })
    expect(afterFirst.tranches.map((t) => [t.id, t.bought, t.ready])).toEqual([
      ['A', true, false],
      ['B', false, false],
      ['C', false, false],
    ])
    // plan conditions fail → no tranche is ready even when its own condition is met
    expect(evaluatePlan({ match: 'ALL', conditions: [cond('plan', 'NOT_MET', 50), cond('t1', 'MET')], tranches: [tranches[0]!] }).ready).toBe(false)
    // tranches without own conditions follow the plan conditions
    const split = evaluatePlan({
      match: 'ANY',
      conditions: [cond('x', 'MET'), cond('y', 'NOT_MET', 3)],
      tranches: [
        { id: 'A', label: '1', pct: 50, conditionIds: [] },
        { id: 'B', label: '2', pct: 50, conditionIds: ['y'] },
      ],
    })
    expect(split).toMatchObject({ readyTrancheIds: ['A'], readyPct: 50 })
    const done = evaluatePlan({ match: 'ALL', conditions, tranches: tranches.map((t) => ({ ...t, boughtAt: '2026-06-01' })) })
    expect(done).toMatchObject({ allBought: true, ready: false, near: false })
    // no conditions at all → never ready / near
    expect(evaluatePlan({ match: 'ALL', conditions: [], tranches: [{ id: 'A', label: '1', pct: 100, conditionIds: [] }] })).toMatchObject({ ready: false, near: false })
  })

  it('WATCH-15: tranche shares must add up to 100 %', () => {
    expect(tranchesValid([])).toBe(true)
    expect(tranchesValid([{ pct: 40 }, { pct: 30 }, { pct: 30 }])).toBe(true)
    expect(tranchesValid([{ pct: 50 }, { pct: 40 }])).toBe(false)
    expect(tranchesValid([{ pct: 100 }, { pct: 0 }])).toBe(false)
  })
})

describe('WATCH-08 / WATCH-16 sentences and templates', () => {
  it('WATCH-08: every condition reads as a sentence in Thai and English', () => {
    const p = (type: (typeof CONDITION_TYPES)[number], params: Record<string, number | string | null>) => describeBoth({ type, params }, 'USD')
    expect(p('PRICE_AT_OR_BELOW', { price: 160 })).toEqual({ th: 'ราคา ≤ $160.00', en: 'price ≤ $160.00' })
    expect(p('PRICE_AT_OR_ABOVE', { price: 1250 }).th).toBe('ราคา ≥ $1,250 (ทะลุขึ้นไป)')
    expect(p('DROP_FROM_HIGH', { pct: 10, window: '52W' }).th).toBe('ลดลง ≥ 10% จากจุดสูงสุด 52 สัปดาห์')
    expect(p('DROP_FROM_HIGH', { pct: 7.5, window: 'SINCE_ADDED' }).en).toBe('down ≥ 7.5% from the high since the plan started')
    expect(p('CHANGE_OVER_DAYS', { pct: -8, days: 20 }).th).toBe('ราคาลง ≥ 8% ใน 20 วัน')
    expect(p('CHANGE_OVER_DAYS', { pct: 5, days: 10 }).en).toBe('rises ≥ 5% within 10 days')
    expect(p('BELOW_SMA', { days: 200 }).th).toBe('ราคาต่ำกว่าเส้นค่าเฉลี่ย 200 วัน')
    expect(p('ABOVE_SMA', { days: 50 }).en).toBe('price above the 50-day average')
    expect(p('RSI_BELOW', { value: 30 }).th).toBe('RSI(14) ต่ำกว่า 30')
    expect(p('DIVIDEND_YIELD_AT_LEAST', { pct: 5 }).th).toBe('อัตราปันผลย้อนหลัง 12 เดือน ≥ 5%')
    expect(p('XD_WITHIN_DAYS', { days: 14 }).en).toBe('goes ex-dividend within 14 days')
    expect(p('DATE_ON_OR_AFTER', { date: '2026-12-06' })).toEqual({ th: 'ตั้งแต่วันที่ 6 ธ.ค. 2026', en: 'on or after 6 Dec 2026' })
    expect(p('AI_CHECK', { text: 'P/E ต่ำกว่า 25' }).th).toBe('P/E ต่ำกว่า 25')
    expect(p('MANUAL', { text: '' }).en).toBe('(no text yet)')
    expect(describeCondition({ type: 'PRICE_AT_OR_BELOW', params: { price: 34.5 } }, 'THB', 'th')).toBe('ราคา ≤ ฿34.50')
  })

  it('WATCH-08: the plan sentence joins conditions with และ / หรือ', () => {
    const cs: { type: (typeof CONDITION_TYPES)[number]; params: Record<string, number> }[] = [
      { type: 'PRICE_AT_OR_BELOW', params: { price: 160 } },
      { type: 'RSI_BELOW', params: { value: 30 } },
    ]
    expect(describePlan(cs, 'ALL', 'USD', 'th')).toBe('ซื้อเมื่อ ราคา ≤ $160.00 และ RSI(14) ต่ำกว่า 30')
    expect(describePlan(cs, 'ANY', 'USD', 'en')).toBe('Buy when price ≤ $160.00 or RSI(14) below 30')
    expect(describePlan([], 'ANY', 'USD', 'th')).toBe('ยังไม่มีเงื่อนไข')
  })

  it('WATCH-16: templates explain the indicator and give params; defaults exist for every type', () => {
    expect(BUY_TEMPLATES.map((t) => t.key)).toEqual(['DIP_10', 'BELOW_SMA200', 'YIELD_5', 'TARGET', 'RSI_30'])
    for (const t of BUY_TEMPLATES) {
      expect(t.explain.th.length).toBeGreaterThan(20)
      expect(t.explain.en.length).toBeGreaterThan(20)
    }
    expect(BUY_TEMPLATES.find((t) => t.key === 'TARGET')!.params(200)).toEqual({ price: 190 })
    expect(BUY_TEMPLATES.find((t) => t.key === 'TARGET')!.params(null)).toEqual({ price: null })
    for (const type of CONDITION_TYPES) expect(defaultParams(type, 100, TODAY)).toBeTypeOf('object')
    expect(defaultParams('PRICE_AT_OR_ABOVE', 100, TODAY)).toEqual({ price: 105 })
    expect(defaultParams('PRICE_AT_OR_BELOW', null, TODAY)).toEqual({ price: null })
    expect(defaultParams('DATE_ON_OR_AFTER', null, TODAY)).toEqual({ date: addDays(TODAY, 30) })
    expect(isComputed('RSI_BELOW')).toBe(true)
    expect(isComputed('AI_CHECK')).toBe(false)
  })

  it('formats prices and dates without locale data', () => {
    expect(fmtPrice(171.2, 'USD')).toBe('$171.20')
    expect(fmtPrice(-12345.6, 'THB')).toBe('฿−12,346')
    expect(fmtDate('2026-01-05', 'en')).toBe('5 Jan 2026')
    expect(fmtDate('bad', 'th')).toBe('bad')
  })
})
