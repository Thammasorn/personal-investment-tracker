/**
 * Risk model of a goal's money (GOAL-09, proposed). Pure — no IO.
 *
 * Every holding falls into a broad risk group (Thai stocks, foreign stocks, mixed, bonds,
 * cash-like, other). Each group starts from a capital-market assumption (long-run expected
 * return + volatility, `DEFAULT_CMA`, overridable in Settings) and is then nudged toward the
 * history of the holdings actually owned in that group:
 *   vol    = (1 − w)·vol_cma + w·vol_hist                       w = ½ · min(1, months / 36)
 *   return = ret_cma + ¼ · min(1, months / 36) · clamp(ret_hist − ret_cma, ±3 pp)
 * Volatility trusts history more than return does — past volatility says a lot about the
 * future one, a past return very little. The groups combine with a fixed correlation matrix.
 */
import { addMonths, monthKey, type ISODate } from './dates'
import { DEFAULT_CMA, GOAL_RISK_CAPS, RISK_GROUP_CORRELATION } from './defaults'
import { RISK_GROUPS, type AssetClass, type Currency, type Market, type RiskGroup } from './enums'

export type Assumption = { returnPct: number; volPct: number }
export type Cma = Record<RiskGroup, Assumption>
export type CmaOverrides = Partial<Record<RiskGroup, Partial<Assumption>>>

/** months of history after which it gets its full say */
export const HISTORY_FULL_MONTHS = 36
/** fewer months than this → history is ignored */
export const HISTORY_MIN_MONTHS = 12
const HIST_VOL_WEIGHT = 0.5
const HIST_RETURN_WEIGHT = 0.25
const HIST_RETURN_CLAMP = 3

/** growth assets for the "what if the mix were X % growth" view */
export const GROWTH_GROUPS: readonly RiskGroup[] = ['EQUITY_TH', 'EQUITY_INTL', 'MIXED', 'OTHER']
export const DEFENSIVE_GROUPS: readonly RiskGroup[] = ['BOND', 'CASH_LIKE']

const FOREIGN = /global|world|\bus\b|u\.s\.|america|asia|china|japan|europe|india|vietnam|korea|taiwan|emerging|foreign|international|ต่างประเทศ|ทั่วโลก/i
/** listed property / infrastructure trusts on the SET behave more like real assets than stocks */
const LISTED_REAL_ASSET = /reit|property fund|infrastructure fund|leasehold/i
const REAL_ASSET = /property|reit|infrastructure|commodit|gold|oil|precious|อสังหา|โครงสร้างพื้นฐาน|ทองคำ|น้ำมัน|สินค้าโภคภัณฑ์/i

/** Which risk group a holding belongs to. `category`: the AIMC category of a Thai fund, the sector of a stock. */
export function riskGroupOf(i: { assetClass: AssetClass; market: Market; currency: Currency; category?: string | null }): RiskGroup {
  switch (i.assetClass) {
    case 'EQUITY':
    case 'ETF':
      if (i.market === 'US' || i.currency === 'USD') return 'EQUITY_INTL'
      if (i.market === 'SET' || i.market === 'MAI') return LISTED_REAL_ASSET.test(i.category ?? '') ? 'OTHER' : 'EQUITY_TH'
      return 'EQUITY_TH'
    case 'FUND_EQUITY': {
      const c = i.category ?? ''
      if (REAL_ASSET.test(c)) return 'OTHER'
      return FOREIGN.test(c) || i.currency === 'USD' ? 'EQUITY_INTL' : 'EQUITY_TH'
    }
    case 'FUND_MIXED':
      return 'MIXED'
    case 'FUND_FIXED_INCOME':
      return 'BOND'
    case 'FUND_SHORT_BOND':
    case 'MONEY_MARKET':
    case 'DEPOSIT':
    case 'CASH':
      return 'CASH_LIKE'
    default:
      return 'OTHER'
  }
}

/** The defaults with the user's overrides on top (bad numbers are ignored). */
export function resolveCma(overrides?: CmaOverrides | null): Cma {
  const out = {} as Cma
  for (const g of RISK_GROUPS) {
    const o = overrides?.[g]
    const ok = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
    out[g] = {
      returnPct: ok(o?.returnPct, -20, 30) ? o.returnPct : DEFAULT_CMA[g].returnPct,
      volPct: ok(o?.volPct, 0, 80) ? o.volPct : DEFAULT_CMA[g].volPct,
    }
  }
  return out
}

