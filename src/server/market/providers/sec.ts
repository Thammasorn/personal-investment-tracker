/**
 * SEC Thailand Open Data API v2 (ก.ล.ต., https://api.sec.or.th) — the OFFICIAL source for Thai
 * mutual funds (D-05). Needs a free subscription key: `SEC_API_KEY` (header
 * `Ocp-Apim-Subscription-Key`). Without a key this provider is simply not used.
 *
 *   profiles   /v2/fund/general-info/profiles        one row per share class; `fund_class_name=` and
 *                                                     `project_info=` (codes + names) both match substrings
 *   specs      /v2/fund/general-info/specifications  per class: RMF · SSF · TESG(X) · MM · FED …
 *   NAV        /v2/fund/daily-info/nav               `last_val` = NAV per unit
 *   dividends  /v2/fund/daily-info/dividend-history  book close (= XD) + pay date, per class
 *   factsheet  /v2/fund/factsheet/{risk-spectrum|fees|dividend-policy|urls}?latest=true
 *
 * What the data looks like in practice (probed 2026-12-08), and why this is not the primary
 * NAV source: NAVs arrive T+2 at best, some business days are missing, rows come unsorted, the
 * whole feed can lag by weeks (on 2026-12-08 the newest NAV was 2026-11-25), and coverage is
 * partial (2,172 of 5,057 registered share classes had a NAV for 2026-11-24; K-CASH and
 * SCBS&P500 had none at all). Where both sources have a day the values equal Finnomena's. So: Finnomena prices first, SEC
 * fills in when Finnomena fails, and SEC is the authority for the official facts (tax type,
 * risk level, fees, prospectus) — see `thaiFundProvider` in `./index`.
 *
 * Paging: `page_size` ≤ 100, `next_cursor` until empty. "No rows" is HTTP 204. Unknown query
 * keys are a 400 with `invalid: [...]`. Limit: 5,000 calls per 5 minutes per key.
 */
import { addDays, todayBkk, type ISODate } from '@/domain/dates'
import type { AssetClass, Market } from '@/domain/enums'
import type { InstrumentCandidate } from '../index'
import { assetClassFromAimc, deriveFundType, isTaxEligibleType } from './fund-classify'
import { fetchJson } from './http'
import {
  ProviderError,
  type ClosePoint,
  type DividendPoint,
  type InstrumentDetails,
  type MarketDataProvider,
  type ProviderInstrument,
} from './types'

const BASE = 'https://api.sec.or.th/v2/fund'
const MAX_PAGE = 100
/** A five-year NAV back-fill is ~13 pages; anything far beyond that is a runaway cursor. */
const MAX_PAGES = 40

export function secApiKey(): string | null {
  return process.env.SEC_API_KEY?.trim() || null
}

/* ───────────────────────────── response shapes (only what we read) ───────────────────────────── */

export type SecPage<T> = { message?: string; page_size?: number; next_cursor?: string; items?: T[] } | null

export type SecProfile = {
  proj_id?: string
  proj_abbr_name?: string
  proj_name_th?: string | null
  proj_name_en?: string | null
  comp_name_th?: string | null
  comp_name_en?: string | null
  fund_status?: string | null
  policy_desc?: string | null
  investment_policy_desc?: string | null
  feederfund_master_fund?: string | null
  fund_class_name?: string | null
  fund_class_tax_incentive_type?: string | null
  fund_class_isin_code?: string | null
  regis_date?: string | null
}

export type SecNav = { proj_id?: string; fund_class_name?: string; nav_date?: string; last_val?: number | null }

export type SecDividend = {
  class_abbr_name?: string | null
  book_close_date?: string | null
  dividend_date?: string | null
  dividend_value?: number | null
}

export type SecSpec = { fund_class_name?: string; spec_code?: string; spec_desc?: string }

export type SecRisk = { risk_spectrum?: string | null; risk_spectrum_desc?: string | null; start_date?: string | null }

export type SecFee = {
  fund_class_name?: string
  fee_type_desc?: string | null
  rate?: number | null
  actual_value?: number | null
  start_date?: string | null
}

