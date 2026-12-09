/**
 * Strategy lenses (IDEA-01 proposed) and the market-regime gauge (IDEA-04 proposed). Pure — no IO.
 *
 * A lens looks at ONE instrument the way one school of stock selection would — momentum, growth,
 * GARP, value, quality, Piotroski's F-Score, dividend, low volatility, CANSLIM — and answers with a
 * checklist of facts: each check carries the
 * measured value, the threshold it was held against and PASS / FAIL / UNKNOWN. Nothing here says
 * what to do with the instrument: the checklist is evidence for the owner (and for Claude's
 * research), and `fit` only counts how many of the known checks passed.
 *
 * UNKNOWN is a first-class answer (short history, missing statements, negative base): it never
 * counts for or against, and a lens with too few known checks reports NO_DATA.
 */
import { addDays, addMonths, diffDays, monthKey, type ISODate } from './dates'
import { DEFAULT_LENS_THRESHOLDS, type LensThresholds } from './defaults'
import type { AssetClass, Currency, Market } from './enums'
import {
  FUNDAMENTALS_STALE_DAYS,
  cagrPct,
  cashConversion,
  debtToEquity,
  fScoreFacts,
  fcfCover,
  fcfYieldPct,
  grossProfitabilityPct,
  hasFundamentals,
  isStale,
  latest,
  multiplesAt,
  netMarginPct,
  payoutPct,
  pegRatio,
  worstYearlyChangePct,
  perShare,
  profitableYears,
  rocePct,
  roePct,
  shareChangePct,
  yoyPct,
  type Fundamentals,
} from './fundamentals'
import { closeOnOrBefore, START_TOLERANCE_DAYS } from './performance'
import { sma, trailingYield } from './buy-conditions'

export const LENSES = ['MOMENTUM', 'GROWTH', 'GARP', 'VALUE', 'QUALITY', 'FSCORE', 'DIVIDEND', 'LOW_VOL', 'CANSLIM'] as const
export type Lens = (typeof LENSES)[number]

export type LText = { th: string; en: string }
export type CheckState = 'PASS' | 'FAIL' | 'UNKNOWN'
export type CheckUnit = 'pct' | 'x' | 'years' | 'pctile' | 'pts' | 'flag'

export type LensCheck = {
  code: string
  state: CheckState
  /** the measured fact, 2 dp */
  value: number | null
  threshold: number | null
  unit: CheckUnit
  op: 'gte' | 'lte' | 'gt' | 'lt' | null
  /** price date or fiscal period end the value belongs to */
  asOf: ISODate | null
  label: LText
  /** why it is unknown, or the caveat to read the value with */
  detail: LText | null
  /** true when a stand-in was measured (net income for EPS, …) */
  proxy: boolean
}

export type LensFit = 'STRONG' | 'PARTIAL' | 'WEAK' | 'NO_DATA'
export type LensResult = { lens: Lens; checks: LensCheck[]; passed: number; known: number; total: number; fit: LensFit }

export type LensBar = { date: ISODate; close: number; volume?: number | null }
export type RegimeState = 'UPTREND' | 'CAUTION' | 'DOWNTREND' | 'NO_DATA'
export type RegimeMarket = 'US' | 'TH'

export type LensInput = {
  today: ISODate
  assetClass: AssetClass
  market: Market
  /** sector as the price source names it — cash-flow and debt checks do not apply to financials */
  sector?: string | null
  /** trading currency — multiples are worked out from the price only when the company reports in it */
  currency: Currency
  /** ascending daily bars, ≈ 420 days */
  bars: LensBar[]
  /** first date of the stored price history (may be older than `bars`) */
  historyStart: ISODate | null
  /** ascending closes of the index that stands for this instrument's market */
  indexBars: LensBar[]
  /** dividends per unit, up to 5 years */
  dividends: { xdDate: ISODate; amount: number }[]
  fundamentals: Fundamentals | null
  /** percentile (0–100) of the 12-1 month return inside the owner's own list; null when too few names */
  rsPercentile: number | null
  /** percentile (0–100, higher = calmer) of the 1-year volatility inside the owner's own list */
  calmPercentile?: number | null
  regime: RegimeState | null
}

export function resolveLensThresholds(overrides: Partial<LensThresholds> | null | undefined): LensThresholds {
  const out: LensThresholds = { ...DEFAULT_LENS_THRESHOLDS }
  for (const k of Object.keys(DEFAULT_LENS_THRESHOLDS) as (keyof LensThresholds)[]) {
    const v = overrides?.[k]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v
  }
  return out
}

const LISTED: readonly Market[] = ['US', 'SET', 'MAI']

const ETF_LENSES: readonly Lens[] = ['MOMENTUM', 'DIVIDEND', 'LOW_VOL']

/** Which lenses make sense for an instrument: single stocks get all, ETFs the price / income ones. */
export function applicableLenses(assetClass: AssetClass, market: Market): Lens[] {
  if (!LISTED.includes(market)) return []
  if (assetClass === 'EQUITY') return [...LENSES]
  if (assetClass === 'ETF') return LENSES.filter((l) => ETF_LENSES.includes(l))
  return []
}

export function regimeMarketOf(market: Market): RegimeMarket | null {
  return market === 'US' ? 'US' : market === 'SET' || market === 'MAI' ? 'TH' : null
}

/* ───────────────────────────── price facts ───────────────────────────── */

const r2 = (v: number): number => Math.round(v * 100) / 100
const num = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

/** Close to measure from: last close on or before `date`, or the first one when it is only days late. */
function baseAt(bars: readonly LensBar[], date: ISODate): LensBar | null {
  const before = closeOnOrBefore(bars, date)
  if (before) return before
  const first = bars[0]
  return first && first.date <= addDays(date, START_TOLERANCE_DAYS) ? first : null
}

/** Simple price return in % between two dates; null when history does not reach back to `from`. */
export function returnBetween(bars: readonly LensBar[], from: ISODate, to: ISODate): number | null {
  const start = baseAt(bars, from)
  const end = closeOnOrBefore(bars, to)
  if (!start || !end || start.date >= end.date || start.close <= 0) return null
  return r2((end.close / start.close - 1) * 100)
}

/**
 * The classic "12-1" momentum: return from 12 months ago to 1 month ago — the last month is left
 * out because very recent winners tend to give some of it back.
 */
export function momentum12_1(bars: readonly LensBar[], today: ISODate): number | null {
  return returnBetween(bars, addMonths(today, -12), addMonths(today, -1))
}

export type PriceFacts = {
  asOf: ISODate | null
  last: number | null
  mom12_1: number | null
  ret6m: number | null
  sma50: number | null
  sma200: number | null
  high1y: number | null
  /** % below the highest close of the last year (≤ 0) */
  fromHighPct: number | null
  /** average volume of up days ÷ average volume of down days, last 50 full sessions */
  upDownVolume: number | null
  /** yearly volatility of the last year of daily returns, % */
  vol1y: number | null
  /** deepest fall from a peak within the last year, % (≤ 0) */
  maxDrawdown1y: number | null
}

export function priceFacts(bars: readonly LensBar[], today: ISODate): PriceFacts {
  const upTo = bars.filter((b) => b.date <= today && b.close > 0)
  const last = upTo.at(-1) ?? null
  const closes = upTo.map((b) => b.close)
  const yearAgo = addMonths(today, -12)
  const window = upTo.filter((b) => b.date >= yearAgo)
  // a 52-week high needs (nearly) a year of closes behind it
  const covers = upTo[0] ? upTo[0].date <= addDays(yearAgo, START_TOLERANCE_DAYS) : false
  const high1y = covers && window.length ? Math.max(...window.map((b) => b.close)) : null
  return {
    asOf: last?.date ?? null,
    last: last?.close ?? null,
    mom12_1: momentum12_1(upTo, today),
    ret6m: last ? returnBetween(upTo, addMonths(today, -6), last.date) : null,
    sma50: sma(closes, 50),
    sma200: sma(closes, 200),
    high1y,
    fromHighPct: last && high1y ? r2((last.close / high1y - 1) * 100) : null,
    upDownVolume: upDownVolume(upTo, today),
    vol1y: volatilityPct(upTo, today),
    maxDrawdown1y: maxDrawdownPct(upTo, today),
  }
}

