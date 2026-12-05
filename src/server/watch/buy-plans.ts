/**
 * Conditional buy plans — "แผนซื้อ" (WATCH-07…16, BR-W1…W4, BR-08). A watch-list row is a plan:
 * instrument, reason (+ IDEA note), destination portfolio, planned amount (THB) or units,
 * conditions (ALL / ANY), tranches, expiry and an alert cooldown.
 *
 *   listBuyPlans / getBuyPlan / getBuyPlanForInstrument     views with a live evaluation
 *   createBuyPlan / updateBuyPlan / deleteBuyPlan           CRUD (zod: `buyPlanInput`)
 *   setBuyPlanStatus / tickManualCondition                   pause · resume · drop · MANUAL tick (WATCH-11)
 *   createIdeaNoteForPlan / loadBuyPlanEditor                 IDEA note (NOTE-06) · editor data
 *   evaluateBuyPlans(ctx)                                    daily rule (WATCH-13/14), called from ./rules
 *   onAcceptRuleAction(userId, item)                         accepting WATCHLIST_HIT → PENDING_CONFIRM BUY (BR-08)
 *
 * Legacy rows (`targetBuyPrice` and no conditions) behave as one PRICE_AT_OR_BELOW condition
 * and are converted to a real condition on their first edit.
 */
import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, inArray, like, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import {
  actionItems,
  BUY_CONDITION_TYPES,
  dividendEvents,
  instruments,
  portfolios,
  transactions,
  watchlistConditions,
  watchlistItems,
  type BuyPlanStatus,
  type BuyTranche,
} from '@/db/schema'
import {
  DEFAULT_COOLDOWN_DAYS,
  MAX_SECTOR_WEIGHT_PCT,
  describeBoth,
  describePlan,
  evaluateCondition,
  evaluatePlan,
  isComputed,
  tranchesValid,
  type Bar,
  type BuyConditionState,
  type BuyConditionType,
  type ConditionParams,
  type ConditionResult,
  type DividendPoint,
  type LText,
  type MatchMode,
  type PlanEvaluation,
} from '@/domain/buy-conditions'
import { addDays, diffDays, isValidISODate, todayBkk, type ISODate } from '@/domain/dates'
import { VOLATILE_ASSET_CLASSES, type AssetClass, type Currency, type Market } from '@/domain/enums'
import { DEFAULT_MAX_SINGLE_WEIGHT_PCT } from '@/domain/health'
import { D } from '@/domain/money'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction, type ActionItem } from '@/server/core/inbox'
import { createTransactions } from '@/server/core/ledger-write'
import { getLatestPrices, getPriceSeries } from '@/server/core/prices'
import type { RuleContext } from '@/server/core/rules'
import { getSettings } from '@/server/core/settings'
import { computeValuation, getValuation, type Valuation } from '@/server/core/valuation'
import { AppError, invalid, notFound } from '@/server/errors'

type ItemRow = typeof watchlistItems.$inferSelect
type CondRow = typeof watchlistConditions.$inferSelect
type InstRow = Pick<typeof instruments.$inferSelect, 'id' | 'symbol' | 'name' | 'market' | 'currency' | 'assetClass' | 'sector'>
type PlanRow = { item: ItemRow; inst: InstRow; conds: CondRow[] }

/** calendar days of closes loaded for the indicators (≈ 290 trading days: SMA 250, 52-week high) */
const HISTORY_DAYS = 420
export const ACTIVE_STATUSES: BuyPlanStatus[] = ['WATCHING', 'READY']
const KEY_PREFIX = 'watchlist:'
const r2 = (n: number) => Math.round(n * 100) / 100

/* ───────────────────────────── views ───────────────────────────── */

export type BuyConditionView = {
  id: string
  type: BuyConditionType
  params: ConditionParams
  enabled: boolean
  state: BuyConditionState
  currentValue: string | null
  /** how far it still has to move, % (≤ 0 = reached) */
  distancePct: number | null
  /** AI_CHECK: Claude's rationale · MANUAL: the user's note */
  note: string | null
  sources: string[]
  evaluatedAt: string | null
  /** AI_CHECK verdict older than 10 days (shown as "?") */
  stale: boolean
  sentence: LText
  /** the virtual condition of a legacy row (targetBuyPrice) */
  legacy: boolean
  /** label of the tranche that owns this condition (WATCH-15); null = applies to the whole plan */
  tranche: string | null
}

export type BuyTrancheView = BuyTranche & { ready: boolean; bought: boolean }

export type BuyPlanView = {
  id: string
  instrumentId: string
  symbol: string
  name: string
  market: Market
  assetClass: AssetClass
  currency: Currency
  price: number | null
  priceDate: ISODate | null
  dayChangePct: number | null
  status: BuyPlanStatus
  matchMode: MatchMode
  /** live: the conditions are met right now */
  ready: boolean
  /** live WATCH-12 "ใกล้ถึง" */
  near: boolean
  /** status READY (badge of the tab) */
  hit: boolean
  portfolioId: string | null
  portfolioName: string | null
  plannedAmount: number | null
  plannedUnits: number | null
  /** share of the plan buyable now, % (tranches) */
  readyPct: number
  /** whole plan at the latest price: THB and units */
  estAmountThb: number | null
  estUnits: number | null
  expiresAt: ISODate | null
  cooldownDays: number
  tranches: BuyTrancheView[]
  notePageId: string | null
  /** short reason (WATCH-07) */
  note: string | null
  readyAt: string | null
  boughtAt: string | null
  lastEvaluatedAt: string | null
  createdAt: string
  conditions: BuyConditionView[]
  sentence: LText
  held: boolean
  legacy: boolean
  /** legacy single target price (old rows) */
  targetBuyPrice: number | null
  /** smallest distance among the plan's computable conditions */
  distancePct: number | null
}

/* ───────────────────────────── loading + evaluation ───────────────────────────── */

const instCols = {
  id: instruments.id,
  symbol: instruments.symbol,
  name: instruments.name,
  market: instruments.market,
  currency: instruments.currency,
  assetClass: instruments.assetClass,
  sector: instruments.sector,
}

async function loadPlans(userId: string, filter: { id?: string; instrumentId?: string; statuses?: BuyPlanStatus[] } = {}): Promise<PlanRow[]> {
  const rows = await db
    .select({ item: watchlistItems, inst: instCols })
    .from(watchlistItems)
    .innerJoin(instruments, eq(instruments.id, watchlistItems.instrumentId))
    .where(
      and(
        eq(watchlistItems.userId, userId),
        filter.id ? eq(watchlistItems.id, filter.id) : undefined,
        filter.instrumentId ? eq(watchlistItems.instrumentId, filter.instrumentId) : undefined,
        filter.statuses ? inArray(watchlistItems.status, filter.statuses) : undefined,
      ),
    )
    .orderBy(asc(watchlistItems.createdAt))
  if (rows.length === 0) return []
  const conds = await db
    .select()
    .from(watchlistConditions)
    .where(
      inArray(
        watchlistConditions.watchlistItemId,
        rows.map((r) => r.item.id),
      ),
    )
    .orderBy(asc(watchlistConditions.position), asc(watchlistConditions.createdAt))
  const by = new Map<string, CondRow[]>()
  for (const c of conds) by.set(c.watchlistItemId, [...(by.get(c.watchlistItemId) ?? []), c])
  return rows.map((r) => ({ ...r, conds: by.get(r.item.id) ?? [] }))
}

