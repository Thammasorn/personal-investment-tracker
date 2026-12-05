/**
 * Conditional buy plans — "แผนซื้อ" (WATCH-07…16, BR-W1…W4). Pure — no IO.
 *
 * A plan has conditions combined with ALL / ANY; each condition evaluates to MET / NOT_MET /
 * UNKNOWN from the stored daily closes and dividends (WATCH-09), from Claude's verdict
 * (AI_CHECK, WATCH-10 — older than 10 days = UNKNOWN) or from the user's tick (MANUAL, WATCH-11).
 *
 *   BR-W1  not enough data (e.g. < 200 closes for SMA 200) → UNKNOWN; ALL needs every condition
 *          MET (UNKNOWN does not count), ANY needs at least one MET
 *   BR-W2  latest stored close; RSI = Wilder 14 days; moving averages = SMA of closes
 *   BR-W3  dividend yield = Σ dividends per unit with XD in the last 365 days ÷ latest close
 *
 * Indicators work on price ratios, so plain numbers are used here (like `./health`); money
 * amounts (planned THB, units) are computed with Decimal in the service.
 *
 * `distancePct` = how far the price (or indicator) still has to move, in % of the current
 * value; ≤ 0 means the threshold is reached. A plan is "ใกล้ถึง" (WATCH-12) when every
 * computable condition is met or within NEAR_PCT.
 */
import type { BuyConditionState, BuyConditionType, BuyTranche } from '@/db/schema/core'
import { addDays, diffDays, type ISODate } from './dates'

export type { BuyConditionState, BuyConditionType, BuyTranche }
export type Locale = 'th' | 'en'
export type LText = { th: string; en: string }
export type MatchMode = 'ALL' | 'ANY'
export type ConditionParams = Record<string, number | string | boolean | null>

/** Same list as `BUY_CONDITION_TYPES` in the schema (kept here so client code does not import the DB schema). */
export const CONDITION_TYPES = [
  'PRICE_AT_OR_BELOW',
  'PRICE_AT_OR_ABOVE',
  'DROP_FROM_HIGH',
  'CHANGE_OVER_DAYS',
  'BELOW_SMA',
  'ABOVE_SMA',
  'RSI_BELOW',
  'DIVIDEND_YIELD_AT_LEAST',
  'XD_WITHIN_DAYS',
  'DATE_ON_OR_AFTER',
  'AI_CHECK',
  'MANUAL',
] as const satisfies readonly BuyConditionType[]

/** WATCH-12 "ใกล้ถึง" band */
export const NEAR_PCT = 3
/** WATCH-10: an AI verdict older than this is "ไม่ทราบ" */
export const AI_MAX_AGE_DAYS = 10
/** default cooldown between two alerts of the same plan (WATCH-14) */
export const DEFAULT_COOLDOWN_DAYS = 7
/** sector share of a portfolio above which a buy gets a concentration warning (WATCH-13) */
export const MAX_SECTOR_WEIGHT_PCT = 40

/** computed every day from stored prices / dividends (WATCH-09) */
export const isComputed = (type: BuyConditionType) => type !== 'AI_CHECK' && type !== 'MANUAL'

/* ───────────────────────────── formatting (neutral strings, no Intl locale data needed) ───────────────────────────── */

const r2 = (n: number) => Math.round(n * 100) / 100
const r1 = (n: number) => Math.round(n * 10) / 10