export type SecDividendPolicy = { fund_class_name?: string; dividend_policy?: string | null }

export type SecUrl = { fund_class_name?: string; pdf_factsheet?: string | null; amc_url_factsheet?: string | null; as_of_date?: string | null }

/** Official facts kept on `instruments.meta.sec` and shown on the instrument page. */
export type SecFundFacts = {
  projId: string
  className: string
  nameEn?: string
  amcTh?: string
  amcEn?: string
  /** SEC's broad policy, Thai: ตราสารทุน · ตราสารหนี้ · ผสม · ทรัพย์สินทางเลือก · อื่น ๆ */
  policyType?: string
  feederFund?: string
  /** spec codes of the share class: RMF, SSF, TESG, TESGX, MM, FED, GF, IN … */
  specs: string[]
  riskLevel?: number
  riskDesc?: string
  /** % per year, maximum per prospectus (what the fund may charge) */
  feeMgmtPct?: number
  feeFrontPct?: number
  feeBackPct?: number
  /** % actually charged over the last factsheet period, all fees and expenses */
  expenseActualPct?: number
  paysDividend?: boolean
  factSheetUrl?: string
  prospectusUrl?: string
  /** date of the factsheet these numbers come from */
  asOf?: string
  isin?: string
}

/** The SEC's way of naming one share class: project id + class ('main' when there is only one). */
export type SecFundKey = { projId: string; className: string; symbol: string }

/* ───────────────────────────── parsing (pure) ───────────────────────────── */

const MAIN = 'main'