type Market_ = { bars: Bar[]; dividends: DividendPoint[]; hasDividendData: boolean }

async function loadMarket(instrumentIds: string[], today: ISODate): Promise<Map<string, Market_>> {
  const out = new Map<string, Market_>()
  if (instrumentIds.length === 0) return out
  const ids = [...new Set(instrumentIds)]
  const [series, divs] = await Promise.all([
    getPriceSeries(ids, addDays(today, -HISTORY_DAYS), today),
    db
      .select({ instrumentId: dividendEvents.instrumentId, xdDate: dividendEvents.xdDate, amount: dividendEvents.amountPerUnit })
      .from(dividendEvents)
      .where(inArray(dividendEvents.instrumentId, ids)),
  ])
  for (const id of ids) {
    const all = divs.filter((d) => d.instrumentId === id)
    out.set(id, {
      bars: (series.get(id) ?? []).map((p) => ({ date: p.date, close: p.value.toNumber() })),
      dividends: all.filter((d) => d.xdDate >= addDays(today, -400)).map((d) => ({ xdDate: d.xdDate, amount: Number(d.amount) })),
      hasDividendData: all.length > 0,
    })
  }
  return out
}

type EvaluatedCond = { row: Pick<CondRow, 'id' | 'type' | 'params' | 'enabled' | 'note' | 'sources' | 'evaluatedAt'>; result: ConditionResult; legacy: boolean; stale: boolean }
type Evaluated = { plan: PlanRow; conds: EvaluatedCond[]; evaluation: PlanEvaluation; last: Bar | null; prev: Bar | null }

const legacyId = (itemId: string) => `legacy-${itemId}`
const bkkDay = (d: Date | null) => (d ? todayBkk(d) : null)

function evaluateRow(plan: PlanRow, m: Market_ | undefined, today: ISODate): Evaluated {
  const { item, inst } = plan
  const data = {
    today,
    bars: m?.bars ?? [],
    dividends: m?.dividends ?? [],
    hasDividendData: m?.hasDividendData ?? false,
    addedOn: todayBkk(item.createdAt),
    currency: inst.currency,
  }
  const rows: EvaluatedCond['row'][] = plan.conds.length
    ? plan.conds
    : item.targetBuyPrice
      ? [{ id: legacyId(item.id), type: 'PRICE_AT_OR_BELOW', params: { price: Number(item.targetBuyPrice) }, enabled: true, note: null, sources: [], evaluatedAt: null }]
      : []
  const conds = rows.map((row) => {
    const stored = plan.conds.find((c) => c.id === row.id)
    const result = evaluateCondition(
      { type: row.type, params: row.params, state: stored?.state ?? null, evaluatedOn: bkkDay(row.evaluatedAt), currentValue: stored?.currentValue ?? null },
      data,
    )
    const stale = row.type === 'AI_CHECK' && !!stored && stored.state !== 'UNKNOWN' && result.state === 'UNKNOWN'
    return { row, result, legacy: !stored, stale }
  })
  const evaluation = evaluatePlan({
    match: item.matchMode,
    conditions: conds.map((c) => ({ id: c.row.id, type: c.row.type, enabled: c.row.enabled, result: c.result })),
    tranches: item.tranches,
  })
  const bars = data.bars
  return { plan, conds, evaluation, last: bars.at(-1) ?? null, prev: bars.at(-2) ?? null }
}

async function evaluateAll(plans: PlanRow[], today: ISODate): Promise<Evaluated[]> {
  const market = await loadMarket(
    plans.map((p) => p.inst.id),
    today,
  )
  return plans.map((p) => evaluateRow(p, market.get(p.inst.id), today))
}

const fxOf = (currency: Currency, v: Valuation) => (currency === 'USD' ? D(v.usdThb) : D(1))

/** THB and units of the part of the plan that is `pct` % of it, at `price`. */
function amountFor(item: ItemRow, price: number | null, pct: number, fx: ReturnType<typeof D>) {
  const share = D(pct).div(100)
  if (item.plannedUnits && D(item.plannedUnits).gt(0)) {
    const units = D(item.plannedUnits).times(share)
    return { units, thb: price ? units.times(price).times(fx) : null }
  }
  if (item.plannedAmount && D(item.plannedAmount).gt(0)) {
    const thb = D(item.plannedAmount).times(share)
    return { thb, units: price && price > 0 ? thb.div(fx).div(price) : null }
  }
  return { thb: null, units: null }
}

function toView(e: Evaluated, v: Valuation, pfNames: Map<string, string>): BuyPlanView {
  const { item, inst } = e.plan
  const fx = fxOf(inst.currency, v)
  const price = e.last?.close ?? null
  const whole = amountFor(item, price, 100, fx)
  const held = v.portfolios.some((p) => p.holdings.some((h) => h.instrumentId === inst.id))
  const trancheState = new Map(e.evaluation.tranches.map((t) => [t.id, t]))
  const conditions: BuyConditionView[] = e.conds.map((c) => ({
    id: c.row.id,
    type: c.row.type,
    params: c.row.params,
    enabled: c.row.enabled,
    state: c.result.state,
    currentValue: c.result.currentValue,
    distancePct: c.result.distancePct,
    note: c.row.note,
    sources: c.row.sources,
    evaluatedAt: c.row.evaluatedAt?.toISOString() ?? null,
    stale: c.stale,
    sentence: describeBoth(c.row, inst.currency),
    legacy: c.legacy,
    tranche: item.tranches.find((x) => x.conditionIds.includes(c.row.id))?.label ?? null,
  }))
  const enabled = e.conds.filter((c) => c.row.enabled)
  const planLevel = enabled.filter((c) => e.evaluation.planConditionIds.includes(c.row.id))
  const distances = enabled.filter((c) => isComputed(c.row.type) && c.result.state === 'NOT_MET' && c.result.distancePct !== null).map((c) => c.result.distancePct!)
  return {
    id: item.id,
    instrumentId: inst.id,
    symbol: inst.symbol,
    name: inst.name,
    market: inst.market,
    assetClass: inst.assetClass,
    currency: inst.currency,
    price,
    priceDate: e.last?.date ?? null,
    dayChangePct: e.last && e.prev && e.prev.close > 0 ? r2((e.last.close / e.prev.close - 1) * 100) : null,
    status: item.status,
    matchMode: item.matchMode,
    ready: e.evaluation.ready,
    near: e.evaluation.near,
    hit: item.status === 'READY',
    portfolioId: item.portfolioId,
    portfolioName: item.portfolioId ? (pfNames.get(item.portfolioId) ?? null) : null,
    plannedAmount: item.plannedAmount ? Number(item.plannedAmount) : null,
    plannedUnits: item.plannedUnits ? Number(item.plannedUnits) : null,
    readyPct: e.evaluation.readyPct,
    estAmountThb: whole.thb ? whole.thb.toDecimalPlaces(2).toNumber() : null,
    estUnits: whole.units ? whole.units.toDecimalPlaces(4).toNumber() : null,
    expiresAt: item.expiresAt,
    cooldownDays: item.cooldownDays,
    tranches: item.tranches.map((t) => ({ ...t, ready: trancheState.get(t.id)?.ready ?? false, bought: !!t.boughtAt })),
    notePageId: item.notePageId,
    note: item.note,
    readyAt: item.readyAt?.toISOString() ?? null,
    boughtAt: item.boughtAt?.toISOString() ?? null,
    lastEvaluatedAt: item.lastEvaluatedAt?.toISOString() ?? null,
    createdAt: item.createdAt.toISOString(),
    conditions,
    sentence: {
      th: describePlan((planLevel.length ? planLevel : enabled).map((c) => c.row), item.matchMode, inst.currency, 'th'),
      en: describePlan((planLevel.length ? planLevel : enabled).map((c) => c.row), item.matchMode, inst.currency, 'en'),
    },
    held,
    legacy: e.conds.some((c) => c.legacy),
    targetBuyPrice: item.targetBuyPrice ? Number(item.targetBuyPrice) : null,
    distancePct: distances.length ? Math.min(...distances) : null,
  }
}