function num(n: number, dp: number): string {
  const fixed = Math.abs(n).toFixed(dp)
  const [int, frac] = fixed.split('.')
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${n < 0 ? '−' : ''}${grouped}${frac ? `.${frac}` : ''}`
}

/** "$171.20" / "฿34.50" */
export function fmtPrice(n: number, currency: string): string {
  const dp = Math.abs(n) >= 1000 ? 0 : 2
  return `${currency === 'USD' ? '$' : '฿'}${num(n, dp)}`
}
const fmtPct = (n: number, dp = 1) => `${num(n, dp).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}%`

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function fmtDate(d: string, locale: Locale): string {
  const [y, m, day] = d.split('-').map(Number)
  if (!y || !m || !day) return d
  return locale === 'th' ? `${day} ${TH_MONTHS[m - 1]} ${y + 543}` : `${day} ${EN_MONTHS[m - 1]} ${y}`
}

const n = (p: ConditionParams, k: string, fallback = NaN): number => {
  const v = p[k]
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(x) ? x : fallback
}
const s = (p: ConditionParams, k: string): string => (typeof p[k] === 'string' ? (p[k] as string) : '')

/* ───────────────────────────── WATCH-08 plain-language sentences ───────────────────────────── */

/** One condition as a sentence, e.g. "RSI(14) ต่ำกว่า 30". */
export function describeCondition(c: { type: BuyConditionType; params: ConditionParams }, currency: string, locale: Locale): string {
  const p = c.params
  const th = locale === 'th'
  switch (c.type) {
    case 'PRICE_AT_OR_BELOW':
      return th ? `ราคา ≤ ${fmtPrice(n(p, 'price', 0), currency)}` : `price ≤ ${fmtPrice(n(p, 'price', 0), currency)}`
    case 'PRICE_AT_OR_ABOVE':
      return th
        ? `ราคา ≥ ${fmtPrice(n(p, 'price', 0), currency)} (ทะลุขึ้นไป)`
        : `price ≥ ${fmtPrice(n(p, 'price', 0), currency)} (breakout)`
    case 'DROP_FROM_HIGH': {
      const pct = fmtPct(n(p, 'pct', 0))
      if (s(p, 'window') === 'SINCE_ADDED') return th ? `ลดลง ≥ ${pct} จากจุดสูงสุดตั้งแต่เริ่มแผน` : `down ≥ ${pct} from the high since the plan started`
      return th ? `ลดลง ≥ ${pct} จากจุดสูงสุด 52 สัปดาห์` : `down ≥ ${pct} from the 52-week high`
    }
    case 'CHANGE_OVER_DAYS': {
      const pct = n(p, 'pct', 0)
      const days = n(p, 'days', 0)
      if (pct < 0) return th ? `ราคาลง ≥ ${fmtPct(-pct)} ใน ${days} วัน` : `falls ≥ ${fmtPct(-pct)} within ${days} days`
      return th ? `ราคาขึ้น ≥ ${fmtPct(pct)} ใน ${days} วัน` : `rises ≥ ${fmtPct(pct)} within ${days} days`
    }
    case 'BELOW_SMA':
      return th ? `ราคาต่ำกว่าเส้นค่าเฉลี่ย ${n(p, 'days', 0)} วัน` : `price below the ${n(p, 'days', 0)}-day average`
    case 'ABOVE_SMA':
      return th ? `ราคาสูงกว่าเส้นค่าเฉลี่ย ${n(p, 'days', 0)} วัน` : `price above the ${n(p, 'days', 0)}-day average`
    case 'RSI_BELOW': {
      const period = n(p, 'period', 14)
      return th ? `RSI(${period}) ต่ำกว่า ${n(p, 'value', 0)}` : `RSI(${period}) below ${n(p, 'value', 0)}`
    }
    case 'DIVIDEND_YIELD_AT_LEAST':
      return th ? `อัตราปันผลย้อนหลัง 12 เดือน ≥ ${fmtPct(n(p, 'pct', 0))}` : `trailing 12-month dividend yield ≥ ${fmtPct(n(p, 'pct', 0))}`
    case 'XD_WITHIN_DAYS':
      return th ? `มีวัน XD ภายใน ${n(p, 'days', 0)} วัน` : `goes ex-dividend within ${n(p, 'days', 0)} days`
    case 'DATE_ON_OR_AFTER':
      return th ? `ตั้งแต่วันที่ ${fmtDate(s(p, 'date'), 'th')}` : `on or after ${fmtDate(s(p, 'date'), 'en')}`
    case 'AI_CHECK':
    case 'MANUAL':
      return s(p, 'text') || (th ? '(ยังไม่ได้เขียนเงื่อนไข)' : '(no text yet)')
  }
}

/** The whole plan as one sentence: "ซื้อเมื่อ ราคา ≤ $160 และ RSI(14) ต่ำกว่า 30". */
export function describePlan(conditions: { type: BuyConditionType; params: ConditionParams }[], match: MatchMode, currency: string, locale: Locale): string {
  if (conditions.length === 0) return locale === 'th' ? 'ยังไม่มีเงื่อนไข' : 'No conditions yet'
  const joiner = locale === 'th' ? (match === 'ALL' ? ' และ ' : ' หรือ ') : match === 'ALL' ? ' and ' : ' or '
  return `${locale === 'th' ? 'ซื้อเมื่อ' : 'Buy when'} ${conditions.map((c) => describeCondition(c, currency, locale)).join(joiner)}`
}

export const describeBoth = (c: { type: BuyConditionType; params: ConditionParams }, currency: string): LText => ({
  th: describeCondition(c, currency, 'th'),
  en: describeCondition(c, currency, 'en'),
})

/* ───────────────────────────── WATCH-16 templates ───────────────────────────── */

export type BuyTemplate = {
  key: string
  type: BuyConditionType
  label: LText
  /** one line in plain language: what the indicator is */
  explain: LText
  params: (lastPrice: number | null) => ConditionParams
}

export const BUY_TEMPLATES: BuyTemplate[] = [
  {
    key: 'DIP_10',
    type: 'DROP_FROM_HIGH',
    label: { th: 'ย่อ 10% จากจุดสูงสุด', en: '10% below the high' },
    explain: {
      th: 'จุดสูงสุด 52 สัปดาห์ = ราคาปิดสูงสุดในรอบ 1 ปี — ซื้อเมื่อราคาลงมาจากตรงนั้นอย่างน้อย 10%',
      en: 'The 52-week high is the highest close of the past year — buy once the price is at least 10% below it',
    },
    params: () => ({ pct: 10, window: '52W' }),
  },
  {
    key: 'BELOW_SMA200',
    type: 'BELOW_SMA',
    label: { th: 'ต่ำกว่าเส้น 200 วัน', en: 'Below the 200-day line' },
    explain: {
      th: 'เส้นค่าเฉลี่ย 200 วัน (SMA) = ราคาปิดเฉลี่ย 200 วันทำการล่าสุด ใช้ดูแนวโน้มระยะยาว — ราคาต่ำกว่าเส้นนี้คือช่วงที่ตลาดให้ราคาถูกกว่าปกติ',
      en: 'The 200-day moving average (SMA) is the average close of the last 200 trading days — trading below it means cheaper than its long-term trend',
    },
    params: () => ({ days: 200 }),
  },
  {
    key: 'YIELD_5',
    type: 'DIVIDEND_YIELD_AT_LEAST',
    label: { th: 'ปันผล ≥ 5%', en: 'Yield ≥ 5%' },
    explain: {
      th: 'อัตราปันผล = เงินปันผลต่อหุ้นที่ขึ้น XD ใน 12 เดือนล่าสุด ÷ ราคาปัจจุบัน (ก่อนหักภาษี) — ราคายิ่งลง อัตราปันผลยิ่งสูง',
      en: 'Dividend yield = dividends per share with XD in the last 12 months ÷ current price (before tax) — the lower the price, the higher the yield',
    },
    params: () => ({ pct: 5 }),
  },
  {
    key: 'TARGET',
    type: 'PRICE_AT_OR_BELOW',
    label: { th: 'ราคาเป้าหมาย', en: 'Target price' },
    explain: {
      th: 'ซื้อเมื่อราคาลงมาถึงราคาที่คุณคิดว่าคุ้ม (ตั้งต้นให้ที่ 5% ต่ำกว่าราคาล่าสุด แก้ได้)',
      en: 'Buy when the price reaches the level you think is fair (starts 5% below the last price — edit it)',
    },
    params: (last) => ({ price: last ? r2(last * 0.95) : null }),
  },
  {
    key: 'RSI_30',
    type: 'RSI_BELOW',
    label: { th: 'RSI ต่ำกว่า 30 (ขายมากเกินไป)', en: 'RSI below 30 (oversold)' },
    explain: {
      th: 'RSI วัดแรงซื้อเทียบแรงขายใน 14 วัน (0–100) — ต่ำกว่า 30 แปลว่าโดนขายหนักจนอาจเด้งกลับ แต่ไม่ได้รับประกัน',
      en: 'RSI compares buying and selling pressure over 14 days (0–100) — below 30 means heavily sold and may bounce, with no guarantee',
    },
    params: () => ({ value: 30, period: 14 }),
  },
]

/** Sensible starting params when the user picks a condition type in the builder. */
export function defaultParams(type: BuyConditionType, lastPrice: number | null, today: ISODate): ConditionParams {
  switch (type) {
    case 'PRICE_AT_OR_BELOW':
      return { price: lastPrice ? r2(lastPrice * 0.95) : null }
    case 'PRICE_AT_OR_ABOVE':
      return { price: lastPrice ? r2(lastPrice * 1.05) : null }
    case 'DROP_FROM_HIGH':
      return { pct: 10, window: '52W' }
    case 'CHANGE_OVER_DAYS':
      return { pct: -8, days: 20 }
    case 'BELOW_SMA':
      return { days: 200 }
    case 'ABOVE_SMA':
      return { days: 50 }
    case 'RSI_BELOW':
      return { value: 30, period: 14 }
    case 'DIVIDEND_YIELD_AT_LEAST':
      return { pct: 4 }
    case 'XD_WITHIN_DAYS':
      return { days: 14 }
    case 'DATE_ON_OR_AFTER':
      return { date: addDays(today, 30) }
    case 'AI_CHECK':
    case 'MANUAL':
      return { text: '' }
  }
}

/* ───────────────────────────── indicators (BR-W2 / BR-W3) ───────────────────────────── */

export type Bar = { date: ISODate; close: number }
export type DividendPoint = { xdDate: ISODate; amount: number }

/** Simple moving average of the last `days` closes; null with fewer closes (BR-W1). */
export function sma(closes: number[], days: number): number | null {
  if (!(days >= 1) || closes.length < days) return null
  let total = 0
  for (let i = closes.length - days; i < closes.length; i++) total += closes[i]!
  return total / days
}

/**
 * Wilder RSI: the first average gain / loss is the simple mean of the first `period` changes,
 * then avg = (prev × (period − 1) + current) ÷ period. Needs period + 1 closes.
 */
export function rsiWilder(closes: number[], period = 14): number | null {
  if (!(period >= 2) || closes.length < period + 1) return null
  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i++) {
    const d = closes[i]! - closes[i - 1]!
    if (d > 0) gain += d
    else loss -= d
  }
  let avgGain = gain / period
  let avgLoss = loss / period
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100
  return 100 - 100 / (1 + avgGain / avgLoss)
}

/** Highest close on or after `from`; null when no bar falls in the window. */
export function highSince(bars: Bar[], from: ISODate): number | null {
  let hi: number | null = null
  for (const b of bars) if (b.date >= from && (hi === null || b.close > hi)) hi = b.close
  return hi
}

/** Close on or before `date` (bars ascending). */
export function closeOnOrBefore(bars: Bar[], date: ISODate): Bar | null {
  let found: Bar | null = null
  for (const b of bars) {
    if (b.date > date) break
    found = b
  }
  return found
}

/** BR-W3: Σ dividends per unit with XD in (today − 365, today] ÷ last close, %. */
export function trailingYield(dividends: DividendPoint[], today: ISODate, lastPrice: number): { ttm: number; yieldPct: number } {
  const from = addDays(today, -365)
  const ttm = dividends.filter((d) => d.xdDate > from && d.xdDate <= today).reduce((a, d) => a + d.amount, 0)
  return { ttm, yieldPct: lastPrice > 0 ? (ttm / lastPrice) * 100 : 0 }
}

/** First XD date on or after today. */
export function nextXd(dividends: DividendPoint[], today: ISODate): DividendPoint | null {
  return [...dividends].filter((d) => d.xdDate >= today).sort((a, b) => a.xdDate.localeCompare(b.xdDate))[0] ?? null
}

/* ───────────────────────────── evaluation ───────────────────────────── */

export type MarketData = {
  today: ISODate
  /** ascending closes up to today (≈ 400 days is enough for every indicator) */
  bars: Bar[]
  /** dividends per unit by XD date — past and already announced */
  dividends: DividendPoint[]
  /** true when the instrument has any dividend on record (otherwise the yield is UNKNOWN) */
  hasDividendData?: boolean
  /** day the plan was created (DROP_FROM_HIGH window SINCE_ADDED) */
  addedOn: ISODate
  currency: string
}

export type ConditionInput = {
  type: BuyConditionType
  params: ConditionParams
  /** AI_CHECK / MANUAL: the stored verdict / tick */
  state?: BuyConditionState | null
  /** AI_CHECK: day (Bangkok) of the stored verdict */
  evaluatedOn?: ISODate | null
  currentValue?: string | null
}

export type ConditionResult = { state: BuyConditionState; currentValue: string | null; distancePct: number | null }

const UNKNOWN = (currentValue: string | null = null): ConditionResult => ({ state: 'UNKNOWN', currentValue, distancePct: null })
const result = (met: boolean, currentValue: string | null, distancePct: number | null): ConditionResult => ({
  state: met ? 'MET' : 'NOT_MET',
  currentValue,
  distancePct: distancePct === null || !Number.isFinite(distancePct) ? null : r2(distancePct),
})
/** % the price still has to fall to reach `target` (≤ 0 = reached) */
const toFall = (last: number, target: number) => ((last - target) / last) * 100
/** % the price still has to rise to reach `target` (≤ 0 = reached) */
const toRise = (last: number, target: number) => ((target - last) / last) * 100

/** WATCH-09…12: evaluates one condition against the stored market data. */
export function evaluateCondition(c: ConditionInput, m: MarketData, opts: { aiMaxAgeDays?: number } = {}): ConditionResult {
  const p = c.params
  if (c.type === 'MANUAL') return { state: c.state === 'MET' ? 'MET' : 'NOT_MET', currentValue: null, distancePct: null }
  if (c.type === 'AI_CHECK') {
    const maxAge = opts.aiMaxAgeDays ?? AI_MAX_AGE_DAYS
    if (!c.evaluatedOn || !c.state || c.state === 'UNKNOWN') return UNKNOWN(c.currentValue ?? null)
    if (diffDays(c.evaluatedOn, m.today) > maxAge) return UNKNOWN(c.currentValue ?? null)
    return { state: c.state, currentValue: c.currentValue ?? null, distancePct: null }
  }
  if (c.type === 'DATE_ON_OR_AFTER') {
    const date = s(p, 'date')
    if (!date) return UNKNOWN()
    return result(m.today >= date, m.today, null)
  }
  if (c.type === 'XD_WITHIN_DAYS') {
    const days = n(p, 'days')
    if (!(days >= 0)) return UNKNOWN()
    const next = nextXd(m.dividends, m.today)
    if (!next) return result(false, null, null)
    return result(diffDays(m.today, next.xdDate) <= days, `XD ${next.xdDate}`, null)
  }

  const last = m.bars.at(-1)
  if (!last || !(last.close > 0)) return UNKNOWN()
  const price = last.close
  const cur = fmtPrice(price, m.currency)

  switch (c.type) {
    case 'PRICE_AT_OR_BELOW': {
      const target = n(p, 'price')
      if (!(target > 0)) return UNKNOWN(cur)
      return result(price <= target, cur, toFall(price, target))
    }
    case 'PRICE_AT_OR_ABOVE': {
      const target = n(p, 'price')
      if (!(target > 0)) return UNKNOWN(cur)
      return result(price >= target, cur, toRise(price, target))
    }
    case 'DROP_FROM_HIGH': {
      const pct = n(p, 'pct')
      if (!(pct > 0 && pct < 100)) return UNKNOWN(cur)
      let from: ISODate
      if (s(p, 'window') === 'SINCE_ADDED') from = m.addedOn
      else {
        from = addDays(m.today, -365)
        // BR-W1: the history must actually cover the 52 weeks (a week of slack for holidays)
        if (!m.bars[0] || m.bars[0].date > addDays(from, 7)) return UNKNOWN(cur)
      }
      const high = highSince(m.bars, from)
      if (high === null || !(high > 0)) return UNKNOWN(cur)
      const drop = (1 - price / high) * 100
      return result(drop >= pct, `−${fmtPct(Math.max(0, drop))} · high ${fmtPrice(high, m.currency)}`, toFall(price, high * (1 - pct / 100)))
    }
    case 'CHANGE_OVER_DAYS': {
      const pct = n(p, 'pct')
      const days = n(p, 'days')
      if (!Number.isFinite(pct) || pct === 0 || !(days >= 1)) return UNKNOWN(cur)
      const base = closeOnOrBefore(m.bars, addDays(m.today, -days))
      if (!base || !(base.close > 0)) return UNKNOWN(cur)
      const change = (price / base.close - 1) * 100
      const target = base.close * (1 + pct / 100)
      const label = `${change > 0 ? '+' : ''}${fmtPct(change)} / ${days}d`
      return pct < 0 ? result(change <= pct, label, toFall(price, target)) : result(change >= pct, label, toRise(price, target))
    }
    case 'BELOW_SMA':
    case 'ABOVE_SMA': {
      const days = Math.round(n(p, 'days'))
      if (!(days >= 2)) return UNKNOWN(cur)
      const avg = sma(
        m.bars.map((b) => b.close),
        days,
      )
      if (avg === null) return UNKNOWN(cur)
      const label = `${cur} · SMA${days} ${fmtPrice(avg, m.currency)}`
      return c.type === 'BELOW_SMA' ? result(price < avg, label, toFall(price, avg)) : result(price > avg, label, toRise(price, avg))
    }
    case 'RSI_BELOW': {
      const value = n(p, 'value')
      const period = Math.round(n(p, 'period', 14))
      if (!(value > 0 && value < 100)) return UNKNOWN()
      const rsi = rsiWilder(
        m.bars.map((b) => b.close),
        period,
      )
      if (rsi === null) return UNKNOWN()
      return result(rsi < value, `RSI ${r1(rsi)}`, ((rsi - value) / value) * 100)
    }
    case 'DIVIDEND_YIELD_AT_LEAST': {
      const pct = n(p, 'pct')
      if (!(pct > 0)) return UNKNOWN(cur)
      if (m.hasDividendData === false || (m.hasDividendData === undefined && m.dividends.length === 0)) return UNKNOWN()
      const { ttm, yieldPct } = trailingYield(m.dividends, m.today, price)
      // price at which the trailing dividends give the wanted yield
      const atPrice = ttm > 0 ? ttm / (pct / 100) : null
      return result(yieldPct >= pct, fmtPct(yieldPct, 2), atPrice === null ? null : toFall(price, atPrice))
    }
  }
  return UNKNOWN()
}

/* ───────────────────────────── plan (ALL / ANY, tranches, near) ───────────────────────────── */

export type PlanCondition = { id: string; type: BuyConditionType; enabled: boolean; result: ConditionResult }

export type TrancheState = { id: string; label: string; pct: number; bought: boolean; ready: boolean; conditionIds: string[] }

export type PlanEvaluation = {
  /** at least one tranche (or the whole plan) can be bought now */
  ready: boolean
  /** WATCH-12 "ใกล้ถึง": not ready, but every computable condition that matters is met or within NEAR_PCT */
  near: boolean
  /** enabled conditions that apply to the plan as a whole (not owned by a tranche) */
  planConditionIds: string[]
  metConditionIds: string[]
  /** unbought tranches whose conditions are met now (empty for a plan without tranches) */
  readyTrancheIds: string[]
  tranches: TrancheState[]
  /** every tranche bought (false for a plan without tranches) */
  allBought: boolean
  /** share of the planned amount that is ready to buy now, % (100 without tranches) */
  readyPct: number
}

/** BR-W1: ALL → every condition MET (UNKNOWN does not count); ANY → at least one MET. */
export function combine(states: BuyConditionState[], match: MatchMode): boolean {
  if (states.length === 0) return false
  return match === 'ALL' ? states.every((x) => x === 'MET') : states.some((x) => x === 'MET')
}

function isNear(conds: PlanCondition[], match: MatchMode, nearPct: number): boolean {
  const computable = conds.filter((c) => isComputed(c.type) && c.result.state !== 'UNKNOWN')
  const close = (c: PlanCondition) => c.result.state === 'MET' || (c.result.distancePct !== null && c.result.distancePct <= nearPct)
  if (computable.length === 0) return false
  if (match === 'ANY') return computable.some((c) => c.result.state !== 'MET' && close(c))
  return computable.every(close) && computable.some((c) => c.result.state !== 'MET')
}

/**
 * WATCH-08 / 12 / 15. Conditions referenced by a tranche belong to that tranche; the rest apply
 * to the whole plan. A tranche is ready when the plan conditions hold (per ALL / ANY; none =
 * true) and all of its own conditions are MET; a tranche without own conditions needs plan
 * conditions. Without tranches the plan is ready when its conditions hold.
 */
export function evaluatePlan(
  input: { match: MatchMode; conditions: PlanCondition[]; tranches: BuyTranche[] },
  opts: { nearPct?: number } = {},
): PlanEvaluation {
  const nearPct = opts.nearPct ?? NEAR_PCT
  const enabled = input.conditions.filter((c) => c.enabled)
  const byId = new Map(enabled.map((c) => [c.id, c]))
  const owned = new Set(input.tranches.flatMap((t) => t.conditionIds))
  const planConds = enabled.filter((c) => !owned.has(c.id))
  const planOk = planConds.length ? combine(planConds.map((c) => c.result.state), input.match) : null
  const metConditionIds = enabled.filter((c) => c.result.state === 'MET').map((c) => c.id)

  if (input.tranches.length === 0) {
    const ready = planOk === true
    return {
      ready,
      near: !ready && isNear(planConds, input.match, nearPct),
      planConditionIds: planConds.map((c) => c.id),
      metConditionIds,
      readyTrancheIds: [],
      tranches: [],
      allBought: false,
      readyPct: ready ? 100 : 0,
    }
  }

  const tranches: TrancheState[] = input.tranches.map((t) => {
    const own = t.conditionIds.map((id) => byId.get(id)).filter((c): c is PlanCondition => !!c)
    const ownOk = own.length ? own.every((c) => c.result.state === 'MET') : null
    const ready = !t.boughtAt && (ownOk === null ? planOk === true : ownOk && planOk !== false)
    return { id: t.id, label: t.label, pct: t.pct, bought: !!t.boughtAt, ready, conditionIds: own.map((c) => c.id) }
  })
  const readyTranches = tranches.filter((t) => t.ready)
  const next = tranches.find((t) => !t.bought)
  const nextOwn = next ? next.conditionIds.map((id) => byId.get(id)).filter((c): c is PlanCondition => !!c) : []
  const ready = readyTranches.length > 0
  const planNear = planConds.length === 0 || planOk === true || isNear(planConds, input.match, nearPct)
  const ownNear = nextOwn.length === 0 || nextOwn.every((c) => c.result.state === 'MET') || isNear(nextOwn, 'ALL', nearPct)
  return {
    ready,
    near: !ready && !!next && (planConds.length > 0 || nextOwn.length > 0) && planNear && ownNear,
    planConditionIds: planConds.map((c) => c.id),
    metConditionIds,
    readyTrancheIds: readyTranches.map((t) => t.id),
    tranches,
    allBought: tranches.every((t) => t.bought),
    readyPct: r2(readyTranches.reduce((a, t) => a + t.pct, 0)),
  }
}

/** Tranche shares must add up to 100 % (± rounding). */
export function tranchesValid(tranches: { pct: number }[]): boolean {
  if (tranches.length === 0) return true
  if (tranches.some((t) => !(t.pct > 0))) return false
  return Math.abs(tranches.reduce((a, t) => a + t.pct, 0) - 100) < 0.01
}
