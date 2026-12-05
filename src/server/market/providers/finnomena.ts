/**
 * Finnomena public fund API (D-05: unofficial, no SLA, personal use only) — Thai mutual funds.
 *   list        /fn3/api/fund/public/list                         ≈3,650 active share classes
 *   categories  /fn3/api/fund/v2/public/categories                AIMC category names
 *   NAV         /fn3/api/fund/v2/public/funds/{id}/nav/q?range=   1M|3M|6M|1Y|3Y|5Y|MAX
 *   facts       /fn3/api/fund/v2/public/funds/{id}                risk level, fees, AMC, policy (MKT-04)
 *   dividends   /fn3/api/fund/v2/public/funds/{id}/dividend       XD + pay date (MKT-03)
 * `{id}` may be the Morningstar-style id (F00001NJ4V) or the short code; ids are preferred
 * because some codes contain '/', '&' or brackets.
 */
import { addDays, diffDays, todayBkk, type ISODate } from '@/domain/dates'
import type { Market } from '@/domain/enums'
import type { InstrumentCandidate } from '../index'
import { assetClassFromAimc, deriveFundType, fundTypeFromProvider, isTaxEligibleType } from './fund-classify'
import { errorMessage, fetchJson } from './http'
import {
  ProviderError,
  type ClosePoint,
  type DividendPoint,
  type InstrumentDetails,
  type MarketDataProvider,
  type ProviderInstrument,
} from './types'

const BASE = 'https://www.finnomena.com/fn3/api/fund'

/* ───────────────────────────── response shapes (only what we read) ───────────────────────────── */

export type FinnomenaListItem = { id?: string; short_code?: string; name_th?: string; aimc_category_id?: string }

export type FinnomenaCategoriesResponse = {
  status?: boolean
  data?: {
    aimc_category_id?: string
    name_en?: string
    name_th?: string
    sub_categories?: { aimc_category_id?: string; name_en?: string; name_th?: string }[]
  }[]
}

type Envelope<T> = { status?: boolean; error_message?: string; data?: T }

export type FinnomenaNavResponse = Envelope<{ fund_id?: string; short_code?: string; navs?: { date?: string; value?: number }[] }>

export type FinnomenaDividendResponse = Envelope<{
  dividends?: { xd_date?: string; pay_date?: string | null; value?: string | number }[]
}>

export type FinnomenaDetailResponse = Envelope<{
  fund_id?: string
  short_code?: string
  name_en?: string
  name_th?: string
  aimc_category_name_en?: string
  aimc_category_name_th?: string
  aimc_broad_category_name_en?: string
  investment_strategy?: string
  risk_spectrum?: string
  risk_level?: number | null
  exchange_rate_risk_spectrum?: string
  minimum_initial?: number | null
  real_front_end_fee?: number | null
  real_back_end_fee?: number | null
  real_management_fee?: number | null
  net_expense_ratio?: number | null
  tax_saving_fund?: string | null
  fund_tax_type?: string | null
  dividend_policy?: string
  fund_fact_sheet?: string
  inception_date?: string
  amc_name_en?: string
  main_feeder_fund?: string
  sec_is_active?: boolean
}>

/* ───────────────────────────── parsing (pure) ───────────────────────────── */

export type FinnomenaFund = { id: string; code: string; nameTh: string; categoryId: string | null }
export type AimcCategory = { id: string; nameEn: string; nameTh: string; broadEn: string; broadTh: string }

export function parseFundList(json: unknown): FinnomenaFund[] {
  if (!Array.isArray(json)) throw new ProviderError('unexpected fund list response', { provider: 'finnomena' })
  const out: FinnomenaFund[] = []
  for (const raw of json as FinnomenaListItem[]) {
    const code = raw?.short_code?.trim()
    if (!raw?.id || !code) continue
    out.push({ id: raw.id, code, nameTh: raw.name_th?.trim() || code, categoryId: raw.aimc_category_id || null })
  }
  return out
}