const RANK: Record<BuyPlanStatus, number> = { READY: 0, WATCHING: 1, PAUSED: 2, BOUGHT: 3, EXPIRED: 4, DROPPED: 5 }

async function portfolioNames(userId: string): Promise<Map<string, string>> {
  const rows = await db.select({ id: portfolios.id, name: portfolios.name }).from(portfolios).where(eq(portfolios.userId, userId))
  return new Map(rows.map((r) => [r.id, r.name]))
}

async function views(userId: string, plans: PlanRow[], valuation?: Valuation): Promise<BuyPlanView[]> {
  if (plans.length === 0) return []
  const v = valuation ?? (await getValuation(userId))
  const [evaluated, names] = await Promise.all([evaluateAll(plans, v.today), portfolioNames(userId)])
  return evaluated
    .map((e) => toView(e, v, names))
    .sort(
      (a, b) =>
        RANK[a.status] - RANK[b.status] ||
        Number(b.near) - Number(a.near) ||
        (a.distancePct ?? Infinity) - (b.distancePct ?? Infinity) ||
        a.symbol.localeCompare(b.symbol),
    )
}

/** WATCH-07/12: every plan, READY first, then "ใกล้ถึง", then by distance; closed plans last. */
export async function listBuyPlans(userId: string, valuation?: Valuation): Promise<BuyPlanView[]> {
  return views(userId, await loadPlans(userId), valuation)
}

export async function getBuyPlan(userId: string, id: string, valuation?: Valuation): Promise<BuyPlanView | null> {
  return (await views(userId, await loadPlans(userId, { id }), valuation))[0] ?? null
}

export async function getBuyPlanForInstrument(userId: string, instrumentId: string, valuation?: Valuation): Promise<BuyPlanView | null> {
  return (await views(userId, await loadPlans(userId, { instrumentId }), valuation))[0] ?? null
}

/* ───────────────────────────── CRUD (WATCH-07/08/15) ───────────────────────────── */

const isoDate = z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง')
const paramValue = z.union([z.number(), z.string(), z.boolean(), z.null()])

export const conditionInput = z.object({
  /** existing condition id, or a temporary key from the editor (tranches refer to it) */
  key: z.string().min(1).max(64),
  type: z.enum(BUY_CONDITION_TYPES),
  params: z.record(z.string(), paramValue),
  enabled: z.boolean().optional(),
  note: z.string().max(500).nullish(),
})

export const trancheInput = z.object({
  id: z.string().max(64).nullish(),
  label: z.string().trim().max(60),
  pct: z.number().positive('สัดส่วนต้องมากกว่า 0').max(100),
  conditionKeys: z.array(z.string().max(64)).max(10).optional(),
})

export const buyPlanInput = z.object({
  instrumentId: z.uuid(),
  note: z.string().max(1000).nullish(),
  portfolioId: z.uuid().nullish(),
  plannedAmount: z.number().positive('จำนวนเงินต้องมากกว่า 0').nullish(),
  plannedUnits: z.number().positive('จำนวนหน่วยต้องมากกว่า 0').nullish(),
  matchMode: z.enum(['ALL', 'ANY']).optional(),
  expiresAt: isoDate.nullish(),
  cooldownDays: z.number().int().min(0).max(365).optional(),
  notePageId: z.uuid().nullish(),
  conditions: z.array(conditionInput).max(20).optional(),
  tranches: z.array(trancheInput).max(10).optional(),
})
export type BuyPlanInput = z.input<typeof buyPlanInput>
export type ConditionInputT = z.input<typeof conditionInput>

/** Validates and normalises the params of one condition (WATCH-09…11). */
export function normalizeParams(type: BuyConditionType, params: ConditionParams): ConditionParams {
  const num = (k: string) => {
    const v = params[k]
    const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/,/g, '')) : NaN
    return Number.isFinite(x) ? x : NaN
  }
  const need = (ok: boolean, msg: string) => {
    if (!ok) throw invalid(msg, { params: msg })
  }
  switch (type) {
    case 'PRICE_AT_OR_BELOW':
    case 'PRICE_AT_OR_ABOVE': {
      const price = num('price')
      need(price > 0, 'กรุณาใส่ราคาที่มากกว่า 0')
      return { price }
    }
    case 'DROP_FROM_HIGH': {
      const pct = num('pct')
      need(pct > 0 && pct < 100, 'เปอร์เซ็นต์ที่ลดลงต้องอยู่ระหว่าง 0–100')
      return { pct, window: params.window === 'SINCE_ADDED' ? 'SINCE_ADDED' : '52W' }
    }
    case 'CHANGE_OVER_DAYS': {
      const pct = num('pct')
      const days = Math.round(num('days'))
      need(Number.isFinite(pct) && pct !== 0 && pct > -100 && pct <= 1000, 'กรุณาใส่ % การเปลี่ยนแปลง (ติดลบ = ราคาลง)')
      need(days >= 1 && days <= 365, 'จำนวนวันต้องอยู่ระหว่าง 1–365')
      return { pct, days }
    }
    case 'BELOW_SMA':
    case 'ABOVE_SMA': {
      const days = Math.round(num('days'))
      need(days >= 5 && days <= 250, 'เส้นค่าเฉลี่ยต้องอยู่ระหว่าง 5–250 วัน')
      return { days }
    }
    case 'RSI_BELOW': {
      const value = num('value')
      const period = Number.isFinite(num('period')) ? Math.round(num('period')) : 14
      need(value > 0 && value < 100, 'ค่า RSI ต้องอยู่ระหว่าง 0–100')
      need(period >= 2 && period <= 50, 'ช่วงของ RSI ต้องอยู่ระหว่าง 2–50 วัน')
      return { value, period }
    }
    case 'DIVIDEND_YIELD_AT_LEAST': {
      const pct = num('pct')
      need(pct > 0 && pct < 100, 'อัตราปันผลต้องอยู่ระหว่าง 0–100%')
      return { pct }
    }
    case 'XD_WITHIN_DAYS': {
      const days = Math.round(num('days'))
      need(days >= 0 && days <= 365, 'จำนวนวันต้องอยู่ระหว่าง 0–365')
      return { days }
    }
    case 'DATE_ON_OR_AFTER': {
      const date = typeof params.date === 'string' ? params.date : ''
      need(isValidISODate(date), 'กรุณาเลือกวันที่')
      return { date }
    }
    case 'AI_CHECK':
    case 'MANUAL': {
      const text = typeof params.text === 'string' ? params.text.trim() : ''
      need(text.length > 0 && text.length <= 300, 'กรุณาเขียนเงื่อนไข (ไม่เกิน 300 ตัวอักษร)')
      return { text }
    }
  }
}