export type SeriesPoint = { date: ISODate; close: number }
export type GroupHistory = {
  /** months of usable history */
  months: number
  /** annualised volatility of the monthly returns, % (null = too short) */
  volPct: number | null
  /** annualised (geometric) return, % (null = too short) */
  returnPct: number | null
}

const NO_HISTORY: GroupHistory = { months: 0, volPct: null, returnPct: null }

/**
 * History of a group "as held today": each month's return is the current-weight average of the
 * members' month-end to month-end returns (members without both closes that month are left out;
 * a month where less than half of the weight has data is skipped). Closes in THB. Uses the
 * `maxMonths` complete months before the month of `asOf`.
 */
export function sleeveHistory(
  members: { weight: number; points: readonly SeriesPoint[] }[],
  asOf: ISODate,
  maxMonths = HISTORY_FULL_MONTHS,
): GroupHistory {
  const total = members.reduce((a, m) => a + Math.max(0, m.weight), 0)
  if (total <= 0) return NO_HISTORY
  const ends = members.map((m) => {
    const map = new Map<string, number>()
    for (const p of [...m.points].sort((a, b) => (a.date < b.date ? -1 : 1))) if (p.date <= asOf && p.close > 0) map.set(monthKey(p.date), p.close)
    return map
  })
  const anchor = `${monthKey(asOf)}-01`
  const rets: number[] = []
  for (let i = maxMonths; i >= 1; i--) {
    const month = monthKey(addMonths(anchor, -i))
    const prev = monthKey(addMonths(anchor, -i - 1))
    let sum = 0
    let covered = 0
    members.forEach((m, k) => {
      const end = ends[k]!.get(month)
      const start = ends[k]!.get(prev)
      if (end && start && m.weight > 0) {
        sum += m.weight * (end / start - 1)
        covered += m.weight
      }
    })
    if (covered >= total / 2) rets.push(sum / covered)
  }
  if (rets.length < HISTORY_MIN_MONTHS) return { ...NO_HISTORY, months: rets.length }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1)
  const growth = rets.reduce((a, r) => a * (1 + r), 1)
  return {
    months: rets.length,
    volPct: round2(Math.sqrt(variance) * Math.sqrt(12) * 100),
    returnPct: round2((growth ** (12 / rets.length) - 1) * 100),
  }
}

export type GroupAssumption = Assumption & {
  group: RiskGroup
  /** the starting assumption */
  cma: Assumption
  hist: GroupHistory | null
  /** how much the history moved the volatility (0…½) */
  histWeight: number
}

/** The CMA of a group nudged toward its history (see the file header). */
export function blendGroup(group: RiskGroup, cma: Assumption, hist: GroupHistory | null): GroupAssumption {
  if (!hist || hist.volPct === null || hist.returnPct === null || hist.months < HISTORY_MIN_MONTHS) {
    return { group, ...cma, cma, hist, histWeight: 0 }
  }
  const trust = Math.min(1, hist.months / HISTORY_FULL_MONTHS)
  const w = HIST_VOL_WEIGHT * trust
  const tilt = Math.max(-HIST_RETURN_CLAMP, Math.min(HIST_RETURN_CLAMP, hist.returnPct - cma.returnPct))
  return {
    group,
    returnPct: round2(cma.returnPct + HIST_RETURN_WEIGHT * trust * tilt),
    volPct: round2((1 - w) * cma.volPct + w * hist.volPct),
    cma,
    hist,
    histWeight: round2(w),
  }
}

export type MixItem = { group: RiskGroup; weightPct: number }

/** Weights normalised to 100, zero weights dropped, in `RISK_GROUPS` order. */
export function normalizeMix(mix: readonly MixItem[]): MixItem[] {
  const by = new Map<RiskGroup, number>()
  for (const m of mix) if (m.weightPct > 0) by.set(m.group, (by.get(m.group) ?? 0) + m.weightPct)
  const total = [...by.values()].reduce((a, b) => a + b, 0)
  if (total <= 0) return []
  return RISK_GROUPS.filter((g) => by.has(g)).map((g) => ({ group: g, weightPct: (by.get(g)! / total) * 100 }))
}

/** Expected return (weighted) and volatility (with the correlations) of a mix, % a year. */
export function portfolioMoments(
  mix: readonly MixItem[],
  groups: Record<RiskGroup, Assumption>,
  corr: readonly (readonly number[])[] = RISK_GROUP_CORRELATION,
): Assumption {
  const w = normalizeMix(mix)
  let ret = 0
  let variance = 0
  for (const a of w) {
    const ia = RISK_GROUPS.indexOf(a.group)
    ret += (a.weightPct / 100) * groups[a.group].returnPct
    for (const b of w) {
      const ib = RISK_GROUPS.indexOf(b.group)
      variance += (a.weightPct / 100) * (b.weightPct / 100) * groups[a.group].volPct * groups[b.group].volPct * (corr[ia]?.[ib] ?? 0)
    }
  }
  return { returnPct: round2(ret), volPct: round2(Math.sqrt(Math.max(0, variance))) }
}