export const VOLUME_SESSIONS = 50
/** Fewer up or down days with a volume than this → the ratio is noise. */
export const MIN_VOLUME_DAYS = 10

/** Demand vs supply: mean volume on rising days ÷ mean volume on falling days. Today's bar is partial → skipped. */
export function upDownVolume(bars: readonly LensBar[], today: ISODate, sessions = VOLUME_SESSIONS): number | null {
  const full = bars.filter((b) => b.date < today)
  const slice = full.slice(-(sessions + 1))
  let up = 0
  let upN = 0
  let down = 0
  let downN = 0
  for (let i = 1; i < slice.length; i++) {
    const b = slice[i]!
    const prev = slice[i - 1]!
    if (!num(b.volume) || b.volume <= 0) continue
    if (b.close > prev.close) {
      up += b.volume
      upN++
    } else if (b.close < prev.close) {
      down += b.volume
      downN++
    }
  }
  if (upN < MIN_VOLUME_DAYS || downN < MIN_VOLUME_DAYS) return null
  return r2(up / upN / (down / downN))
}

/* ───────────────────────────── risk facts (low-volatility lens) ───────────────────────────── */

/** Trading days in a year — turns a daily standard deviation into a yearly one. */
export const TRADING_DAYS = 252
/** Fewer daily returns than this (about half a year) → volatility and beta are noise. */
export const MIN_RISK_RETURNS = 120

/** Daily simple returns of the last year of bars up to `today`, keyed by the day they end on. */
function dailyReturns(bars: readonly LensBar[], today: ISODate): Map<ISODate, number> {
  const from = addMonths(today, -12)
  const out = new Map<ISODate, number>()
  let prev: LensBar | null = null
  for (const b of bars) {
    if (b.date > today || b.close <= 0) continue
    if (prev && b.date >= from) out.set(b.date, b.close / prev.close - 1)
    prev = b
  }
  return out
}

/** Yearly volatility in %: standard deviation of one year of daily returns × √252. */
export function volatilityPct(bars: readonly LensBar[], today: ISODate): number | null {
  const r = [...dailyReturns(bars, today).values()]
  if (r.length < MIN_RISK_RETURNS) return null
  const mean = r.reduce((a, b) => a + b, 0) / r.length
  const variance = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1)
  return r2(Math.sqrt(variance * TRADING_DAYS) * 100)
}

/** Beta against the index over one year of days both traded: above 1 it swings more than the market. */
export function betaVs(bars: readonly LensBar[], indexBars: readonly LensBar[], today: ISODate): number | null {
  const own = dailyReturns(bars, today)
  const index = dailyReturns(indexBars, today)
  const pairs: [number, number][] = []
  for (const [date, r] of own) {
    const m = index.get(date)
    if (m !== undefined) pairs.push([r, m])
  }
  if (pairs.length < MIN_RISK_RETURNS) return null
  const meanR = pairs.reduce((a, p) => a + p[0], 0) / pairs.length
  const meanM = pairs.reduce((a, p) => a + p[1], 0) / pairs.length
  let cov = 0
  let varM = 0
  for (const [r, m] of pairs) {
    cov += (r - meanR) * (m - meanM)
    varM += (m - meanM) ** 2
  }
  return varM > 0 ? r2(cov / varM) : null
}

/** Deepest fall from a running peak within the last year, % (≤ 0). Needs (nearly) a year of closes. */
export function maxDrawdownPct(bars: readonly LensBar[], today: ISODate): number | null {
  const yearAgo = addMonths(today, -12)
  const upTo = bars.filter((b) => b.date <= today && b.close > 0)
  if (!upTo[0] || upTo[0].date > addDays(yearAgo, START_TOLERANCE_DAYS)) return null
  let peak = 0
  let worst = 0
  for (const b of upTo) {
    if (b.date < yearAgo) continue
    peak = Math.max(peak, b.close)
    worst = Math.min(worst, b.close / peak - 1)
  }
  return peak > 0 ? r2(worst * 100) : null
}

/** Percentile rank (0–100, higher = stronger) of each id's value inside the list; null below `min` names. */
export function rsPercentiles(items: readonly { id: string; value: number | null }[], min: number): Map<string, number | null> {
  const known = items.filter((i): i is { id: string; value: number } => num(i.value))
  const out = new Map<string, number | null>()
  for (const i of items) out.set(i.id, null)
  if (known.length < Math.max(2, min)) return out
  for (const i of known) {
    const below = known.filter((o) => o.value < i.value).length
    out.set(i.id, Math.round((below / (known.length - 1)) * 100))
  }
  return out
}

/* ───────────────────────────── check builders ───────────────────────────── */

type Op = NonNullable<LensCheck['op']>
const OPS: Record<Op, (v: number, t: number) => boolean> = {
  gte: (v, t) => v >= t,
  lte: (v, t) => v <= t,
  gt: (v, t) => v > t,
  lt: (v, t) => v < t,
}

type Spec = {
  code: string
  label: LText
  value: number | null
  threshold: number
  op: Op
  unit: CheckUnit
  asOf?: ISODate | null
  /** shown when the value is unknown */
  unknown?: LText
  /** caveat shown with a known value */
  note?: LText
  proxy?: boolean
}

function check(s: Spec): LensCheck {
  const known = num(s.value)
  return {
    code: s.code,
    state: known ? (OPS[s.op](s.value as number, s.threshold) ? 'PASS' : 'FAIL') : 'UNKNOWN',
    value: known ? r2(s.value as number) : null,
    threshold: s.threshold,
    unit: s.unit,
    op: s.op,
    asOf: s.asOf ?? null,
    label: s.label,
    detail: known ? (s.note ?? null) : (s.unknown ?? NO_DATA),
    proxy: s.proxy ?? false,
  }
}

/** A yes / no fact: value 1 = yes. */
function flag(code: string, label: LText, yes: boolean | null, asOf: ISODate | null, unknown?: LText, note?: LText): LensCheck {
  return check({ code, label, value: yes === null ? null : yes ? 1 : 0, threshold: 1, op: 'gte', unit: 'flag', asOf, unknown, note })
}

const NO_DATA: LText = { th: 'ยังไม่มีข้อมูล', en: 'No data yet' }
const SHORT_HISTORY: LText = { th: 'ประวัติราคายังไม่ถึง 1 ปี', en: 'Less than a year of price history' }
const NO_STATEMENTS: LText = { th: 'ยังไม่มีข้อมูลงบการเงิน', en: 'No financial statements yet' }
const OLD_STATEMENTS: LText = { th: 'งบการเงินเก่าเกินไป', en: 'Statements are too old' }
const BAD_BASE: LText = { th: 'ฐานปีก่อนเป็นศูนย์หรือขาดทุน จึงคิด % ไม่ได้', en: 'Prior period was zero or a loss, so a % is meaningless' }
const NEG_EQUITY: LText = { th: 'ส่วนของผู้ถือหุ้นติดลบหรือไม่มีข้อมูล', en: 'Equity is negative or missing' }
const SMALL_LIST: LText = {
  th: 'รายการของคุณยังมีหุ้นน้อยเกินไปที่จะจัดอันดับ',
  en: 'Your list has too few names to rank',
}
const NO_DIVIDEND: LText = { th: 'ไม่มีปันผลใน 12 เดือนล่าสุด', en: 'No dividend in the last 12 months' }
const FINANCIAL: LText = {
  th: 'ตัวเลขนี้ใช้กับธนาคารและสถาบันการเงินไม่ได้ (เงินฝากและเงินกู้คือธุรกิจหลัก)',
  en: 'Not meaningful for banks and financials (deposits and borrowing are the business itself)',
}
const NET_INCOME_PROXY: LText = { th: 'ใช้กำไรสุทธิแทน EPS', en: 'Net income stands in for EPS' }

/* ───────────────────────────── lenses ───────────────────────────── */