async function instrumentOrThrow(id: string): Promise<InstRow> {
  const [inst] = await db.select(instCols).from(instruments).where(eq(instruments.id, id))
  if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
  return inst
}

async function checkPortfolio(userId: string, portfolioId: string | null | undefined, inst: InstRow): Promise<void> {
  if (!portfolioId) return
  const [pf] = await db
    .select({ currency: portfolios.currency })
    .from(portfolios)
    .where(and(eq(portfolios.userId, userId), eq(portfolios.id, portfolioId)))
  if (!pf) throw invalid('ไม่พบพอร์ตปลายทาง', { portfolioId: 'ไม่พบพอร์ตนี้' })
  if (pf.currency !== inst.currency) {
    const msg = `พอร์ตปลายทางต้องซื้อขายเป็น ${inst.currency} เหมือน ${inst.symbol}`
    throw invalid(msg, { portfolioId: msg })
  }
}

type Parsed = z.output<typeof buyPlanInput>

function planFields(p: Parsed) {
  const units = p.plannedUnits ?? null
  const amount = units ? null : (p.plannedAmount ?? null)
  return {
    note: p.note?.trim() || null,
    portfolioId: p.portfolioId ?? null,
    plannedAmount: amount === null ? null : String(amount),
    plannedUnits: units === null ? null : String(units),
    matchMode: p.matchMode ?? 'ALL',
    expiresAt: p.expiresAt ?? null,
    cooldownDays: p.cooldownDays ?? DEFAULT_COOLDOWN_DAYS,
  }
}

function parse(input: BuyPlanInput): Parsed {
  const r = buyPlanInput.safeParse(input)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw invalid(issue?.message ?? 'ข้อมูลไม่ถูกต้อง', { [issue?.path.join('.') || 'form']: issue?.message ?? '' })
  }
  const p = r.data
  const tranches = p.tranches ?? []
  if (!tranchesValid(tranches)) throw invalid('สัดส่วนของทุกไม้รวมกันต้องเท่ากับ 100%', { tranches: 'รวมกันต้องเท่ากับ 100%' })
  const keys = new Set((p.conditions ?? []).map((c) => c.key))
  if (keys.size !== (p.conditions ?? []).length) throw invalid('เงื่อนไขซ้ำกัน')
  for (const t of tranches) for (const k of t.conditionKeys ?? []) if (!keys.has(k)) throw invalid('ไม้นี้อ้างถึงเงื่อนไขที่ไม่มีอยู่', { tranches: 'เงื่อนไขไม่ถูกต้อง' })
  const conditions = (p.conditions ?? []).map((c, i) => {
    try {
      return { ...c, params: normalizeParams(c.type, c.params) }
    } catch (err) {
      if (err instanceof AppError) throw invalid(`เงื่อนไขข้อ ${i + 1}: ${err.message}`, { [`conditions.${i}.params`]: err.message })
      throw err
    }
  })
  return { ...p, conditions }
}

/** Replaces the plan's conditions and tranches: kept ids are updated, the rest deleted / inserted. */
async function saveConditions(item: ItemRow, p: Parsed): Promise<void> {
  const inputs = p.conditions ?? []
  await db.transaction(async (tx) => {
    const existing = await tx.select().from(watchlistConditions).where(eq(watchlistConditions.watchlistItemId, item.id))
    const byId = new Map(existing.map((c) => [c.id, c]))
    const keyToId = new Map<string, string>()
    for (const [position, c] of inputs.entries()) {
      const old = byId.get(c.key)
      if (old) {
        const same = old.type === c.type && JSON.stringify(old.params) === JSON.stringify(c.params)
        await tx
          .update(watchlistConditions)
          .set({
            type: c.type,
            params: c.params,
            enabled: c.enabled ?? true,
            position,
            note: c.type === 'AI_CHECK' ? old.note : (c.note?.trim() ?? old.note),
            ...(same ? {} : { state: 'UNKNOWN' as const, currentValue: null, distancePct: null, evaluatedAt: null, sources: [], aiReportId: null }),
          })
          .where(eq(watchlistConditions.id, old.id))
        keyToId.set(c.key, old.id)
      } else {
        const [row] = await tx
          .insert(watchlistConditions)
          .values({
            watchlistItemId: item.id,
            type: c.type,
            params: c.params,
            enabled: c.enabled ?? true,
            position,
            state: c.type === 'MANUAL' ? 'NOT_MET' : 'UNKNOWN',
            note: c.type === 'AI_CHECK' ? null : c.note?.trim() || null,
          })
          .returning({ id: watchlistConditions.id })
        keyToId.set(c.key, row!.id)
      }
    }
    const keep = [...keyToId.values()]
    const drop = existing.filter((c) => !keep.includes(c.id)).map((c) => c.id)
    if (drop.length) await tx.delete(watchlistConditions).where(inArray(watchlistConditions.id, drop))

    const oldTranches = new Map(item.tranches.map((t) => [t.id, t]))
    const tranches: BuyTranche[] = (p.tranches ?? []).map((t, i) => {
      const id = t.id && oldTranches.has(t.id) ? t.id : randomUUID()
      const old = oldTranches.get(id)
      return {
        id,
        label: t.label || `ไม้ที่ ${i + 1}`,
        pct: t.pct,
        conditionIds: (t.conditionKeys ?? []).map((k) => keyToId.get(k)!).filter(Boolean),
        boughtAt: old?.boughtAt ?? null,
        transactionId: old?.transactionId ?? null,
      }
    })
    await tx
      .update(watchlistItems)
      // the first edit converts a legacy single-price row into a real condition
      .set({ tranches, targetBuyPrice: null, updatedAt: new Date() })
      .where(eq(watchlistItems.id, item.id))
  })
}