/** GOAL-09: the highest yearly volatility (%) that is "not too risky" for this goal. */
/**
 * GOAL-02 ↔ GOAL-09: the user's expected return is the one assumption of a goal. To compare other
 * mixes under that view, every group's return moves by the same `offset` (user − model), so the
 * current mix reproduces the user's return and the differences between mixes stay the model's.
 */
export function shiftAssumptions<K extends string>(groups: Record<K, Assumption>, offset: number): Record<K, Assumption> {
  return Object.fromEntries(Object.entries<Assumption>(groups).map(([k, a]) => [k, { ...a, returnPct: a.returnPct + offset }])) as Record<K, Assumption>
}

export function riskCapPct(riskLevel: number | null | undefined, monthsLeft: number): number {
  const level = riskLevel && riskLevel >= 1 && riskLevel <= 5 ? Math.round(riskLevel) : 3
  const profile = GOAL_RISK_CAPS.byProfile[level] ?? GOAL_RISK_CAPS.byProfile[3]!
  const horizon = GOAL_RISK_CAPS.byMonthsLeft.find((h) => monthsLeft <= h.maxMonths)?.volPct ?? Infinity
  return Math.min(profile, horizon)
}

/** a mix this close above the cap still counts as within it (the inputs are estimates) */
export const RISK_CAP_TOLERANCE_PCT = 1

/** GOAL-09: does a yearly volatility go beyond the goal's cap (with the tolerance)? */
export function isOverCap(volPct: number, capPct: number): boolean {
  return volPct > capPct + RISK_CAP_TOLERANCE_PCT
}

/** Share of growth assets (stocks, mixed funds, other) in a mix, %. */
export function growthPct(mix: readonly MixItem[]): number {
  return round2(normalizeMix(mix).reduce((a, m) => a + (GROWTH_GROUPS.includes(m.group) ? m.weightPct : 0), 0))
}

const DEFAULT_GROWTH: MixItem[] = [
  { group: 'EQUITY_INTL', weightPct: 60 },
  { group: 'EQUITY_TH', weightPct: 40 },
]
const DEFAULT_DEFENSIVE: MixItem[] = [
  { group: 'BOND', weightPct: 50 },
  { group: 'CASH_LIKE', weightPct: 50 },
]

/**
 * What-if: the same mix with `target` % in growth assets — growth groups and defensive groups
 * are each scaled in proportion (a missing side takes a plain default split). Mechanical only:
 * it never says which fund or stock to hold.
 */
export function shiftMix(mix: readonly MixItem[], target: number): MixItem[] {
  const w = normalizeMix(mix)
  const t = Math.max(0, Math.min(100, target))
  const side = (groups: readonly RiskGroup[], fallback: MixItem[]) => {
    const items = w.filter((m) => groups.includes(m.group))
    return items.length ? items : fallback
  }
  const scale = (items: MixItem[], share: number) => {
    const total = items.reduce((a, m) => a + m.weightPct, 0)
    return items.map((m) => ({ group: m.group, weightPct: (m.weightPct / total) * share }))
  }
  return normalizeMix([...scale(side(GROWTH_GROUPS, DEFAULT_GROWTH), t), ...scale(side(DEFENSIVE_GROUPS, DEFAULT_DEFENSIVE), 100 - t)])
}

/** A bad year that comes about once in 20 years (5th percentile of a one-year return), %. */
export function badYearPct(a: Assumption): number {
  const { mu, sigma } = logParams(a)
  return round2((Math.exp(mu - 1.645 * sigma) - 1) * 100)
}

/** Yearly log-return parameters with the given arithmetic mean and volatility. */
export function logParams(a: Assumption): { mu: number; sigma: number } {
  const m = 1 + a.returnPct / 100
  if (m <= 0) return { mu: Math.log(1e-6), sigma: 0 }
  const s2 = Math.log(1 + (a.volPct / 100) ** 2 / (m * m))
  return { mu: Math.log(m) - s2 / 2, sigma: Math.sqrt(s2) }
}

function round2(x: number): number {
  return Math.round(x * 100) / 100
}