const isoDay = (s: string | null | undefined): ISODate | null => {
  const d = (s ?? '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null
}

const items = <T>(page: SecPage<T>): T[] => page?.items ?? []
const text = (s: string | null | undefined): string | undefined => s?.trim() || undefined
const num = (v: number | null | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** The code an investor knows: the class name, or the project abbreviation for a single-class fund. */
export function symbolOf(p: Pick<SecProfile, 'proj_abbr_name' | 'fund_class_name'>): string {
  const cls = p.fund_class_name?.trim()
  return cls && cls !== MAIN ? cls : (p.proj_abbr_name?.trim() ?? '')
}

export function keyOf(p: SecProfile): SecFundKey | null {
  const symbol = symbolOf(p)
  if (!p.proj_id || !symbol) return null
  return { projId: p.proj_id, className: p.fund_class_name?.trim() || MAIN, symbol }
}

/** `rows` filtered to one share class. Project-wide rows (no class) apply to every class. */
function forClass<T extends { fund_class_name?: string }>(rows: T[], className: string): T[] {
  const own = rows.filter((r) => r.fund_class_name === className)
  if (own.length > 0) return own
  return rows.filter((r) => !r.fund_class_name || r.fund_class_name === MAIN)
}

/** NAV per unit by date for one class, ascending (the API returns rows in no particular order). */
export function parseSecNav(page: SecPage<SecNav>, className: string, range: { from?: ISODate; to?: ISODate } = {}): ClosePoint[] {
  const byDate = new Map<ISODate, number>()
  for (const n of items(page)) {
    if ((n.fund_class_name ?? MAIN) !== className) continue
    const date = isoDay(n.nav_date)
    const close = num(n.last_val)
    if (!date || close === undefined || !(close > 0)) continue
    if ((range.from && date < range.from) || (range.to && date > range.to)) continue
    byDate.set(date, close)
  }
  return [...byDate].map(([date, close]) => ({ date, close })).sort((a, b) => (a.date < b.date ? -1 : 1))
}

/** Dividends of one class. The book-closing date is the XD date (same day Finnomena reports). */
export function parseSecDividends(
  page: SecPage<SecDividend>,
  key: Pick<SecFundKey, 'className' | 'symbol'>,
  range: { from?: ISODate; to?: ISODate } = {},
): DividendPoint[] {
  const mine = (cls: string | null | undefined) => {
    const c = cls?.trim()
    if (!c) return key.className === MAIN
    return c === key.symbol || c === key.className
  }
  const byXd = new Map<ISODate, DividendPoint>()
  for (const d of items(page)) {
    if (!mine(d.class_abbr_name)) continue
    const xdDate = isoDay(d.book_close_date)
    const amount = num(d.dividend_value)
    if (!xdDate || amount === undefined || !(amount > 0)) continue
    if ((range.from && xdDate < range.from) || (range.to && xdDate > range.to)) continue
    byXd.set(xdDate, { xdDate, payDate: isoDay(d.dividend_date), amount })
  }
  return [...byXd.values()].sort((a, b) => (a.xdDate < b.xdDate ? -1 : 1))
}

/** 'RS6' → 6. 'RS8+' and 'RS81' (the extra-risk sub-levels of 8) → 8. */
export function parseRiskSpectrum(s: string | null | undefined): number | null {
  const m = /^RS([1-8])/.exec((s ?? '').trim().toUpperCase())
  return m ? Number(m[1]) : null
}

/** Tax-saving type from SEC spec codes / descriptions, then the class's tax-incentive field, then the code. */
export function secFundType(specs: SecSpec[], profile: SecProfile): ReturnType<typeof deriveFundType> {
  const codes = specs.map((s) => s.spec_code ?? '').join(' ')
  const descs = [...specs.map((s) => s.spec_desc ?? ''), profile.fund_class_tax_incentive_type ?? ''].join(' ')
  const fromSec = deriveFundType(codes, descs)
  if (fromSec) return fromSec
  return deriveFundType(symbolOf(profile), profile.proj_name_th ?? '')
}

/** Asset class from the SEC policy type; a money-market spec wins. */
export function secAssetClass(policyType: string | null | undefined, specs: readonly string[] = []): AssetClass {
  if (specs.includes('MM')) return 'MONEY_MARKET'
  return assetClassFromAimc(null, policyType)
}

function feeOf(fees: SecFee[], label: RegExp): SecFee | undefined {
  return fees.find((f) => label.test(f.fee_type_desc ?? ''))
}

/** All factsheet responses of one fund → instrument details (MKT-04). */
export function parseSecDetails(input: {
  profile: SecProfile
  specs: SecPage<SecSpec>
  risk: SecPage<SecRisk>
  fees: SecPage<SecFee>
  dividendPolicy: SecPage<SecDividendPolicy>
  urls: SecPage<SecUrl>
}): InstrumentDetails {
  const key = keyOf(input.profile)
  if (!key) throw new ProviderError('SEC profile without project id', { provider: 'sec' })
  const p = input.profile
  const specs = forClass(items(input.specs), key.className)
  const specCodes = [...new Set(specs.map((s) => s.spec_code?.trim() ?? '').filter(Boolean))].sort()
  const risk = items(input.risk).find((r) => r.risk_spectrum)
  const riskLevel = parseRiskSpectrum(risk?.risk_spectrum)
  const fees = forClass(items(input.fees), key.className)
  const total = feeOf(fees, /\(Total Fee and Expense\)/i)
  const policy = forClass(items(input.dividendPolicy), key.className)[0]?.dividend_policy?.trim().toUpperCase()
  const url = forClass(items(input.urls), key.className)[0]
  const fundType = secFundType(specs, p)
  const policyType = text(p.policy_desc)

  const facts: SecFundFacts = { projId: key.projId, className: key.className, specs: specCodes }
  const put = <K extends keyof SecFundFacts>(k: K, v: SecFundFacts[K] | undefined | null) => {
    if (v !== undefined && v !== null && v !== '') facts[k] = v
  }
  put('nameEn', text(p.proj_name_en))
  put('amcTh', text(p.comp_name_th))
  put('amcEn', text(p.comp_name_en))
  put('policyType', policyType)
  put('feederFund', text(p.feederfund_master_fund))
  put('riskLevel', riskLevel)
  put('riskDesc', text(risk?.risk_spectrum_desc))
  put('feeMgmtPct', num(feeOf(fees, /\(Management Fee\)/i)?.rate))
  put('feeFrontPct', num(feeOf(fees, /\(Front-end Fee\)/i)?.rate))
  put('feeBackPct', num(feeOf(fees, /\(Back-end Fee\)/i)?.rate))
  put('expenseActualPct', num(total?.actual_value))
  if (policy === 'Y' || policy === 'N') facts.paysDividend = policy === 'Y'
  put('factSheetUrl', text(url?.pdf_factsheet))
  put('prospectusUrl', text(url?.amc_url_factsheet))
  put('asOf', isoDay(url?.as_of_date) ?? isoDay(total?.start_date) ?? isoDay(risk?.start_date))
  put('isin', text(p.fund_class_isin_code))

  return {
    name: text(p.proj_name_th),
    amc: text(p.comp_name_en) ?? null,
    category: policyType ?? null,
    riskLevel,
    fundType,
    taxEligible: isTaxEligibleType(fundType),
    assetClass: secAssetClass(policyType, specCodes),
    providerRef: { secProjId: key.projId, secClass: key.className },
    meta: { sec: facts },
  }
}

/** A type-ahead candidate out of a profile row (risk level and specs come with `details`). */
export function candidateFromProfile(p: SecProfile): InstrumentCandidate | null {
  const key = keyOf(p)
  if (!key) return null
  const fundType = deriveFundType(key.symbol, `${p.proj_name_th ?? ''} ${p.fund_class_tax_incentive_type ?? ''}`)
  return {
    symbol: key.symbol,
    market: 'TH_FUND',
    name: text(p.proj_name_th) ?? key.symbol,
    currency: 'THB',
    assetClass: secAssetClass(p.policy_desc),
    amc: text(p.comp_name_en) ?? null,
    category: text(p.policy_desc) ?? null,
    fundType,
    taxEligible: isTaxEligibleType(fundType),
    providerRef: { secProjId: key.projId, secClass: key.className },
    source: 'sec',
  }
}

/** Ranks profiles for a query: exact code, code prefix, code contains, then name. Registered funds only. */
export function rankProfiles(profiles: SecProfile[], query: string, limit = 20): SecProfile[] {
  const q = query.trim().toLowerCase()
  const scored: { p: SecProfile; score: number; code: string }[] = []
  for (const p of profiles) {
    if (p.fund_status && p.fund_status !== 'Registered') continue
    const code = symbolOf(p).toLowerCase()
    if (!code) continue
    const score = code === q ? 0 : code.startsWith(q) ? 1 : code.includes(q) ? 2 : 3
    scored.push({ p, score, code })
  }
  scored.sort((a, b) => a.score - b.score || a.code.length - b.code.length || a.code.localeCompare(b.code))
  return scored.slice(0, limit).map((s) => s.p)
}

/* ───────────────────────────── HTTP ───────────────────────────── */

function secUrl(path: string, params: Record<string, string | undefined>): string {
  const u = new URL(`${BASE}${path}`)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v)
  return u.toString()
}

async function secGet<T>(path: string, params: Record<string, string | undefined>): Promise<SecPage<T>> {
  const key = secApiKey()
  if (!key) throw new ProviderError('SEC_API_KEY is not set', { provider: 'sec' })
  return fetchJson<SecPage<T>>(secUrl(path, { ...params, page_size: String(MAX_PAGE) }), {
    timeoutMs: 20_000,
    headers: { 'Ocp-Apim-Subscription-Key': key },
  })
}

/** Every page of a list, concatenated into one page. */
async function secGetAll<T>(path: string, params: Record<string, string | undefined>): Promise<SecPage<T>> {
  const all: T[] = []
  let cursor: string | undefined
  for (let n = 0; n < MAX_PAGES; n++) {
    const page = await secGet<T>(path, { ...params, next_cursor: cursor })
    all.push(...items(page))
    cursor = page?.next_cursor || undefined
    if (!cursor) break
  }
  return { items: all }
}

/* ───────────────────────────── fund look-up (cached) ───────────────────────────── */

const PROFILE_TTL_MS = 24 * 3_600_000
const g = globalThis as unknown as { __ptSecProfiles?: Map<string, { at: number; value: SecProfile | null }> }
const profileCache = (g.__ptSecProfiles ??= new Map())

/**
 * The row whose code is exactly `code`. Both profile filters match SUBSTRINGS ("SCBSFF" also
 * finds every SCBSFFPLUS class), so the answer is picked here: the class whose code matches,
 * else the single-class project with that abbreviation; registered funds first.
 */
export function pickProfile(rows: readonly SecProfile[], code: string): SecProfile | null {
  const k = code.trim().toUpperCase()
  const exact = rows.filter((p) => symbolOf(p).toUpperCase() === k)
  return exact.find((p) => p.fund_status === 'Registered') ?? exact[0] ?? null
}

/** The profile row of a share class by its code (class name, or project abbreviation). */
export async function findProfile(code: string): Promise<SecProfile | null> {
  const k = code.trim().toUpperCase()
  const hit = profileCache.get(k)
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.value
  let value = pickProfile(items(await secGet<SecProfile>('/general-info/profiles', { fund_class_name: code.trim() })), code)
  value ??= pickProfile(items(await secGet<SecProfile>('/general-info/profiles', { project_info: code.trim() })), code)
  if (profileCache.size > 2_000) profileCache.clear()
  profileCache.set(k, { at: Date.now(), value })
  return value
}

/** Project id + class of an instrument: stored on `providerRef` after the first look-up. */
async function fundKey(inst: ProviderInstrument): Promise<SecFundKey> {
  const { secProjId, secClass } = inst.providerRef
  if (secProjId) return { projId: secProjId, className: secClass || MAIN, symbol: inst.symbol }
  const code = inst.providerRef.finnomenaCode ?? inst.symbol
  const key = keyOf((await findProfile(code)) ?? {})
  if (!key) throw new ProviderError(`ไม่พบกองทุน ${code} ในฐานข้อมูล ก.ล.ต.`, { provider: 'sec' })
  return key
}

const navParams = (key: SecFundKey, from: ISODate, to: ISODate) => ({
  proj_id: key.projId,
  fund_class_name: key.className === MAIN ? undefined : key.className,
  start_nav_date: from,
  end_nav_date: to,
})

/* ───────────────────────────── provider ───────────────────────────── */

export const secProvider: MarketDataProvider = {
  id: 'sec',

  async history(inst, from, to) {
    const key = await fundKey(inst)
    const page = await secGetAll<SecNav>('/daily-info/nav', navParams(key, from, to))
    return { closes: parseSecNav(page, key.className, { from, to }), dividends: [] }
  },

  async quote(inst) {
    // the SEC feed runs days to weeks behind — look back further than for a live source
    const today = todayBkk()
    const { closes } = await this.history(inst, addDays(today, -45), today)
    return closes.at(-1) ?? null
  },

  async dividends(inst, from, to) {
    const key = await fundKey(inst)
    // this endpoint rejects date filters; a fund has a few dozen events at most
    const page = await secGetAll<SecDividend>('/daily-info/dividend-history', { proj_id: key.projId })
    return parseSecDividends(page, key, { from, to })
  },

  async search(query, opts: { market?: Market; limit?: number } = {}) {
    if (opts.market && opts.market !== 'TH_FUND') return []
    const q = query.trim()
    if (q.length < 2) return []
    const page = await secGet<SecProfile>('/general-info/profiles', { project_info: q, fund_status: 'Registered' })
    return rankProfiles(items(page), q, opts.limit ?? 20).flatMap((p) => candidateFromProfile(p) ?? [])
  },

  async details(inst) {
    const key = await fundKey(inst)
    const profile = (await findProfile(key.symbol)) ?? (await findProfile(inst.symbol))
    if (!profile) return null
    const factsheet = { proj_id: key.projId, latest: 'true' }
    const [specs, risk, fees, dividendPolicy, urls] = await Promise.all([
      secGet<SecSpec>('/general-info/specifications', { proj_id: key.projId }),
      secGet<SecRisk>('/factsheet/risk-spectrum', factsheet),
      secGetAll<SecFee>('/factsheet/fees', factsheet),
      secGet<SecDividendPolicy>('/factsheet/dividend-policy', factsheet),
      secGet<SecUrl>('/factsheet/urls', { proj_id: key.projId }),
    ])
    return parseSecDetails({ profile, specs, risk, fees, dividendPolicy, urls })
  },
}