/** WATCH-07: one plan per instrument. */
export async function createBuyPlan(userId: string, input: BuyPlanInput): Promise<ItemRow> {
  const p = parse(input)
  const inst = await instrumentOrThrow(p.instrumentId)
  await checkPortfolio(userId, p.portfolioId, inst)
  const [row] = await db
    .insert(watchlistItems)
    .values({ userId, instrumentId: inst.id, notePageId: p.notePageId ?? null, ...planFields(p) })
    .onConflictDoNothing()
    .returning()
  if (!row) throw new AppError('CONFLICT', `มีแผนซื้อ ${inst.symbol} อยู่แล้ว — แก้ไขแผนเดิมแทน`)
  await saveConditions(row, p)
  return row
}

async function itemOrThrow(userId: string, id: string): Promise<ItemRow> {
  const [row] = await db
    .select()
    .from(watchlistItems)
    .where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.id, id)))
  if (!row) throw notFound('ไม่พบแผนซื้อนี้')
  return row
}

export async function updateBuyPlan(userId: string, id: string, input: BuyPlanInput, today: ISODate = todayBkk()): Promise<ItemRow> {
  const item = await itemOrThrow(userId, id)
  const p = parse({ ...input, instrumentId: item.instrumentId })
  const inst = await instrumentOrThrow(item.instrumentId)
  await checkPortfolio(userId, p.portfolioId, inst)
  const fields = planFields(p)
  // a new expiry date revives an expired plan
  const revive = item.status === 'EXPIRED' && (!fields.expiresAt || fields.expiresAt >= today)
  const [row] = await db
    .update(watchlistItems)
    .set({
      ...fields,
      notePageId: p.notePageId === undefined ? item.notePageId : p.notePageId,
      ...(revive ? { status: 'WATCHING' as const } : {}),
      updatedAt: new Date(),
    })
    .where(eq(watchlistItems.id, id))
    .returning()
  await saveConditions(row!, p)
  return row!
}

export async function deleteBuyPlan(userId: string, id: string): Promise<void> {
  await db.delete(watchlistItems).where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.id, id)))
  await resolveActions(userId, `${KEY_PREFIX}${id}:`, [])
}

/** Pause / resume / drop (WATCH-07). Resuming an expired plan needs a future expiry first. */
export async function setBuyPlanStatus(userId: string, id: string, status: 'WATCHING' | 'PAUSED' | 'DROPPED', today: ISODate = todayBkk()): Promise<ItemRow> {
  const item = await itemOrThrow(userId, id)
  if (status === 'WATCHING' && item.expiresAt && item.expiresAt < today) throw invalid('แผนนี้หมดอายุแล้ว — แก้วันหมดอายุก่อนเริ่มเฝ้าใหม่')
  if (status === 'WATCHING' && item.status === 'BOUGHT' && item.tranches.every((t) => t.boughtAt)) {
    // buying again: start a fresh round
    item.tranches = item.tranches.map((t) => ({ ...t, boughtAt: null, transactionId: null }))
  }
  const [row] = await db
    .update(watchlistItems)
    .set({ status, tranches: item.tranches, updatedAt: new Date(), ...(status === 'WATCHING' ? { boughtAt: null } : {}) })
    .where(eq(watchlistItems.id, id))
    .returning()
  if (status !== 'WATCHING') await resolveActions(userId, `${KEY_PREFIX}${id}:`, [])
  return row!
}

/** WATCH-11: the user ticks / unticks a MANUAL condition. */
export async function tickManualCondition(userId: string, conditionId: string, met: boolean, note?: string | null): Promise<{ planId: string }> {
  const [row] = await db
    .select({ cond: watchlistConditions, planId: watchlistItems.id })
    .from(watchlistConditions)
    .innerJoin(watchlistItems, eq(watchlistItems.id, watchlistConditions.watchlistItemId))
    .where(and(eq(watchlistConditions.id, conditionId), eq(watchlistItems.userId, userId)))
  if (!row) throw notFound('ไม่พบเงื่อนไขนี้')
  if (row.cond.type !== 'MANUAL') throw invalid('ติ๊กเองได้เฉพาะเงื่อนไขที่ผู้ใช้ตรวจเอง')
  await db
    .update(watchlistConditions)
    .set({ state: met ? 'MET' : 'NOT_MET', evaluatedAt: new Date(), note: note === undefined ? row.cond.note : note?.trim() || null })
    .where(eq(watchlistConditions.id, conditionId))
  return { planId: row.planId }
}

/** NOTE-06: "สร้างโน้ตไอเดีย" — an IDEA page linked to the instrument; its id is stored on the plan. */
export async function createIdeaNoteForPlan(userId: string, id: string): Promise<{ pageId: string; created: boolean }> {
  const plan = await getBuyPlan(userId, id)
  if (!plan) throw notFound('ไม่พบแผนซื้อนี้')
  const notes = await import('@/server/notes')
  if (plan.notePageId) {
    try {
      await notes.getNotePageMarkdown(userId, plan.notePageId)
      return { pageId: plan.notePageId, created: false }
    } catch {
      // the page was deleted → create a new one
    }
  }
  const amount = plan.plannedUnits
    ? `${formatNumber(plan.plannedUnits, 4)} หน่วย`
    : plan.plannedAmount
      ? formatMoney(plan.plannedAmount, { dp: 0 })
      : 'ยังไม่ได้กำหนด'
  const markdown = [
    `## ทำไมถึงอยากซื้อ ${plan.symbol}`,
    plan.note || '_เขียนเหตุผลที่สนใจหุ้นตัวนี้_',
    '## แผนซื้อ',
    `- ${plan.sentence.th}`,
    `- จำนวนเงินที่ตั้งใจซื้อ: ${amount}${plan.portfolioName ? ` → พอร์ต ${plan.portfolioName}` : ''}`,
    ...(plan.expiresAt ? [`- แผนหมดอายุ: ${formatDate(plan.expiresAt, 'th')}`] : []),
    '## ความเสี่ยง / อะไรที่จะทำให้เปลี่ยนใจ',
    '- ',
    '## ข้อมูลที่ต้องหาเพิ่ม',
    '- ',
  ].join('\n\n')
  const page = await notes.createNotePage(userId, {
    type: 'IDEA',
    title: `ไอเดีย: ${plan.symbol}`,
    icon: '💡',
    markdown,
    props: { status: 'RESEARCHING', symbols: [plan.symbol] },
    links: [{ entityType: 'INSTRUMENT', entityId: plan.instrumentId }],
    lastEditedBy: 'USER',
  })
  await db.update(watchlistItems).set({ notePageId: page.id, updatedAt: new Date() }).where(eq(watchlistItems.id, id))
  return { pageId: page.id, created: true }
}

export type EditorInstrument = { id: string; symbol: string; name: string; market: Market; currency: Currency; assetClass: AssetClass }

export type BuyPlanEditorData = {
  portfolios: { id: string; name: string; currency: Currency; type: string }[]
  plan: BuyPlanView | null
  instrument: EditorInstrument | null
  lastPrice: number | null
  priceDate: ISODate | null
  notePageId: string | null
  today: ISODate
}