type Ctx = { i: LensInput; t: LensThresholds; p: PriceFacts; f: Fundamentals | null; fWhy: LText; financial: boolean }

/** Banks, insurers, brokers: free cash flow and debt ratios measure something else there. */
export const isFinancialSector = (sector: string | null | undefined): boolean => !!sector && /financ|bank|insur/i.test(sector)

function momentum({ i, t, p }: Ctx): LensCheck[] {
  const index12_1 = momentum12_1(i.indexBars, i.today)
  const excess = num(p.mom12_1) && num(index12_1) ? r2(p.mom12_1 - index12_1) : null
  return [
    check({
      code: 'MOM_12_1',
      label: { th: 'ผลตอบแทน 12 เดือน (ไม่นับเดือนล่าสุด) เป็นบวก', en: '12-month return (skipping the last month) is positive' },
      value: p.mom12_1,
      threshold: 0,
      op: 'gt',
      unit: 'pct',
      asOf: p.asOf,
      unknown: SHORT_HISTORY,
    }),
    check({
      code: 'MOM_BEATS_INDEX',
      label: { th: 'ชนะดัชนีตลาดในช่วงเดียวกัน', en: 'Ahead of the market index over the same period' },
      value: excess,
      threshold: 0,
      op: 'gt',
      unit: 'pct',
      asOf: p.asOf,
      unknown: num(p.mom12_1) ? { th: 'ยังไม่มีราคาดัชนี', en: 'No index prices yet' } : SHORT_HISTORY,
    }),
    check({
      code: 'MOM_6M',
      label: { th: 'ผลตอบแทน 6 เดือนเป็นบวก', en: '6-month return is positive' },
      value: p.ret6m,
      threshold: 0,
      op: 'gt',
      unit: 'pct',
      asOf: p.asOf,
    }),
    flag(
      'MOM_ABOVE_SMA200',
      { th: 'ราคาอยู่เหนือเส้นค่าเฉลี่ย 200 วัน', en: 'Price is above its 200-day average' },
      num(p.last) && num(p.sma200) ? p.last > p.sma200 : null,
      p.asOf,
      { th: 'ประวัติราคายังไม่ถึง 200 วันทำการ', en: 'Fewer than 200 trading days of history' },
    ),
    flag(
      'MOM_SMA50_ABOVE_200',
      { th: 'เส้น 50 วันอยู่เหนือเส้น 200 วัน', en: '50-day average is above the 200-day average' },
      num(p.sma50) && num(p.sma200) ? p.sma50 > p.sma200 : null,
      p.asOf,
      { th: 'ประวัติราคายังไม่ถึง 200 วันทำการ', en: 'Fewer than 200 trading days of history' },
    ),
    check({
      code: 'MOM_NEAR_HIGH',
      label: { th: `ห่างจุดสูงสุด 1 ปีไม่เกิน ${t.momNearHighPct}%`, en: `Within ${t.momNearHighPct}% of the 1-year high` },
      value: p.fromHighPct,
      threshold: -t.momNearHighPct,
      op: 'gte',
      unit: 'pct',
      asOf: p.asOf,
      unknown: SHORT_HISTORY,
    }),
    check({
      code: 'MOM_RS_RANK',
      label: { th: 'แรงกว่าหุ้นส่วนใหญ่ในรายการของคุณ', en: 'Stronger than most names on your list' },
      value: i.rsPercentile,
      threshold: t.momRsPercentile,
      op: 'gte',
      unit: 'pctile',
      asOf: p.asOf,
      unknown: num(p.mom12_1) ? SMALL_LIST : SHORT_HISTORY,
    }),
  ]
}

function growth({ t, f, fWhy }: Ctx): LensCheck[] {
  const a = f?.annual
  const revenueCagr = a ? cagrPct(a.revenue) : null
  const marginNow = f ? netMarginPct(f, 0) : null
  const marginPrev = f ? netMarginPct(f, 1) : null
  return [
    check({
      code: 'GRO_REVENUE_YOY',
      label: { th: `รายได้ปีล่าสุดโตอย่างน้อย ${t.growthRevenuePct}%`, en: `Revenue grew at least ${t.growthRevenuePct}% last year` },
      value: a ? yoyPct(a.revenue) : null,
      threshold: t.growthRevenuePct,
      op: 'gte',
      unit: 'pct',
      asOf: a ? (latest(a.revenue)?.asOf ?? null) : null,
      unknown: f && a && a.revenue.length >= 2 ? BAD_BASE : fWhy,
    }),
    check({
      code: 'GRO_REVENUE_CAGR',
      label: {
        th: `รายได้โตเฉลี่ยต่อปีอย่างน้อย ${t.growthRevenueCagrPct}%${revenueCagr ? ` (${revenueCagr.years} ปี)` : ''}`,
        en: `Revenue compounding at ${t.growthRevenueCagrPct}%+ a year${revenueCagr ? ` (${revenueCagr.years} yrs)` : ''}`,
      },
      value: revenueCagr?.pct ?? null,
      threshold: t.growthRevenueCagrPct,
      op: 'gte',
      unit: 'pct',
      asOf: a ? (latest(a.revenue)?.asOf ?? null) : null,
      unknown: fWhy,
    }),
    check({
      code: 'GRO_EARNINGS_YOY',
      label: { th: `กำไรสุทธิปีล่าสุดโตอย่างน้อย ${t.growthEarningsPct}%`, en: `Net income grew at least ${t.growthEarningsPct}% last year` },
      value: a ? yoyPct(a.netIncome) : null,
      threshold: t.growthEarningsPct,
      op: 'gte',
      unit: 'pct',
      asOf: a ? (latest(a.netIncome)?.asOf ?? null) : null,
      unknown: f && a && a.netIncome.length >= 2 ? BAD_BASE : fWhy,
    }),
    check({
      code: 'GRO_QUARTER_YOY',
      label: {
        th: `กำไรไตรมาสล่าสุดโตอย่างน้อย ${t.growthEarningsPct}% เทียบไตรมาสเดียวกันปีก่อน`,
        en: `Latest quarter's net income up ${t.growthEarningsPct}%+ on the same quarter last year`,
      },
      value: f ? yoyPct(f.quarterly.netIncome) : null,
      threshold: t.growthEarningsPct,
      op: 'gte',
      unit: 'pct',
      asOf: f ? (latest(f.quarterly.netIncome)?.asOf ?? null) : null,
      unknown: f && f.quarterly.netIncome.length >= 5 ? BAD_BASE : fWhy,
    }),
    check({
      code: 'GRO_ROE',
      label: { th: `ROE อย่างน้อย ${t.growthRoePct}%`, en: `ROE of at least ${t.growthRoePct}%` },
      value: f ? roePct(f) : null,
      threshold: t.growthRoePct,
      op: 'gte',
      unit: 'pct',
      asOf: a ? (latest(a.netIncome)?.asOf ?? null) : null,
      unknown: f ? NEG_EQUITY : fWhy,
    }),
    check({
      code: 'GRO_MARGIN_UP',
      label: { th: 'อัตรากำไรสุทธิไม่ลดลงจากปีก่อน', en: 'Net margin did not shrink from the year before' },
      value: num(marginNow) && num(marginPrev) ? r2(marginNow - marginPrev) : null,
      threshold: 0,
      op: 'gte',
      unit: 'pct',
      asOf: a ? (latest(a.netIncome)?.asOf ?? null) : null,
      unknown: fWhy,
    }),
  ]
}

/** A quarter-end ratio moved to today's price: earnings / book / sales are unchanged, only the price moved. */
export function ratioAtPrice(point: { asOf: ISODate; value: number } | null, bars: readonly LensBar[], last: number | null): number | null {
  if (!point || !num(point.value) || point.value <= 0) return null
  const then = closeOnOrBefore(bars, point.asOf)
  if (!then || !num(last) || then.close <= 0) return r2(point.value)
  return r2((point.value * last) / then.close)
}