export function parseCategories(json: FinnomenaCategoriesResponse): Map<string, AimcCategory> {
  const out = new Map<string, AimcCategory>()
  for (const broad of json.data ?? []) {
    for (const sub of broad.sub_categories ?? []) {
      if (!sub.aimc_category_id) continue
      out.set(sub.aimc_category_id, {
        id: sub.aimc_category_id,
        nameEn: sub.name_en?.trim() ?? '',
        nameTh: sub.name_th?.trim() ?? '',
        broadEn: broad.name_en?.trim() ?? '',
        broadTh: broad.name_th?.trim() ?? '',
      })
    }
  }
  return out
}

const isoDay = (s: string | null | undefined): ISODate | null => {
  const d = (s ?? '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null
}

function unwrap<T>(json: Envelope<T>, what: string): T {
  if (json.status === false || !json.data) {
    throw new ProviderError(json.error_message ?? `no ${what} in response`, { provider: 'finnomena' })
  }
  return json.data
}

/** NAV per unit by date (the API stamps dates at 00:00 UTC of the Thai business day). */
export function parseNav(json: FinnomenaNavResponse, range: { from?: ISODate; to?: ISODate } = {}): ClosePoint[] {
  const byDate = new Map<ISODate, number>()
  for (const n of unwrap(json, 'NAV').navs ?? []) {
    const date = isoDay(n.date)
    if (!date || typeof n.value !== 'number' || !(n.value > 0)) continue
    if ((range.from && date < range.from) || (range.to && date > range.to)) continue
    byDate.set(date, n.value)
  }
  return [...byDate].map(([date, close]) => ({ date, close })).sort((a, b) => (a.date < b.date ? -1 : 1))
}

export function parseFundDividends(json: FinnomenaDividendResponse, range: { from?: ISODate; to?: ISODate } = {}): DividendPoint[] {
  const out: DividendPoint[] = []
  for (const d of unwrap(json, 'dividends').dividends ?? []) {
    const xdDate = isoDay(d.xd_date)
    const amount = Number(d.value)
    if (!xdDate || !(amount > 0)) continue
    if ((range.from && xdDate < range.from) || (range.to && xdDate > range.to)) continue
    out.push({ xdDate, payDate: isoDay(d.pay_date), amount })
  }
  return out.sort((a, b) => (a.xdDate < b.xdDate ? -1 : 1))
}

const num = (v: number | null | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** Fund facts for `instruments` columns + `meta` (MKT-04). */
export function parseFundDetail(json: FinnomenaDetailResponse): InstrumentDetails {
  const d = unwrap(json, 'fund detail')
  const code = d.short_code ?? ''
  const fundType = fundTypeFromProvider(d.fund_tax_type) ?? deriveFundType(code, d.name_th ?? '')
  const category = d.aimc_category_name_en?.trim() || null
  const meta: InstrumentDetails['meta'] = {}
  const put = (k: string, v: unknown) => {
    if (v !== undefined && v !== null && v !== '') meta[k] = v
  }
  put('policy', d.investment_strategy?.trim())
  put('feeFrontPct', num(d.real_front_end_fee))
  put('feeBackPct', num(d.real_back_end_fee))
  put('feeMgmtPct', num(d.real_management_fee))
  put('expenseRatioPct', num(d.net_expense_ratio))
  put('dividendPolicy', d.dividend_policy?.trim())
  put('nameEn', d.name_en?.trim())
  put('categoryTh', d.aimc_category_name_th?.trim())
  put('broadCategory', d.aimc_broad_category_name_en?.trim())
  put('riskSpectrum', d.risk_spectrum?.trim())
  put('fxHedging', d.exchange_rate_risk_spectrum?.trim())
  put('taxSavingFund', d.tax_saving_fund?.trim())
  put('feederFund', d.main_feeder_fund?.trim())
  put('minimumInitial', num(d.minimum_initial))
  put('factSheetUrl', d.fund_fact_sheet?.trim())
  put('inceptionDate', isoDay(d.inception_date))
  if (typeof d.sec_is_active === 'boolean') meta.secActive = d.sec_is_active
  return {
    name: d.name_th?.trim() || undefined,
    amc: d.amc_name_en?.trim() || null,
    category,
    riskLevel: num(d.risk_level) ?? null,
    fundType,
    taxEligible: isTaxEligibleType(fundType),
    assetClass: assetClassFromAimc(category, d.aimc_broad_category_name_en),
    providerRef: { finnomenaId: d.fund_id, finnomenaCode: d.short_code },
    meta,
  }
}

/** A search / peer candidate out of a list row (risk level and AMC only come with the detail call). */
export function candidateFromFund(fund: FinnomenaFund, categories: ReadonlyMap<string, AimcCategory>): InstrumentCandidate {
  const cat = fund.categoryId ? categories.get(fund.categoryId) : undefined
  const fundType = deriveFundType(fund.code, fund.nameTh)
  return {
    symbol: fund.code,
    market: 'TH_FUND',
    name: fund.nameTh,
    currency: 'THB',
    assetClass: assetClassFromAimc(cat?.nameEn, cat?.broadEn),
    category: cat?.nameEn || null,
    fundType,
    taxEligible: isTaxEligibleType(fundType),
    providerRef: { finnomenaId: fund.id, finnomenaCode: fund.code },
    source: 'finnomena',
  }
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9&฀-๿]/g, '')

/** Ranks funds for a type-ahead query: exact code, code prefix, code contains, then name contains. */
export function searchFunds(funds: readonly FinnomenaFund[], query: string, limit = 20): FinnomenaFund[] {
  const q = query.trim().toLowerCase()
  const qs = squash(q)
  if (!q) return []
  const scored: { fund: FinnomenaFund; score: number }[] = []
  for (const fund of funds) {
    const code = fund.code.toLowerCase()
    const codeS = squash(code)
    let score = -1
    if (code === q || (qs && codeS === qs)) score = 0
    else if (code.startsWith(q) || (qs && codeS.startsWith(qs))) score = 1
    else if (code.includes(q) || (qs.length >= 2 && codeS.includes(qs))) score = 2
    else if (fund.nameTh.toLowerCase().includes(q)) score = 3
    if (score >= 0) scored.push({ fund, score })
  }
  scored.sort((a, b) => a.score - b.score || a.fund.code.length - b.fund.code.length || a.fund.code.localeCompare(b.fund.code))
  return scored.slice(0, limit).map((s) => s.fund)
}

/** Smallest NAV range that still covers `from`. */
export function navRangeFor(from: ISODate, today: ISODate): '1M' | '3M' | '6M' | '1Y' | '3Y' | '5Y' | 'MAX' {
  const days = diffDays(from, today)
  if (days <= 27) return '1M'
  if (days <= 88) return '3M'
  if (days <= 178) return '6M'
  if (days <= 360) return '1Y'
  if (days <= 1090) return '3Y'
  if (days <= 1820) return '5Y'
  return 'MAX'
}

/* ───────────────────────────── fund catalogue (cached) ───────────────────────────── */

export type FundCatalogue = {
  at: number
  funds: FinnomenaFund[]
  byCode: Map<string, FinnomenaFund>
  byId: Map<string, FinnomenaFund>
  categories: Map<string, AimcCategory>
}

export function buildCatalogue(funds: FinnomenaFund[], categories: Map<string, AimcCategory>, at = Date.now()): FundCatalogue {
  return {
    at,
    funds,
    byCode: new Map(funds.map((f) => [f.code.toUpperCase(), f])),
    byId: new Map(funds.map((f) => [f.id, f])),
    categories,
  }
}

/** The list changes a few times a month; half a day keeps searches instant without going stale. */
const CATALOGUE_TTL_MS = 12 * 3_600_000
/** After a failed refresh, wait before asking again (searches would otherwise retry on every keystroke). */
const CATALOGUE_RETRY_MS = 60_000

const g = globalThis as unknown as {
  __ptFundCatalogue?: { value?: FundCatalogue; loading?: Promise<FundCatalogue>; failedAt?: number; error?: string }
}
const cache = (g.__ptFundCatalogue ??= {})

async function loadCatalogue(): Promise<FundCatalogue> {
  const [list, cats] = await Promise.all([
    fetchJson<unknown>(`${BASE}/public/list`, { timeoutMs: 20_000 }),
    fetchJson<FinnomenaCategoriesResponse>(`${BASE}/v2/public/categories`, { timeoutMs: 20_000 }).catch((err) => {
      // category names rarely change — an old copy is better than no fund search at all
      if (cache.value) return null
      throw err
    }),
  ])
  const funds = parseFundList(list)
  if (funds.length === 0) throw new ProviderError('fund list is empty', { provider: 'finnomena' })
  return buildCatalogue(funds, cats ? parseCategories(cats) : cache.value!.categories)
}

/** The fund list + AIMC categories, from memory when fresh. A stale copy survives a failed refresh. */
export async function getFundCatalogue(): Promise<FundCatalogue> {
  const fresh = cache.value && Date.now() - cache.value.at < CATALOGUE_TTL_MS
  if (fresh) return cache.value!
  if (cache.failedAt && Date.now() - cache.failedAt < CATALOGUE_RETRY_MS) {
    if (cache.value) return cache.value
    throw new ProviderError(cache.error ?? 'fund list unavailable', { provider: 'finnomena', retryable: true })
  }
  cache.loading ??= loadCatalogue()
    .then((value) => {
      cache.value = value
      cache.failedAt = undefined
      return value
    })
    .catch((err) => {
      cache.failedAt = Date.now()
      cache.error = errorMessage(err)
      if (cache.value) return cache.value
      throw err
    })
    .finally(() => {
      cache.loading = undefined
    })
  return cache.loading
}

export function fundCatalogueStatus(): { loadedAt: Date | null; funds: number; error: string | null } {
  return {
    loadedAt: cache.value ? new Date(cache.value.at) : null,
    funds: cache.value?.funds.length ?? 0,
    error: cache.failedAt ? (cache.error ?? 'failed') : null,
  }
}

/** Id (preferred) or code to put in a fund URL. */
async function fundRef(inst: ProviderInstrument): Promise<string> {
  if (inst.providerRef.finnomenaId) return inst.providerRef.finnomenaId
  const code = inst.providerRef.finnomenaCode ?? inst.symbol
  const known = await getFundCatalogue()
    .then((c) => c.byCode.get(code.toUpperCase()))
    .catch(() => undefined)
  return known?.id ?? code
}

const fundUrl = (ref: string, tail = '') => `${BASE}/v2/public/funds/${encodeURIComponent(ref)}${tail}`

const detailCache = new Map<string, { at: number; value: InstrumentDetails }>()
const DETAIL_TTL_MS = 24 * 3_600_000

/** Fund facts by id or code, memoised for a day (peer look-ups ask for many of them). */
export async function fetchFundDetail(ref: string): Promise<InstrumentDetails> {
  const hit = detailCache.get(ref)
  if (hit && Date.now() - hit.at < DETAIL_TTL_MS) return hit.value
  const value = parseFundDetail(await fetchJson<FinnomenaDetailResponse>(fundUrl(ref)))
  if (detailCache.size > 2_000) detailCache.clear()
  detailCache.set(ref, { at: Date.now(), value })
  return value
}

/* ───────────────────────────── provider ───────────────────────────── */

export const finnomenaProvider: MarketDataProvider = {
  id: 'finnomena',

  async history(inst, from, to) {
    const range = navRangeFor(from, todayBkk())
    const json = await fetchJson<FinnomenaNavResponse>(fundUrl(await fundRef(inst), `/nav/q?range=${range}`), {
      timeoutMs: 20_000,
    })
    return { closes: parseNav(json, { from, to }), dividends: [] }
  },

  async quote(inst) {
    const today = todayBkk()
    const { closes } = await this.history(inst, addDays(today, -20), today)
    return closes.at(-1) ?? null
  },

  async dividends(inst, from, to) {
    const json = await fetchJson<FinnomenaDividendResponse>(fundUrl(await fundRef(inst), '/dividend'))
    return parseFundDividends(json, { from, to })
  },

  async search(query, opts: { market?: Market; limit?: number } = {}) {
    if (opts.market && opts.market !== 'TH_FUND') return []
    const catalogue = await getFundCatalogue()
    return searchFunds(catalogue.funds, query, opts.limit ?? 20).map((f) => candidateFromFund(f, catalogue.categories))
  },

  async details(inst) {
    return fetchFundDetail(await fundRef(inst))
  },
}