/** Data for the editor dialog: the existing plan (by id / instrument / IDEA note) or a prefill. */
export async function loadBuyPlanEditor(userId: string, q: { planId?: string | null; instrumentId?: string | null; notePageId?: string | null }): Promise<BuyPlanEditorData> {
  const today = todayBkk()
  const pfs = await db
    .select({ id: portfolios.id, name: portfolios.name, currency: portfolios.currency, type: portfolios.type, archivedAt: portfolios.archivedAt })
    .from(portfolios)
    .where(eq(portfolios.userId, userId))
    .orderBy(asc(portfolios.position), asc(portfolios.createdAt))
  let instrumentId = q.instrumentId ?? null
  let plan: BuyPlanView | null = null
  if (q.planId) plan = await getBuyPlan(userId, q.planId)
  if (!plan && !instrumentId && q.notePageId) {
    const [byNote] = await db
      .select({ id: watchlistItems.id })
      .from(watchlistItems)
      .where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.notePageId, q.notePageId)))
    if (byNote) plan = await getBuyPlan(userId, byNote.id)
    else {
      try {
        const notes = await import('@/server/notes')
        const page = await notes.getNotePageMarkdown(userId, q.notePageId)
        instrumentId = page.links.find((l) => l.entityType === 'INSTRUMENT')?.entityId ?? null
        if (!instrumentId && page.props.symbols?.[0]) {
          const [inst] = await db.select({ id: instruments.id }).from(instruments).where(eq(instruments.symbol, page.props.symbols[0]))
          instrumentId = inst?.id ?? null
        }
      } catch {
        instrumentId = null
      }
    }
  }
  if (!plan && instrumentId) plan = await getBuyPlanForInstrument(userId, instrumentId)
  const instId = plan?.instrumentId ?? instrumentId
  let instrument: EditorInstrument | null = null
  let lastPrice: number | null = null
  let priceDate: ISODate | null = null
  if (instId) {
    const inst = await instrumentOrThrow(instId)
    instrument = { id: inst.id, symbol: inst.symbol, name: inst.name, market: inst.market, currency: inst.currency, assetClass: inst.assetClass }
    const q2 = (await getLatestPrices([instId])).get(instId)
    lastPrice = q2 ? q2.close.toNumber() : null
    priceDate = q2?.date ?? null
  }
  return {
    portfolios: pfs.filter((p) => !p.archivedAt || p.id === plan?.portfolioId).map(({ archivedAt: _a, ...p }) => p),
    plan,
    instrument,
    lastPrice,
    priceDate,
    notePageId: plan?.notePageId ?? q.notePageId ?? null,
    today,
  }
}

/* ───────────────────────────── daily rule (WATCH-13/14, BR-W4) ───────────────────────────── */

type Warning = { code: 'MAX_HOLDINGS' | 'SINGLE_WEIGHT' | 'SECTOR_WEIGHT' | 'CASH' | 'BUCKET_RUNG'; text: string }

type WarnCtx = {
  userId: string
  ctx: RuleContext
  policies?: Map<string, { maxHoldings: number | null; rebalanceBandPct: number | null; targetAllocation: { kind: string; key: string; targetPct: number }[] }>
  buckets?: { pfId: string | null; allowedVolatile: string[]; months: number; name: string }[]
}

async function warningsFor(w: WarnCtx, item: ItemRow, inst: InstRow, amountThb: number | null, amountNative: number | null): Promise<Warning[]> {
  const out: Warning[] = []
  const pf = item.portfolioId ? w.ctx.valuation.portfolios.find((p) => p.id === item.portfolioId) : undefined
  if (!pf) return out
  if (!w.policies) {
    const { getCurrentPolicies } = await import('@/server/goals/policy')
    w.policies = await getCurrentPolicies(w.userId)
  }
  const policy = w.policies.get(pf.id)
  const held = pf.holdings.filter((h) => h.instrumentId === inst.id)
  if (policy?.maxHoldings && held.length === 0 && pf.holdings.length >= policy.maxHoldings) {
    out.push({ code: 'MAX_HOLDINGS', text: `พอร์ต "${pf.name}" ถือครบ ${pf.holdings.length} ตัวตามแผน (สูงสุด ${policy.maxHoldings} ตัว) แล้ว — ถ้าซื้อเพิ่มควรขายตัวที่อ่อนแอที่สุดออก` })
  }
  if (amountThb !== null && amountThb > 0) {
    const totalAfter = pf.trackCash ? pf.valueThb : pf.valueThb + amountThb
    if (totalAfter > 0) {
      const heldThb = held.reduce((a, h) => a + h.valueThb, 0)
      const weightAfter = ((heldThb + amountThb) / totalAfter) * 100
      const target = policy?.targetAllocation.find((t) => t.kind === 'INSTRUMENT' && t.key === inst.id)
      const band = policy?.rebalanceBandPct ?? w.ctx.settings.resolvedThresholds.defaultRebalanceBandPct
      const limit = target ? target.targetPct + band : inst.assetClass === 'EQUITY' ? DEFAULT_MAX_SINGLE_WEIGHT_PCT : null
      if (limit !== null && weightAfter > limit) {
        out.push({ code: 'SINGLE_WEIGHT', text: `ซื้อแล้ว ${inst.symbol} จะหนัก ${formatNumber(weightAfter, 1)}% ของพอร์ต เกินเกณฑ์ ${formatNumber(limit, 1)}%` })
      }
      if (inst.sector && inst.assetClass === 'EQUITY') {
        const sectorThb = pf.holdings.filter((h) => h.sector === inst.sector && h.assetClass !== 'ETF').reduce((a, h) => a + h.valueThb, 0)
        const sectorAfter = ((sectorThb + amountThb) / totalAfter) * 100
        if (sectorAfter > MAX_SECTOR_WEIGHT_PCT) {
          out.push({ code: 'SECTOR_WEIGHT', text: `กลุ่ม ${inst.sector} จะเป็น ${formatNumber(sectorAfter, 1)}% ของพอร์ต (เกิน ${MAX_SECTOR_WEIGHT_PCT}%) — กระจุกตัวเกินไป` })
        }
      }
    }
  }
  if (pf.trackCash && amountNative !== null && pf.cash < amountNative) {
    out.push({
      code: 'CASH',
      text: `เงินสดในพอร์ต "${pf.name}" มี ${formatMoney(pf.cash, { currency: pf.currency })} ไม่พอสำหรับ ${formatMoney(amountNative, { currency: pf.currency })} — ต้องโอนเงินเข้าก่อน`,
    })
  }
  if (pf.type === 'SINKING_FUND' && VOLATILE_ASSET_CLASSES.includes(inst.assetClass)) {
    if (!w.buckets) {
      const { loadBucketStates } = await import('@/server/buckets')
      const states = await loadBucketStates(w.userId, { today: w.ctx.today, valuation: w.ctx.valuation, settings: w.ctx.settings })
      w.buckets = states.map((s) => ({ pfId: s.pf?.id ?? null, allowedVolatile: s.rung.allowedVolatile, months: s.months, name: s.bucket.name }))
    }
    const b = w.buckets.find((x) => x.pfId === pf.id)
    if (b && !b.allowedVolatile.includes(inst.assetClass)) {
      out.push({
        code: 'BUCKET_RUNG',
        text: `เงินก้อน "${b.name}" ต้องใช้ในอีก ${formatNumber(b.months, 1)} เดือน — ช่วงนี้ไม่ควรถือสินทรัพย์ที่ราคาผันผวน (BR-06) ควรเลือกพอร์ตอื่น`,
      })
    }
  }
  return out
}