const AT_PRICE: LText = { th: 'งบ ณ สิ้นไตรมาส ปรับตามราคาล่าสุด', en: 'Quarter-end figure moved to the latest price' }
const FROM_SHARES: LText = { th: 'คิดจากราคาล่าสุดและงบงวดล่าสุด', en: 'From the latest price and the latest statements' }
const NO_PE: LText = { th: 'ไม่มี P/E (อาจขาดทุน)', en: 'No P/E (possibly loss-making)' }

/**
 * Valuation multiples at the latest price. Preferred: price × shares against the statements
 * (current to the day); otherwise the provider's quarter-end ratio moved to today's price.
 */
function multiplesNow({ i, p, f }: Ctx) {
  const q = f?.quarterly
  const own = f ? multiplesAt(f, p.last, i.currency) : null
  const pePoint = q ? latest(q.pe) : null
  return {
    own,
    pe: own ? own.pe : ratioAtPrice(pePoint, i.bars, p.last),
    pb: own ? own.pb : ratioAtPrice(q ? latest(q.pb) : null, i.bars, p.last),
    ps: own ? own.ps : ratioAtPrice(q ? latest(q.ps) : null, i.bars, p.last),
    asOf: own?.asOf ?? pePoint?.asOf ?? null,
    note: own ? FROM_SHARES : AT_PRICE,
  }
}

/** Yearly growth of earnings per share (net income ÷ shares); net income stands in without a share count. */
function epsGrowth(f: Fundamentals | null): { pct: number; years: number; proxy: boolean } | null {
  if (!f) return null
  const eps = cagrPct(perShare(f.annual.netIncome, f.annual.shares))
  if (eps) return { ...eps, proxy: false }
  const ni = cagrPct(f.annual.netIncome)
  return ni ? { ...ni, proxy: true } : null
}

function value(c: Ctx): LensCheck[] {
  const { t, f, fWhy, financial } = c
  const q = f?.quarterly
  const { own, pe, pb, ps, asOf: multipleAsOf, note: multipleNote } = multiplesNow(c)
  const ownPes = (q?.pe ?? []).map((x) => x.value).filter((v) => v > 0)
  const ownAvg = ownPes.length >= 3 ? ownPes.reduce((a, b) => a + b, 0) / ownPes.length : null
  const ttm = f?.ttmNetIncome ?? (f ? latest(f.annual.netIncome) : null)
  return [
    flag(
      'VAL_PROFITABLE',
      { th: 'มีกำไรในรอบ 12 เดือนล่าสุด', en: 'Profitable over the last 12 months' },
      ttm ? ttm.value > 0 : null,
      ttm?.asOf ?? null,
      fWhy,
    ),
    check({
      code: 'VAL_PE',
      label: { th: `P/E ไม่เกิน ${t.valuePeMax} เท่า`, en: `P/E of ${t.valuePeMax}× or less` },
      value: pe,
      threshold: t.valuePeMax,
      op: 'lte',
      unit: 'x',
      asOf: multipleAsOf,
      unknown: f ? NO_PE : fWhy,
      note: multipleNote,
    }),
    check({
      code: 'VAL_PE_VS_OWN',
      label: { th: 'P/E ต่ำกว่าค่าเฉลี่ยของตัวเอง 5 ไตรมาส', en: 'P/E below its own 5-quarter average' },
      value: num(pe) && num(ownAvg) ? r2((pe / ownAvg - 1) * 100) : null,
      threshold: 0,
      op: 'lt',
      unit: 'pct',
      asOf: multipleAsOf,
      unknown: f ? { th: 'ไม่มีประวัติ P/E ของตัวเองให้เทียบ', en: 'No P/E history of its own to compare with' } : fWhy,
    }),
    check({
      code: 'VAL_PB',
      label: { th: `P/B ไม่เกิน ${t.valuePbMax} เท่า`, en: `P/B of ${t.valuePbMax}× or less` },
      value: pb,
      threshold: t.valuePbMax,
      op: 'lte',
      unit: 'x',
      asOf: own?.asOf ?? (q ? (latest(q.pb)?.asOf ?? null) : null),
      unknown: f ? NEG_EQUITY : fWhy,
      note: multipleNote,
    }),
    check({
      code: 'VAL_FCF_YIELD',
      label: { th: `กระแสเงินสดอิสระเทียบมูลค่ากิจการ อย่างน้อย ${t.valueFcfYieldPct}%`, en: `Free-cash-flow yield of ${t.valueFcfYieldPct}%+` },
      value: f && !financial ? fcfYieldPct(f, ps) : null,
      threshold: t.valueFcfYieldPct,
      op: 'gte',
      unit: 'pct',
      asOf: f ? (latest(f.annual.freeCashFlow)?.asOf ?? null) : null,
      unknown: financial ? FINANCIAL : f ? { th: 'ไม่มีข้อมูลกระแสเงินสดอิสระ', en: 'No free-cash-flow line' } : fWhy,
    }),
    check({
      code: 'VAL_DEBT_EQUITY',
      label: { th: `หนี้สินต่อทุนไม่เกิน ${t.valueDebtToEquityMax} เท่า`, en: `Debt to equity of ${t.valueDebtToEquityMax}× or less` },
      value: f && !financial ? debtToEquity(f) : null,
      threshold: t.valueDebtToEquityMax,
      op: 'lte',
      unit: 'x',
      asOf: f ? (latest(f.annual.totalDebt)?.asOf ?? null) : null,
      unknown: financial ? FINANCIAL : f ? NEG_EQUITY : fWhy,
    }),
  ]
}

/** Sum of dividends per unit with XD in (to − 365, to]. */
function dividendsIn(divs: LensInput['dividends'], to: ISODate): number {
  const from = addDays(to, -365)
  return divs.filter((d) => d.xdDate > from && d.xdDate <= to).reduce((a, d) => a + d.amount, 0)
}

function dividend({ i, t, p, f, fWhy, financial }: Ctx): LensCheck[] {
  const equity = i.assetClass === 'EQUITY'
  const y = num(p.last) && p.last > 0 ? trailingYield(i.dividends, i.today, p.last) : null
  // years (365-day windows back from today) the stored history really covers
  const covered = i.historyStart ? Math.min(t.divYearsPaid, Math.max(0, Math.floor(diffDays(i.historyStart, i.today) / 365))) : 0
  let paid = 0
  for (let k = 0; k < covered; k++) if (dividendsIn(i.dividends, addDays(i.today, -365 * k)) > 0) paid++
  const yearsKnown = covered >= t.divYearsPaid || paid < covered
  const prevTtm = covered >= 2 ? dividendsIn(i.dividends, addDays(i.today, -365)) : null
  // consecutive years, newest first, in which more was paid than the year before
  let raised = 0
  while (raised + 1 < covered && dividendsIn(i.dividends, addDays(i.today, -365 * raised)) > dividendsIn(i.dividends, addDays(i.today, -365 * (raised + 1)))) raised++
  // a streak that stopped inside the covered years is known; one cut short by the history is not
  const raisedKnown = covered > t.divGrowthYears || raised + 1 < covered
  const out: LensCheck[] = [
    check({
      code: 'DIV_YIELD',
      label: { th: `ปันผล 12 เดือนล่าสุดอย่างน้อย ${t.divYieldPct}% ของราคา`, en: `Trailing 12-month yield of ${t.divYieldPct}%+` },
      value: y ? r2(y.yieldPct) : null,
      threshold: t.divYieldPct,
      op: 'gte',
      unit: 'pct',
      asOf: p.asOf,
      note: y && y.ttm === 0 ? NO_DIVIDEND : undefined,
    }),
    check({
      code: 'DIV_YEARS_PAID',
      label: { th: `จ่ายปันผลครบทุกปีใน ${t.divYearsPaid} ปีล่าสุด`, en: `Paid a dividend in each of the last ${t.divYearsPaid} years` },
      value: yearsKnown ? paid : null,
      threshold: t.divYearsPaid,
      op: 'gte',
      unit: 'years',
      asOf: p.asOf,
      unknown: { th: `ประวัติยังไม่ถึง ${t.divYearsPaid} ปี`, en: `History is shorter than ${t.divYearsPaid} years` },
    }),
    check({
      code: 'DIV_NOT_CUT',
      label: { th: 'ปันผล 12 เดือนล่าสุดไม่ลดลงจากปีก่อน', en: 'Trailing dividend not lower than the year before' },
      value: y && num(prevTtm) && prevTtm > 0 ? r2((y.ttm / prevTtm - 1) * 100) : null,
      threshold: 0,
      op: 'gte',
      unit: 'pct',
      asOf: p.asOf,
      unknown: { th: 'ปีก่อนไม่มีปันผลให้เทียบ', en: 'No dividend a year earlier to compare with' },
    }),
    check({
      code: 'DIV_GROWTH_STREAK',
      label: { th: `เพิ่มปันผลต่อเนื่องอย่างน้อย ${t.divGrowthYears} ปี`, en: `Raised the dividend ${t.divGrowthYears}+ years in a row` },
      value: raisedKnown ? raised : null,
      threshold: t.divGrowthYears,
      op: 'gte',
      unit: 'years',
      asOf: p.asOf,
      unknown: { th: `ประวัติยังไม่ถึง ${t.divGrowthYears + 1} ปี`, en: `History is shorter than ${t.divGrowthYears + 1} years` },
      note: { th: 'นับจากเงินปันผลรวมรอบ 12 เดือน — ปันผลพิเศษทำให้ปีถัดไปดูเหมือนลดลงได้', en: 'Counted on 12-month totals — a special dividend can make the next year look like a cut' },
    }),
  ]
  if (!equity) return out
  out.push(
    check({
      code: 'DIV_PAYOUT',
      label: { th: `จ่ายปันผลไม่เกิน ${t.divPayoutMaxPct}% ของกำไร`, en: `Pays out ${t.divPayoutMaxPct}% of profit or less` },
      value: f ? payoutPct(f) : null,
      threshold: t.divPayoutMaxPct,
      op: 'lte',
      unit: 'pct',
      asOf: f ? (latest(f.annual.dividendsPaid)?.asOf ?? null) : null,
      unknown: f ? { th: 'ปีล่าสุดขาดทุนหรือไม่มีข้อมูลเงินปันผลจ่าย', en: 'Latest year was a loss, or no dividends-paid line' } : fWhy,
    }),
    check({
      code: 'DIV_FCF_COVER',
      label: { th: `กระแสเงินสดอิสระพอจ่ายปันผล (อย่างน้อย ${t.divFcfCover} เท่า)`, en: `Free cash flow covers the dividend (${t.divFcfCover}×+)` },
      value: f && !financial ? fcfCover(f) : null,
      threshold: t.divFcfCover,
      op: 'gte',
      unit: 'x',
      asOf: f ? (latest(f.annual.dividendsPaid)?.asOf ?? null) : null,
      unknown: financial ? FINANCIAL : f ? { th: 'ไม่มีข้อมูลกระแสเงินสดอิสระ', en: 'No free-cash-flow line' } : fWhy,
    }),
  )
  return out
}

function canslim({ i, t, p, f, fWhy }: Ctx): LensCheck[] {
  // earnings per share = net income ÷ shares outstanding; without a share count net income stands in
  const epsQuarter = f ? yoyPct(perShare(f.quarterly.netIncome, f.quarterly.shares)) : null
  const quarter = epsQuarter ?? (f ? yoyPct(f.quarterly.netIncome) : null)
  const epsAnnual = f ? cagrPct(perShare(f.annual.netIncome, f.annual.shares)) : null
  const annual = epsAnnual ?? (f ? cagrPct(f.annual.netIncome) : null)
  return [
    check({
      code: 'CANSLIM_C',
      label: {
        th: `C — กำไรต่อหุ้นไตรมาสล่าสุดโตอย่างน้อย ${t.canslimCurrentPct}% เทียบปีก่อน`,
        en: `C — latest quarter's earnings per share up ${t.canslimCurrentPct}%+ year on year`,
      },
      value: quarter,
      threshold: t.canslimCurrentPct,
      op: 'gte',
      unit: 'pct',
      asOf: f ? (latest(f.quarterly.netIncome)?.asOf ?? null) : null,
      unknown: f && f.quarterly.netIncome.length >= 5 ? BAD_BASE : fWhy,
      note: epsQuarter === null ? NET_INCOME_PROXY : undefined,
      proxy: epsQuarter === null && quarter !== null,
    }),
    check({
      code: 'CANSLIM_A',
      label: {
        th: `A — กำไรต่อหุ้นรายปีโตเฉลี่ยอย่างน้อย ${t.canslimAnnualPct}%${annual ? ` (${annual.years} ปี)` : ''}`,
        en: `A — annual earnings per share compounding at ${t.canslimAnnualPct}%+${annual ? ` (${annual.years} yrs)` : ''}`,
      },
      value: annual?.pct ?? null,
      threshold: t.canslimAnnualPct,
      op: 'gte',
      unit: 'pct',
      asOf: f ? (latest(f.annual.netIncome)?.asOf ?? null) : null,
      unknown: f && f.annual.netIncome.length >= 3 ? BAD_BASE : fWhy,
      note: epsAnnual === null ? NET_INCOME_PROXY : undefined,
      proxy: epsAnnual === null && annual !== null,
    }),
    check({
      code: 'CANSLIM_N',
      label: { th: `N — ราคาใกล้จุดสูงสุดใหม่ (ห่างไม่เกิน ${t.canslimNearHighPct}%)`, en: `N — price near a new high (within ${t.canslimNearHighPct}%)` },
      value: p.fromHighPct,
      threshold: -t.canslimNearHighPct,
      op: 'gte',
      unit: 'pct',
      asOf: p.asOf,
      unknown: SHORT_HISTORY,
      note: { th: 'วัดเฉพาะราคา — สินค้า/ผู้บริหารใหม่ต้องอ่านข่าวเอง', en: 'Price only — new products or management need reading the news' },
      proxy: true,
    }),
    check({
      code: 'CANSLIM_S',
      label: { th: 'S — วอลุ่มวันที่ราคาขึ้นมากกว่าวันที่ราคาลง', en: 'S — more volume on rising days than on falling days' },
      value: p.upDownVolume,
      threshold: t.canslimUpDownVolume,
      op: 'gte',
      unit: 'x',
      asOf: p.asOf,
      unknown: { th: 'ยังไม่มีข้อมูลวอลุ่มเพียงพอ', en: 'Not enough volume data yet' },
    }),
    check({
      code: 'CANSLIM_L',
      label: { th: 'L — เป็นตัวนำ: แรงกว่าหุ้นเกือบทั้งหมดในรายการของคุณ', en: 'L — a leader: stronger than nearly every name on your list' },
      value: i.rsPercentile,
      threshold: t.canslimRsPercentile,
      op: 'gte',
      unit: 'pctile',
      asOf: p.asOf,
      unknown: num(p.mom12_1) ? SMALL_LIST : SHORT_HISTORY,
    }),
    check({
      code: 'CANSLIM_I',
      label: { th: 'I — สถาบันถือเพิ่มขึ้น', en: 'I — institutions are adding' },
      value: null,
      threshold: 1,
      op: 'gte',
      unit: 'flag',
      unknown: { th: 'ระบบไม่มีข้อมูลนี้ — ให้ Claude ตรวจในงานวิจัย', en: 'Not in the system — Claude checks this in research' },
    }),
    flag(
      'CANSLIM_M',
      { th: 'M — ตลาดโดยรวมเป็นขาขึ้น', en: 'M — the overall market is in an uptrend' },
      i.regime === null || i.regime === 'NO_DATA' ? null : i.regime === 'UPTREND',
      p.asOf,
      { th: 'ยังไม่มีราคาดัชนี', en: 'No index prices yet' },
    ),
  ]
}

/* ───────────────────────────── lenses added from the second research round ───────────────────────────── */