/** CONFIRMED buys of the plan's instrument (in its portfolio) after it became READY, not yet linked to a tranche. */
async function newBuys(userId: string, item: ItemRow): Promise<{ id: string; tradeDate: ISODate; meta: Record<string, unknown> }[]> {
  const linked = new Set(item.tranches.map((t) => t.transactionId).filter(Boolean))
  const actionIds = (
    await db
      .select({ id: actionItems.id })
      .from(actionItems)
      .where(and(eq(actionItems.userId, userId), like(actionItems.dedupeKey, `${KEY_PREFIX}${item.id}:%`)))
  ).map((r) => r.id)
  if (!item.readyAt && actionIds.length === 0) return []
  const readyDay = item.readyAt ? todayBkk(item.readyAt) : null
  const rows = await db
    .select({ id: transactions.id, tradeDate: transactions.tradeDate, actionItemId: transactions.actionItemId, meta: transactions.meta, createdAt: transactions.createdAt })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.instrumentId, item.instrumentId),
        inArray(transactions.type, ['BUY', 'SWITCH_IN']),
        eq(transactions.status, 'CONFIRMED'),
        item.portfolioId ? eq(transactions.portfolioId, item.portfolioId) : undefined,
      ),
    )
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt))
  const boughtAt = item.boughtAt
  return rows
    .filter((r) => !linked.has(r.id))
    .filter((r) => (r.actionItemId && actionIds.includes(r.actionItemId)) || (readyDay !== null && r.tradeDate >= readyDay))
    .filter((r) => !boughtAt || r.createdAt > boughtAt)
    .map((r) => ({ id: r.id, tradeDate: r.tradeDate, meta: r.meta }))
}

/** Picks the cooldown-aware dedupe key: re-use the last alert's key while it is within the cooldown. */
async function alertKey(userId: string, item: ItemRow, part: string, today: ISODate): Promise<string> {
  const prefix = `${KEY_PREFIX}${item.id}:${part}:`
  const [last] = await db
    .select({ key: actionItems.dedupeKey, createdAt: actionItems.createdAt, status: actionItems.status })
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), like(actionItems.dedupeKey, `${prefix}%`)))
    .orderBy(desc(actionItems.createdAt))
    .limit(1)
  if (last && diffDays(todayBkk(last.createdAt), today) < Math.max(1, item.cooldownDays)) return last.key
  // an accepted alert whose draft still waits for confirmation is not raised again
  if (last && last.status === 'ACCEPTED') {
    const [pending] = await db
      .select({ id: transactions.id })
      .from(transactions)
      .innerJoin(actionItems, eq(actionItems.id, transactions.actionItemId))
      .where(and(eq(transactions.userId, userId), eq(actionItems.dedupeKey, last.key), eq(transactions.status, 'PENDING_CONFIRM')))
    if (pending) return last.key
  }
  return `${prefix}${today}`
}

/**
 * WATCH-13/14 + BR-W4, run daily by the rule engine (and after every plan change):
 * expire past-due plans, detect buys (→ BOUGHT / tranche bought), store each condition's state,
 * move WATCHING ⇄ READY and raise / expire the WATCHLIST_HIT action (with cooldown).
 */