const NO_SHARES: LText = { th: 'ไม่มีข้อมูลจำนวนหุ้นสองปีติดกัน', en: 'No share count for two consecutive years' }
const NEEDS_TWO_YEARS: LText = { th: 'ต้องใช้งบอย่างน้อยสองถึงสามปีติดกัน', en: 'Needs two to three consecutive years of statements' }
const NOT_FOR_FINANCIALS: LText = {
  th: 'เกณฑ์นี้ออกแบบสำหรับบริษัททั่วไป ใช้กับธนาคารและสถาบันการเงินไม่ได้',
  en: 'Built for ordinary companies — it does not apply to banks and financials',
}

/** GARP — growth at a reasonable price, after Peter Lynch: pay a P/E no higher than the growth you get. */
function garp(c: Ctx): LensCheck[] {
  const { i, t, p, f, fWhy, financial } = c
  const growth = epsGrowth(f)
  const { pe, asOf: peAsOf } = multiplesNow(c)
  const y = num(p.last) && p.last > 0 ? trailingYield(i.dividends, i.today, p.last).yieldPct : 0
  const annualAsOf = f ? (latest(f.annual.netIncome)?.asOf ?? null) : null
  const quarter = f ? (yoyPct(perShare(f.quarterly.netIncome, f.quarterly.shares)) ?? yoyPct(f.quarterly.netIncome)) : null
  const proxyNote = growth?.proxy ? NET_INCOME_PROXY : undefined
  return [
    check({
      code: 'GARP_GROWTH',
      label: {
        th: `กำไรต่อหุ้นโตเฉลี่ยอย่างน้อย ${t.garpGrowthMinPct}% ต่อปี${growth ? ` (${growth.years} ปี)` : ''}`,
        en: `Earnings per share compounding at ${t.garpGrowthMinPct}%+ a year${growth ? ` (${growth.years} yrs)` : ''}`,
      },
      value: growth?.pct ?? null,
      threshold: t.garpGrowthMinPct,
      op: 'gte',
      unit: 'pct',
      asOf: annualAsOf,
      unknown: f && f.annual.netIncome.length >= 3 ? BAD_BASE : fWhy,
      note: proxyNote,
      proxy: growth?.proxy ?? false,
    }),
    check({
      code: 'GARP_GROWTH_LASTING',
      label: {
        th: `ไม่โตเร็วเกิน ${t.garpGrowthMaxPct}% ต่อปี (เร็วกว่านี้มักรักษาไว้ไม่ได้)`,
        en: `Not growing faster than ${t.garpGrowthMaxPct}% a year (faster rarely lasts)`,
      },
      value: growth?.pct ?? null,
      threshold: t.garpGrowthMaxPct,
      op: 'lte',
      unit: 'pct',
      asOf: annualAsOf,
      unknown: f && f.annual.netIncome.length >= 3 ? BAD_BASE : fWhy,
      note: proxyNote,
      proxy: growth?.proxy ?? false,
    }),
    check({
      code: 'GARP_PEG',
      label: {
        th: `PEG ไม่เกิน ${t.garpPegMax} — P/E หารด้วย (อัตราโตของกำไร + อัตราปันผล)`,
        en: `PEG of ${t.garpPegMax} or less — P/E divided by (earnings growth + dividend yield)`,
      },
      value: pegRatio(pe, growth?.pct ?? null, y),
      threshold: t.garpPegMax,
      op: 'lte',
      unit: 'x',
      asOf: peAsOf,
      unknown: !f ? fWhy : num(pe) ? { th: 'กำไรไม่โต จึงคิด PEG ไม่ได้', en: 'Earnings are not growing, so there is no PEG' } : NO_PE,
      note: { th: 'ใช้อัตราโตในอดีต ไม่ใช่ประมาณการของนักวิเคราะห์', en: 'Uses past growth, not analysts\' forecasts' },
      proxy: true,
    }),
    check({
      code: 'GARP_QUARTER',
      label: { th: 'กำไรต่อหุ้นไตรมาสล่าสุดยังโตเทียบปีก่อน', en: 'Latest quarter\'s earnings per share still up year on year' },
      value: quarter,
      threshold: 0,
      op: 'gt',
      unit: 'pct',
      asOf: f ? (latest(f.quarterly.netIncome)?.asOf ?? null) : null,
      unknown: f && f.quarterly.netIncome.length >= 5 ? BAD_BASE : fWhy,
    }),
    check({
      code: 'GARP_DEBT_EQUITY',
      label: { th: `หนี้สินต่อทุนไม่เกิน ${t.garpDebtToEquityMax} เท่า`, en: `Debt to equity of ${t.garpDebtToEquityMax}× or less` },
      value: f && !financial ? debtToEquity(f) : null,
      threshold: t.garpDebtToEquityMax,
      op: 'lte',
      unit: 'x',
      asOf: f ? (latest(f.annual.totalDebt)?.asOf ?? null) : null,
      unknown: financial ? FINANCIAL : f ? NEG_EQUITY : fWhy,
    }),
  ]
}

/** Quality — profitable, steady, lightly indebted businesses whose profit arrives as cash. */
function quality({ t, f, fWhy, financial }: Ctx): LensCheck[] {
  const a = f?.annual
  const annualAsOf = a ? (latest(a.netIncome)?.asOf ?? null) : null
  const years = f ? profitableYears(f) : null
  const worst = a ? worstYearlyChangePct(a.netIncome) : null
  const noLine = (th: string, en: string): LText => (financial ? FINANCIAL : f ? { th, en } : fWhy)
  return [
    check({
      code: 'QUA_GROSS_PROFITABILITY',
      label: {
        th: `กำไรขั้นต้นเทียบสินทรัพย์รวม อย่างน้อย ${t.qualityGrossProfitabilityPct}%`,
        en: `Gross profit of ${t.qualityGrossProfitabilityPct}%+ of total assets`,
      },
      value: f && !financial ? grossProfitabilityPct(f) : null,
      threshold: t.qualityGrossProfitabilityPct,
      op: 'gte',
      unit: 'pct',
      asOf: a ? (latest(a.grossProfit)?.asOf ?? null) : null,
      unknown: noLine('ไม่มีข้อมูลกำไรขั้นต้นหรือสินทรัพย์รวม', 'No gross-profit or total-assets line'),
    }),
    check({
      code: 'QUA_ROE',
      label: { th: `ROE อย่างน้อย ${t.qualityRoePct}%`, en: `ROE of at least ${t.qualityRoePct}%` },
      value: f ? roePct(f) : null,
      threshold: t.qualityRoePct,
      op: 'gte',
      unit: 'pct',
      asOf: annualAsOf,
      unknown: f ? NEG_EQUITY : fWhy,
    }),
    check({
      code: 'QUA_ROCE',
      label: {
        th: `ผลตอบแทนต่อเงินทุนที่ใช้ (ROCE) อย่างน้อย ${t.qualityRocePct}%`,
        en: `Return on capital employed (ROCE) of ${t.qualityRocePct}%+`,
      },
      value: f && !financial ? rocePct(f) : null,
      threshold: t.qualityRocePct,
      op: 'gte',
      unit: 'pct',
      asOf: a ? (latest(a.ebit)?.asOf ?? null) : null,
      unknown: noLine('ไม่มีข้อมูลกำไรจากการดำเนินงาน (EBIT)', 'No operating-profit (EBIT) line'),
    }),
    flag(
      'QUA_PROFIT_EVERY_YEAR',
      {
        th: `มีกำไรทุกปี${years ? `ใน ${years.years} ปีที่มีงบ` : ''}`,
        en: `Profitable in every reported year${years ? ` (${years.years})` : ''}`,
      },
      years && years.years >= 3 ? years.profitable === years.years : null,
      annualAsOf,
      f ? { th: 'มีงบไม่ถึง 3 ปี', en: 'Fewer than 3 years of statements' } : fWhy,
    ),
    check({
      code: 'QUA_EARNINGS_STABLE',
      label: {
        th: `กำไรไม่แกว่งแรง: ปีที่แย่ที่สุดลดลงไม่เกิน ${t.qualityWorstYearPct}%`,
        en: `Steady earnings: the worst year fell no more than ${t.qualityWorstYearPct}%`,
      },
      value: worst,
      threshold: -t.qualityWorstYearPct,
      op: 'gte',
      unit: 'pct',
      asOf: annualAsOf,
      unknown: !f ? fWhy : f.annual.netIncome.length >= 2 ? BAD_BASE : NEEDS_TWO_YEARS,
    }),
    check({
      code: 'QUA_CASH_CONVERSION',
      label: {
        th: `กำไรมาเป็นเงินสดจริง: กระแสเงินสดจากการดำเนินงานอย่างน้อย ${t.qualityCashConversion} เท่าของกำไรสุทธิ`,
        en: `Profit arrives as cash: operating cash flow at least ${t.qualityCashConversion}× net income`,
      },
      value: f && !financial ? cashConversion(f) : null,
      threshold: t.qualityCashConversion,
      op: 'gte',
      unit: 'x',
      asOf: annualAsOf,
      unknown: noLine('ปีล่าสุดขาดทุนหรือไม่มีข้อมูลกระแสเงินสด', 'Latest year was a loss, or no cash-flow line'),
    }),
    check({
      code: 'QUA_DEBT_EQUITY',
      label: { th: `หนี้สินต่อทุนไม่เกิน ${t.qualityDebtToEquityMax} เท่า`, en: `Debt to equity of ${t.qualityDebtToEquityMax}× or less` },
      value: f && !financial ? debtToEquity(f) : null,
      threshold: t.qualityDebtToEquityMax,
      op: 'lte',
      unit: 'x',
      asOf: a ? (latest(a.totalDebt)?.asOf ?? null) : null,
      unknown: financial ? FINANCIAL : f ? NEG_EQUITY : fWhy,
    }),
    check({
      code: 'QUA_NO_DILUTION',
      label: {
        th: `ไม่ออกหุ้นเพิ่ม: จำนวนหุ้นเพิ่มไม่เกิน ${t.qualityShareGrowthMaxPct}% ในปีล่าสุด`,
        en: `No dilution: share count up no more than ${t.qualityShareGrowthMaxPct}% last year`,
      },
      value: f ? shareChangePct(f) : null,
      threshold: t.qualityShareGrowthMaxPct,
      op: 'lte',
      unit: 'pct',
      asOf: a ? (latest(a.shares)?.asOf ?? null) : null,
      unknown: f ? NO_SHARES : fWhy,
    }),
  ]
}

/** Piotroski's F-Score (2000): nine yes / no signals of a company whose finances are improving. */
function fscore({ t, f, fWhy, financial }: Ctx): LensCheck[] {
  const s = f && !financial ? fScoreFacts(f) : null
  const why = financial ? NOT_FOR_FINANCIALS : f ? NEEDS_TWO_YEARS : fWhy
  const asOf = s?.asOf ?? null
  const signal = (code: string, label: LText, value: number | null | undefined, op: 'gt' | 'lt', unit: CheckUnit, unknown: LText = why): LensCheck =>
    check({ code, label, value: value ?? null, threshold: 0, op, unit, asOf, unknown })
  return [
    signal('FS_ROA', { th: '1 · มีกำไรเทียบสินทรัพย์ (ROA เป็นบวก)', en: '1 · Profitable on its assets (ROA above zero)' }, s?.roa, 'gt', 'pct'),
    signal('FS_CFO', { th: '2 · กระแสเงินสดจากการดำเนินงานเป็นบวก', en: '2 · Operating cash flow is positive' }, s?.cfo, 'gt', 'pct'),
    signal('FS_ROA_UP', { th: '3 · ROA สูงขึ้นจากปีก่อน', en: '3 · ROA higher than the year before' }, s?.dRoa, 'gt', 'pct'),
    signal(
      'FS_ACCRUAL',
      { th: '4 · กระแสเงินสดจากการดำเนินงานมากกว่ากำไรสุทธิ', en: '4 · Operating cash flow exceeds net income' },
      s?.accrual,
      'gt',
      'pct',
    ),
    signal(
      'FS_LEVERAGE_DOWN',
      { th: '5 · หนี้ระยะยาวเทียบสินทรัพย์ลดลง', en: '5 · Long-term debt fell relative to assets' },
      s?.dLeverage,
      'lt',
      'pct',
      financial ? NOT_FOR_FINANCIALS : f ? { th: 'ไม่มีข้อมูลหนี้ระยะยาวสองปีติดกัน', en: 'No long-term-debt line for two consecutive years' } : fWhy,
    ),
    signal(
      'FS_LIQUIDITY_UP',
      { th: '6 · สภาพคล่อง (สินทรัพย์หมุนเวียน ÷ หนี้สินหมุนเวียน) ดีขึ้น', en: '6 · Current ratio improved' },
      s?.dLiquidity,
      'gt',
      'x',
    ),
    // the paper asks "was equity issued"; a share count that creeps up by staff awards is not an offering
    check({
      code: 'FS_NO_NEW_SHARES',
      label: {
        th: `7 · ไม่ออกหุ้นเพิ่มในปีล่าสุด (จำนวนหุ้นเพิ่มไม่เกิน ${t.qualityShareGrowthMaxPct}%)`,
        en: `7 · No new shares issued in the year (share count up no more than ${t.qualityShareGrowthMaxPct}%)`,
      },
      value: s?.dShares ?? null,
      threshold: t.qualityShareGrowthMaxPct,
      op: 'lte',
      unit: 'pct',
      asOf,
      unknown: financial ? NOT_FOR_FINANCIALS : f ? NO_SHARES : fWhy,
    }),
    signal('FS_MARGIN_UP', { th: '8 · อัตรากำไรขั้นต้นสูงขึ้น', en: '8 · Gross margin improved' }, s?.dMargin, 'gt', 'pct'),
    signal('FS_TURNOVER_UP', { th: '9 · ใช้สินทรัพย์สร้างรายได้ได้มากขึ้น', en: '9 · Asset turnover improved' }, s?.dTurnover, 'gt', 'x'),
  ]
}

/** Low volatility — calmer than the market; the research is mostly a warning about the wildest stocks. */
function lowVol({ i, t, p }: Ctx): LensCheck[] {
  const indexVol = volatilityPct(i.indexBars, i.today)
  const ratio = num(p.vol1y) && num(indexVol) && indexVol > 0 ? r2(p.vol1y / indexVol) : null
  const shortRisk: LText = { th: 'ประวัติราคายังไม่ถึงครึ่งปี', en: 'Less than half a year of price history' }
  return [
    check({
      code: 'LV_VOL_VS_INDEX',
      label: {
        th: `ความผันผวน 1 ปีไม่เกิน ${t.lowVolVsIndexMax} เท่าของดัชนีตลาด`,
        en: `1-year volatility no more than ${t.lowVolVsIndexMax}× the market index's`,
      },
      value: ratio,
      threshold: t.lowVolVsIndexMax,
      op: 'lte',
      unit: 'x',
      asOf: p.asOf,
      unknown: num(p.vol1y) ? { th: 'ยังไม่มีราคาดัชนี', en: 'No index prices yet' } : shortRisk,
      note: num(p.vol1y) && num(indexVol) ? { th: `ตัวนี้ ${p.vol1y}% ต่อปี · ดัชนี ${indexVol}%`, en: `This one ${p.vol1y}% a year · index ${indexVol}%` } : undefined,
    }),
    check({
      code: 'LV_BETA',
      label: { th: `Beta ไม่เกิน ${t.lowVolBetaMax} (แกว่งไม่แรงกว่าตลาด)`, en: `Beta of ${t.lowVolBetaMax} or less (swings no more than the market)` },
      value: betaVs(i.bars, i.indexBars, i.today),
      threshold: t.lowVolBetaMax,
      op: 'lte',
      unit: 'x',
      asOf: p.asOf,
      unknown: num(p.vol1y) ? { th: 'ยังไม่มีราคาดัชนี', en: 'No index prices yet' } : shortRisk,
    }),
    check({
      code: 'LV_DRAWDOWN',
      label: {
        th: `ช่วงที่ลงลึกที่สุดในรอบ 1 ปี ไม่เกิน ${t.lowVolMaxDrawdownPct}%`,
        en: `Deepest fall within the last year no more than ${t.lowVolMaxDrawdownPct}%`,
      },
      value: p.maxDrawdown1y,
      threshold: -t.lowVolMaxDrawdownPct,
      op: 'gte',
      unit: 'pct',
      asOf: p.asOf,
      unknown: SHORT_HISTORY,
    }),
    check({
      code: 'LV_CALM_RANK',
      label: { th: 'นิ่งกว่าหุ้นส่วนใหญ่ในรายการของคุณ', en: 'Calmer than most names on your list' },
      value: i.calmPercentile ?? null,
      threshold: t.lowVolRankPercentile,
      op: 'gte',
      unit: 'pctile',
      asOf: p.asOf,
      unknown: num(p.vol1y) ? SMALL_LIST : shortRisk,
    }),
  ]
}