export async function evaluateBuyPlans(ctx: RuleContext): Promise<{ ready: number; expired: number; bought: number }> {
  const { userId, today } = ctx
  const stats = { ready: 0, expired: 0, bought: 0 }
  const keep: string[] = []
  const plans = await loadPlans(userId, { statuses: ['WATCHING', 'READY'] })
  const evaluated = await evaluateAll(plans, today)
  const w: WarnCtx = { userId, ctx }
  const now = new Date()

  for (const e of evaluated) {
    const { item, inst } = e.plan
    // BR-W4: expired plans are no longer evaluated and raise nothing
    if (item.expiresAt && item.expiresAt < today) {
      await db.update(watchlistItems).set({ status: 'EXPIRED', lastEvaluatedAt: now }).where(eq(watchlistItems.id, item.id))
      stats.expired++
      continue
    }

    // WATCH-14: a confirmed buy after READY → BOUGHT (or the tranche is bought)
    const buys = await newBuys(userId, item)
    if (buys.length) {
      let tranches = item.tranches
      if (tranches.length) {
        for (const b of buys) {
          const fromDraft = Array.isArray(b.meta.trancheIds) ? (b.meta.trancheIds as string[]) : []
          const targets = fromDraft.length
            ? fromDraft
            : e.evaluation.readyTrancheIds.length
              ? e.evaluation.readyTrancheIds
              : [tranches.find((t) => !t.boughtAt)?.id].filter((x): x is string => !!x)
          tranches = tranches.map((t) => (targets.includes(t.id) && !t.boughtAt ? { ...t, boughtAt: b.tradeDate, transactionId: b.id } : t))
        }
      }
      const allBought = tranches.length === 0 || tranches.every((t) => t.boughtAt)
      await db
        .update(watchlistItems)
        .set({ tranches, status: allBought ? 'BOUGHT' : 'WATCHING', boughtAt: allBought ? now : item.boughtAt, lastEvaluatedAt: now, ...(allBought ? {} : { readyAt: null }) })
        .where(eq(watchlistItems.id, item.id))
      stats.bought++
      if (allBought) continue
      item.tranches = tranches
      item.status = 'WATCHING'
      item.readyAt = null
      // re-evaluate the remaining tranches
      Object.assign(e, (await evaluateAll([e.plan], today))[0])
    }

    // store the computed state of every condition (AI / MANUAL keep their own verdicts)
    for (const c of e.conds) {
      if (c.legacy || !isComputed(c.row.type)) continue
      await db
        .update(watchlistConditions)
        .set({ state: c.result.state, currentValue: c.result.currentValue, distancePct: c.result.distancePct === null ? null : String(c.result.distancePct), evaluatedAt: now })
        .where(eq(watchlistConditions.id, c.row.id))
    }

    if (!e.evaluation.ready || !e.last) {
      await db
        .update(watchlistItems)
        .set({ status: 'WATCHING', lastEvaluatedAt: now })
        .where(eq(watchlistItems.id, item.id))
      continue
    }

    stats.ready++
    const becameReady = item.status !== 'READY'
    await db
      .update(watchlistItems)
      .set({ status: 'READY', lastEvaluatedAt: now, ...(becameReady ? { readyAt: now } : {}) })
      .where(eq(watchlistItems.id, item.id))
    if (becameReady) item.readyAt = now

    const fx = fxOf(inst.currency, ctx.valuation)
    const price = e.last.close
    const part = amountFor(item, price, e.evaluation.readyPct, fx)
    const amountThb = part.thb ? part.thb.toDecimalPlaces(2).toNumber() : null
    const amountNative = part.thb ? part.thb.div(fx).toDecimalPlaces(2).toNumber() : null
    const units = part.units ? part.units.toDecimalPlaces(4).toNumber() : null
    const readyTranches = item.tranches.filter((t) => e.evaluation.readyTrancheIds.includes(t.id))
    const trancheKey = readyTranches[0]?.id ?? 'plan'
    const key = await alertKey(userId, item, trancheKey, today)
    keep.push(key)

    const warnings = await warningsFor(w, item, inst, amountThb, amountNative)
    const met = e.conds.filter((c) => c.row.enabled && c.result.state === 'MET')
    const pfName = item.portfolioId ? ctx.valuation.portfolios.find((p) => p.id === item.portfolioId)?.name : undefined
    const money = (n: number) => formatMoney(n, { currency: inst.currency })
    const trancheLabel = readyTranches.length ? ` (${readyTranches.map((t) => `${t.label} · ${formatNumber(t.pct, 0)}%`).join(', ')})` : ''
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'WATCHLIST_HIT',
      severity: 'NORMAL',
      dedupeKey: key,
      notify: true,
      title: `เงื่อนไขซื้อ ${inst.symbol} ครบแล้ว${trancheLabel} — ${amountThb ? `ซื้อตามแผน ${formatMoney(amountThb, { dp: 0 })}?` : 'ถึงเวลาซื้อตามแผนแล้ว?'}`,
      body: [
        `เงื่อนไขที่ครบ: ${met.map((c) => `✓ ${describeBoth(c.row, inst.currency).th}${c.result.currentValue ? ` (ตอนนี้ ${c.result.currentValue})` : ''}`).join(' · ')}`,
        `ราคาล่าสุด ${money(price)} ณ ${formatDate(e.last.date, 'th')}${units ? ` → ประมาณ ${formatNumber(units, 4)} หน่วย` : ''}${amountThb ? ` (${formatMoney(amountThb, { dp: 0 })})` : ''}`,
        pfName ? `พอร์ตปลายทาง: ${pfName}` : 'ยังไม่ได้เลือกพอร์ตปลายทาง — แก้แผนแล้วเลือกพอร์ตก่อนกดรับ จะได้มีรายการร่างให้',
        item.note ? `เหตุผลที่วางแผนไว้: ${item.note}` : null,
        ...warnings.map((x) => `⚠️ ${x.text}`),
        'กด "รับ" เพื่อสร้างรายการซื้อร่าง (ยังไม่ได้ซื้อจริง) แล้วกดยืนยันหลังซื้อที่โบรกเกอร์ — แอปไม่ส่งคำสั่งซื้อให้',
      ]
        .filter(Boolean)
        .join('\n'),
      ref: { instrumentId: inst.id, href: routes.buyPlan(item.id) },
      payload: {
        watchlistItemId: item.id,
        instrumentId: inst.id,
        symbol: inst.symbol,
        portfolioId: item.portfolioId,
        portfolioName: pfName ?? null,
        price,
        priceDate: e.last.date,
        currency: inst.currency,
        amountThb,
        amountNative,
        estUnits: units,
        readyPct: e.evaluation.readyPct,
        trancheIds: e.evaluation.readyTrancheIds,
        conditionsMet: met.map((c) => ({ id: c.row.id, type: c.row.type, text: describeBoth(c.row, inst.currency).th, value: c.result.currentValue })),
        warnings,
      },
    })
    if (becameReady || !item.alertedAt) await db.update(watchlistItems).set({ alertedAt: now }).where(eq(watchlistItems.id, item.id))
  }
  // condition gone / plan paused / expired / bought / deleted → the alert expires
  await resolveActions(userId, KEY_PREFIX, keep)
  return stats
}

/** Re-evaluates the plans of one user right away (after an edit, a tick or an AI signal). */
export async function runBuyPlanRules(userId: string): Promise<void> {
  const [valuation, settings] = await Promise.all([computeValuation(userId), getSettings(userId)])
  await evaluateBuyPlans({ userId, today: valuation.today, valuation, settings })
}

/* ───────────────────────────── accept → draft (WATCH-14, BR-08) ───────────────────────────── */

/**
 * Generic accept hook for RULE action items. For WATCHLIST_HIT it drafts one PENDING_CONFIRM BUY
 * in the plan's destination portfolio at the latest close (units from the planned amount, or the
 * planned units). Idempotent; returns no drafts when there is no portfolio / price.
 * The inbox should call it for `item.source === 'RULE'` before saving the ACCEPT decision.
 */
export async function onAcceptRuleAction(userId: string, item: ActionItem): Promise<{ draftTransactionIds: string[] }> {
  if (item.kind !== 'WATCHLIST_HIT') return { draftTransactionIds: [] }
  const existing = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.actionItemId, item.id), ne(transactions.status, 'CANCELLED')))
  if (existing.length) return { draftTransactionIds: existing.map((r) => r.id) }
  const planId = typeof item.payload.watchlistItemId === 'string' ? item.payload.watchlistItemId : null
  if (!planId) return { draftTransactionIds: [] }
  const [row] = await db
    .select({ item: watchlistItems, inst: instCols })
    .from(watchlistItems)
    .innerJoin(instruments, eq(instruments.id, watchlistItems.instrumentId))
    .where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.id, planId)))
  if (!row || !row.item.portfolioId) return { draftTransactionIds: [] }
  const q = (await getLatestPrices([row.inst.id])).get(row.inst.id)
  if (!q || q.close.lte(0)) return { draftTransactionIds: [] }
  const valuation = await computeValuation(userId)
  const readyPct = typeof item.payload.readyPct === 'number' && item.payload.readyPct > 0 ? item.payload.readyPct : 100
  const { units } = amountFor(row.item, q.close.toNumber(), readyPct, fxOf(row.inst.currency, valuation))
  if (!units) return { draftTransactionIds: [] }
  // board-lot style markets trade whole shares; US stocks and funds allow fractions
  const qty = row.inst.market === 'SET' || row.inst.market === 'MAI' ? units.floor() : units.toDecimalPlaces(4, 1)
  if (qty.lte(0)) return { draftTransactionIds: [] }
  const trancheIds = Array.isArray(item.payload.trancheIds) ? (item.payload.trancheIds as string[]) : []
  const rows = await createTransactions(userId, [
    {
      portfolioId: row.item.portfolioId,
      instrumentId: row.inst.id,
      type: 'BUY',
      tradeDate: valuation.today,
      quantity: qty.toFixed(),
      price: q.close.toFixed(),
      status: 'PENDING_CONFIRM',
      source: 'SYSTEM',
      note: `ร่างจากแผนซื้อ: ${item.title}`.slice(0, 2000),
      actionItemId: item.id,
      meta: { watchlistItemId: planId, trancheIds },
    },
  ])
  return { draftTransactionIds: rows.map((r) => r.id) }
}