const BUILDERS: Record<Lens, (c: Ctx) => LensCheck[]> = {
  MOMENTUM: momentum,
  GROWTH: growth,
  GARP: garp,
  VALUE: value,
  QUALITY: quality,
  FSCORE: fscore,
  DIVIDEND: dividend,
  LOW_VOL: lowVol,
  CANSLIM: canslim,
}

/** Share of known checks that must pass for each fit level. */
export const FIT_STRONG = 0.75
export const FIT_PARTIAL = 0.4

export function summarise(lens: Lens, checks: LensCheck[]): LensResult {
  const known = checks.filter((c) => c.state !== 'UNKNOWN').length
  const passed = checks.filter((c) => c.state === 'PASS').length
  const total = checks.length
  let fit: LensFit =
    known < Math.ceil(total / 2) ? 'NO_DATA' : passed / known >= FIT_STRONG ? 'STRONG' : passed / known >= FIT_PARTIAL ? 'PARTIAL' : 'WEAK'
  // a company that pays nothing is not "missing data" for the dividend lens — it simply does not fit
  if (lens === 'DIVIDEND' && fit === 'NO_DATA' && checks.some((c) => c.code === 'DIV_YIELD' && c.value === 0)) fit = 'WEAK'
  return { lens, checks, passed, known, total, fit }
}

function context(i: LensInput, thresholds?: Partial<LensThresholds> | null): Ctx {
  const usable = hasFundamentals(i.fundamentals) && !isStale(i.fundamentals, i.today, FUNDAMENTALS_STALE_DAYS)
  return {
    i,
    t: resolveLensThresholds(thresholds),
    p: priceFacts(i.bars, i.today),
    f: usable ? i.fundamentals : null,
    fWhy: hasFundamentals(i.fundamentals) ? OLD_STATEMENTS : NO_STATEMENTS,
    financial: isFinancialSector(i.sector),
  }
}

export function evaluateLens(lens: Lens, input: LensInput, thresholds?: Partial<LensThresholds> | null): LensResult {
  return summarise(lens, BUILDERS[lens](context(input, thresholds)))
}

/** Every lens that applies to the instrument, in `LENSES` order. */
export function evaluateLenses(input: LensInput, thresholds?: Partial<LensThresholds> | null): LensResult[] {
  const ctx = context(input, thresholds)
  return applicableLenses(input.assetClass, input.market).map((lens) => summarise(lens, BUILDERS[lens](ctx)))
}

/* ───────────────────────────── market regime ───────────────────────────── */

export type MarketRegime = {
  market: RegimeMarket
  indexSymbol: string
  asOf: ISODate | null
  state: RegimeState
  checks: LensCheck[]
  passed: number
  known: number
}

export type RegimeInput = {
  market: RegimeMarket
  indexSymbol: string
  today: ISODate
  /** ascending closes of the index, ≈ 420 days */
  indexBars: LensBar[]
  /** latest VIX close — US only */
  vix?: { date: ISODate; close: number } | null
  /** how many of the owner's names in this market sit above their 200-day average */
  breadth?: { above: number; total: number } | null
}

export const TEN_MONTHS = 10

/** Mean of the last close of each of the last `months` calendar months (the current month included). */
export function monthEndAverage(bars: readonly LensBar[], months = TEN_MONTHS): number | null {
  const byMonth = new Map<string, number>()
  for (const b of bars) byMonth.set(monthKey(b.date), b.close)
  const closes = [...byMonth.values()]
  if (closes.length < months) return null
  const slice = closes.slice(-months)
  return slice.reduce((a, b) => a + b, 0) / months
}

/**
 * The state of a market as plain facts. It is a pace-setter, not a switch: the long-run evidence
 * for trend rules is that they soften the big falls, at the price of false alarms in sideways years.
 */
export function marketRegime(input: RegimeInput, thresholds?: Partial<LensThresholds> | null): MarketRegime {
  const t = resolveLensThresholds(thresholds)
  const p = priceFacts(input.indexBars, input.today)
  const tenMonth = monthEndAverage(input.indexBars.filter((b) => b.date <= input.today))
  const above200 = num(p.last) && num(p.sma200) ? p.last > p.sma200 : null
  const above10m = num(p.last) && num(tenMonth) ? p.last > tenMonth : null
  const breadthPct = input.breadth && input.breadth.total >= t.minUniverseForBreadth ? r2((input.breadth.above / input.breadth.total) * 100) : null

  const checks: LensCheck[] = [
    flag('REG_ABOVE_SMA200', { th: 'ดัชนีอยู่เหนือเส้นค่าเฉลี่ย 200 วัน', en: 'Index is above its 200-day average' }, above200, p.asOf, {
      th: 'ประวัติดัชนียังไม่ถึง 200 วันทำการ',
      en: 'Fewer than 200 trading days of index history',
    }),
    flag('REG_ABOVE_10M', { th: 'ดัชนีอยู่เหนือค่าเฉลี่ย 10 เดือน', en: 'Index is above its 10-month average' }, above10m, p.asOf, {
      th: 'ประวัติดัชนียังไม่ถึง 10 เดือน',
      en: 'Fewer than 10 months of index history',
    }),
    check({
      code: 'REG_DRAWDOWN',
      label: { th: `ดัชนีลงจากจุดสูงสุด 1 ปีไม่ถึง ${t.regimeDrawdownPct}%`, en: `Index is less than ${t.regimeDrawdownPct}% below its 1-year high` },
      value: p.fromHighPct,
      threshold: -t.regimeDrawdownPct,
      op: 'gt',
      unit: 'pct',
      asOf: p.asOf,
      unknown: SHORT_HISTORY,
    }),
  ]
  if (input.market === 'US')
    checks.push(
      check({
        code: 'REG_VIX',
        label: { th: `VIX (ดัชนีความกลัว) ต่ำกว่า ${t.regimeVixCalm}`, en: `VIX (the fear gauge) is below ${t.regimeVixCalm}` },
        value: input.vix?.close ?? null,
        threshold: t.regimeVixCalm,
        op: 'lt',
        unit: 'pts',
        asOf: input.vix?.date ?? null,
      }),
    )
  checks.push(
    check({
      code: 'REG_BREADTH',
      label: {
        th: `หุ้นในรายการของคุณอย่างน้อย ${t.regimeBreadthPct}% อยู่เหนือเส้น 200 วัน`,
        en: `${t.regimeBreadthPct}%+ of your names are above their 200-day average`,
      },
      value: breadthPct,
      threshold: t.regimeBreadthPct,
      op: 'gte',
      unit: 'pct',
      asOf: p.asOf,
      unknown: SMALL_LIST,
    }),
  )

  const drawdownOk = checks.find((c) => c.code === 'REG_DRAWDOWN')!.state !== 'FAIL'
  const state: RegimeState =
    above200 === null
      ? 'NO_DATA'
      : above200 && above10m !== false && drawdownOk
        ? 'UPTREND'
        : !above200 && above10m === false
          ? 'DOWNTREND'
          : 'CAUTION'
  return {
    market: input.market,
    indexSymbol: input.indexSymbol,
    asOf: p.asOf,
    state,
    checks,
    passed: checks.filter((c) => c.state === 'PASS').length,
    known: checks.filter((c) => c.state !== 'UNKNOWN').length,
  }
}
