/**
 * Transaction read models + the form-facing write helpers (PORT-03, PORT-07, BR-08, TAX-08).
 * All writes still go through `@/server/core/ledger-write`.
 */
import { randomUUID } from 'node:crypto'
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql, type AnyColumn, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { instruments, portfolios, transactions } from '@/db/schema'
import { isValidISODate, todayBkk, type ISODate } from '@/domain/dates'
import {
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  type AssetClass,
  type Currency,
  type Market,
  type TransactionSource,
  type TransactionStatus,
  type TransactionType,
} from '@/domain/enums'
import { D, toNum } from '@/domain/money'
import {
  createTransaction,
  createTransactions,
  deleteTransactions,
  getTransaction,
  heldQuantity,
  transactionInput,
  updateTransaction,
  type TransactionInput,
} from '@/server/core/ledger-write'
import { getLatestPrices, getUsdThb } from '@/server/core/prices'
import { getValuation } from '@/server/core/valuation'
import { invalid, notFound } from '@/server/errors'
import { quoteOn } from '@/server/market'
import { checkSellWarning, type SellWarning } from '@/server/tax'

/** Serializable transaction row for lists and forms (numeric columns stay strings). */
export type TxView = {
  id: string
  portfolioId: string
  portfolioName: string
  instrumentId: string | null
  symbol: string | null
  instrumentName: string | null
  market: Market | null
  assetClass: AssetClass | null
  type: TransactionType
  tradeDate: ISODate
  quantity: string | null
  price: string | null
  amount: string | null
  fee: string
  tax: string
  currency: Currency
  fxRate: string
  status: TransactionStatus
  source: TransactionSource
  note: string | null
  linkGroupId: string | null
  actionItemId: string | null
  importBatchId: string | null
  splitRatio: number | null
  /** signed cash effect in the transaction currency (+ money in, − money out); null when none */
  cashEffect: number | null
  createdAt: string
}

const IN_TYPES: TransactionType[] = ['SELL', 'SWITCH_OUT', 'DIVIDEND', 'INTEREST', 'DEPOSIT']

function cashEffectOf(r: { type: TransactionType; quantity: string | null; price: string | null; amount: string | null; fee: string; tax: string; instrumentId: string | null }): number | null {
  const q = D(r.quantity)
  const p = D(r.price)
  const costs = D(r.fee).plus(D(r.tax))
  switch (r.type) {
    case 'BUY':
    case 'SWITCH_IN':
      return toNum(q.times(p).plus(costs).neg(), 2)
    case 'SELL':
    case 'SWITCH_OUT':
      return toNum(q.times(p).minus(costs), 2)
    case 'DIVIDEND':
    case 'INTEREST':
      return toNum(D(r.amount).minus(D(r.tax)), 2)
    case 'DEPOSIT':
      return toNum(D(r.amount), 2)
    case 'WITHDRAW':
    case 'FEE':
    case 'TAX_WITHHOLDING':
      return toNum(D(r.amount).neg(), 2)
    case 'FX_CONVERT':
      return toNum(q, 2)
    case 'ADJUSTMENT':
      return r.instrumentId ? null : toNum(D(r.amount), 2)
    default:
      return null
  }
}
export const isMoneyIn = (type: TransactionType) => IN_TYPES.includes(type)

const txSelect = {
  tx: transactions,
  portfolioName: portfolios.name,
  symbol: instruments.symbol,
  instrumentName: instruments.name,
  market: instruments.market,
  assetClass: instruments.assetClass,
}

type Joined = {
  tx: typeof transactions.$inferSelect
  portfolioName: string
  symbol: string | null
  instrumentName: string | null
  market: Market | null
  assetClass: AssetClass | null
}

function toView(r: Joined): TxView {
  const t = r.tx
  return {
    id: t.id,
    portfolioId: t.portfolioId,
    portfolioName: r.portfolioName,
    instrumentId: t.instrumentId,
    symbol: r.symbol,
    instrumentName: r.instrumentName,
    market: r.market,
    assetClass: r.assetClass,
    type: t.type,
    tradeDate: t.tradeDate,
    quantity: t.quantity,
    price: t.price,
    amount: t.amount,
    fee: t.fee,
    tax: t.tax,
    currency: t.currency,
    fxRate: t.fxRate,
    status: t.status,
    source: t.source,
    note: t.note,
    linkGroupId: t.linkGroupId,
    actionItemId: t.actionItemId,
    importBatchId: t.importBatchId,
    splitRatio: typeof t.meta?.splitRatio === 'number' ? t.meta.splitRatio : null,
    cashEffect: cashEffectOf(t),
    createdAt: t.createdAt.toISOString(),
  }
}

/** Quick type chips above the ledger: a few groups a non-expert thinks in (not the 13 raw types). */
export const TX_KINDS = {
  trade: ['BUY', 'SELL', 'SWITCH_IN', 'SWITCH_OUT'],
  income: ['DIVIDEND', 'INTEREST'],
  cash: ['DEPOSIT', 'WITHDRAW'],
} as const satisfies Record<string, readonly TransactionType[]>
export type TxKind = keyof typeof TX_KINDS

export type TxFilters = {
  portfolioId?: string
  instrumentId?: string
  type?: TransactionType
  /** a group of types (chips); ignored when `type` is set */
  kind?: TxKind
  status?: TransactionStatus
  from?: ISODate
  to?: ISODate
  q?: string
  importBatchId?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Turns raw search params into safe filters (unknown / malformed values are dropped). */
export function parseTxFilters(sp: Record<string, string | string[] | undefined>): TxFilters {
  const one = (k: string) => {
    const v = sp[k]
    const s = (Array.isArray(v) ? v[0] : v)?.trim()
    return s ? s : undefined
  }
  const uuid = (k: string) => {
    const v = one(k)
    return v && UUID.test(v) ? v : undefined
  }
  const date = (k: string) => {
    const v = one(k)
    return v && isValidISODate(v) ? v : undefined
  }
  const type = one('type') as TransactionType | undefined
  const status = one('status') as TransactionStatus | undefined
  const kind = one('kind') as TxKind | undefined
  return {
    portfolioId: uuid('portfolioId'),
    instrumentId: uuid('instrumentId'),
    type: type && TRANSACTION_TYPES.includes(type) ? type : undefined,
    kind: kind && Object.hasOwn(TX_KINDS, kind) ? kind : undefined,
    status: status && TRANSACTION_STATUSES.includes(status) ? status : undefined,
    from: date('from'),
    to: date('to'),
    q: one('q')?.slice(0, 80),
    importBatchId: uuid('batch'),
  }
}

function whereOf(userId: string, f: TxFilters): SQL | undefined {
  const like = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null
  return and(
    eq(transactions.userId, userId),
    f.portfolioId ? eq(transactions.portfolioId, f.portfolioId) : undefined,
    f.instrumentId ? eq(transactions.instrumentId, f.instrumentId) : undefined,
    f.type ? eq(transactions.type, f.type) : f.kind ? inArray(transactions.type, [...TX_KINDS[f.kind]]) : undefined,
    f.status ? eq(transactions.status, f.status) : undefined,
    f.from ? gte(transactions.tradeDate, f.from) : undefined,
    f.to ? lte(transactions.tradeDate, f.to) : undefined,
    f.importBatchId ? eq(transactions.importBatchId, f.importBatchId) : undefined,
    like ? or(ilike(instruments.symbol, like), ilike(instruments.name, like), ilike(transactions.note, like)) : undefined,
  )
}

export type TxPage = { rows: TxView[]; total: number; page: number; pageSize: number }

export const TX_SORT_KEYS = ['date', 'type', 'symbol', 'portfolio', 'qty', 'price', 'amount'] as const
export type TxSortKey = (typeof TX_SORT_KEYS)[number]
/** Column the ledger is ordered by — the list is paged, so sorting has to happen in the query. */
export type TxSort = { key: TxSortKey; dir: 'asc' | 'desc' }

/** `?sort=amount&dir=asc` → a safe sort (anything unknown falls back to the default, newest first). */
export function parseTxSort(sp: Record<string, string | string[] | undefined>): TxSort | null {
  const one = (k: string) => {
    const v = sp[k]
    return Array.isArray(v) ? v[0] : v
  }
  const key = one('sort') as TxSortKey | undefined
  if (!key || !TX_SORT_KEYS.includes(key)) return null
  return { key, dir: one('dir') === 'asc' ? 'asc' : 'desc' }
}

const nz = (c: AnyColumn) => sql`coalesce(${c}, 0)`
/** The signed amount shown in the list — same cases as `cashEffectOf`, for ordering only. */
const cashEffectSql = sql`(case
  when ${transactions.type} in ('BUY', 'SWITCH_IN') then -(${nz(transactions.quantity)} * ${nz(transactions.price)} + ${transactions.fee} + ${transactions.tax})
  when ${transactions.type} in ('SELL', 'SWITCH_OUT') then ${nz(transactions.quantity)} * ${nz(transactions.price)} - ${transactions.fee} - ${transactions.tax}
  when ${transactions.type} in ('DIVIDEND', 'INTEREST') then ${nz(transactions.amount)} - ${transactions.tax}
  when ${transactions.type} = 'DEPOSIT' then ${nz(transactions.amount)}
  when ${transactions.type} in ('WITHDRAW', 'FEE', 'TAX_WITHHOLDING') then -${nz(transactions.amount)}
  when ${transactions.type} = 'FX_CONVERT' then ${nz(transactions.quantity)}
  when ${transactions.type} = 'ADJUSTMENT' and ${transactions.instrumentId} is null then ${nz(transactions.amount)}
end)`

/** Rows without a value in the sorted column (cash rows have no symbol / quantity) always come last. */
function orderOf(sort: TxSort | null | undefined): SQL[] {
  const newest = [desc(transactions.tradeDate), desc(transactions.createdAt), desc(transactions.id)]
  if (!sort) return newest
  if (sort.key === 'date') return sort.dir === 'desc' ? newest : [asc(transactions.tradeDate), asc(transactions.createdAt), asc(transactions.id)]
  const col: SQL = {
    type: sql`${transactions.type}::text`,
    symbol: sql`lower(${instruments.symbol})`,
    portfolio: sql`lower(${portfolios.name})`,
    // a split / FX row shows "–" in the quantity column
    qty: sql`(case when ${transactions.type} in ('SPLIT', 'FX_CONVERT') then null else ${transactions.quantity} end)`,
    price: sql`${transactions.price}`,
    amount: cashEffectSql,
  }[sort.key]
  return [sort.dir === 'asc' ? sql`${col} asc nulls last` : sql`${col} desc nulls last`, ...newest]
}

/** Newest first unless `opts.sort` says otherwise. Without a status filter, CANCELLED drafts are hidden. */
export async function listTransactions(
  userId: string,
  filters: TxFilters = {},
  opts: { page?: number; pageSize?: number; sort?: TxSort | null } = {},
): Promise<TxPage> {
  const pageSize = Math.min(Math.max(opts.pageSize ?? 50, 1), 500)
  const page = Math.max(opts.page ?? 1, 1)
  const where = and(whereOf(userId, filters), filters.status ? undefined : sql`${transactions.status} <> 'CANCELLED'`)
  const base = () =>
    db
      .select(txSelect)
      .from(transactions)
      .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
      .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
  const [rows, [n]] = await Promise.all([
    base()
      .where(where)
      .orderBy(...orderOf(opts.sort))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ n: count() })
      .from(transactions)
      .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
      .where(where),
  ])
  return { rows: rows.map(toView), total: n?.n ?? 0, page, pageSize }
}

export type MonthNet = { currency: Currency; net: string }

/**
 * Net cash flow per month ('YYYY-MM') of the filtered ledger — the same signed amounts as the list's
 * amount column, summed per currency (a USD portfolio's rows stay in USD). Drafts and cancelled rows
 * don't move money, so only confirmed rows count unless a status filter says otherwise.
 */
export async function getMonthlyNet(userId: string, filters: TxFilters, months: string[]): Promise<Record<string, MonthNet[]>> {
  const wanted = [...new Set(months)].filter((m) => /^\d{4}-\d{2}$/.test(m))
  if (!wanted.length) return {}
  const month = sql<string>`to_char(${transactions.tradeDate}, 'YYYY-MM')`
  const rows = await db
    .select({ month, currency: transactions.currency, net: sql<string | null>`sum(${cashEffectSql})::text` })
    .from(transactions)
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(
      and(
        whereOf(userId, filters),
        filters.status ? undefined : eq(transactions.status, 'CONFIRMED'),
        inArray(month, wanted),
      ),
    )
    .groupBy(month, transactions.currency)
    .orderBy(month, transactions.currency)
  const out: Record<string, MonthNet[]> = {}
  for (const r of rows) {
    if (r.net === null) continue
    ;(out[r.month] ??= []).push({ currency: r.currency, net: D(r.net).toString() })
  }
  return out
}

/** BR-08: drafts waiting for the user to confirm that the trade really happened (oldest first). */
export async function listPendingTransactions(userId: string, portfolioId?: string): Promise<TxView[]> {
  const rows = await db
    .select(txSelect)
    .from(transactions)
    .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.status, 'PENDING_CONFIRM'),
        portfolioId ? eq(transactions.portfolioId, portfolioId) : undefined,
      ),
    )
    .orderBy(asc(transactions.createdAt), asc(transactions.type))
  return rows.map(toView)
}

/** BR-08: the drafts still waiting that were made for these action items (inbox detail). */
export async function listDraftsForActions(userId: string, actionItemIds: string[]): Promise<TxView[]> {
  if (actionItemIds.length === 0) return []
  const rows = await db
    .select(txSelect)
    .from(transactions)
    .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(and(eq(transactions.userId, userId), eq(transactions.status, 'PENDING_CONFIRM'), inArray(transactions.actionItemId, actionItemIds)))
    .orderBy(asc(transactions.createdAt), asc(transactions.type))
  return rows.map(toView)
}

export async function getTransactionView(userId: string, id: string): Promise<TxView> {
  const [row] = await db
    .select(txSelect)
    .from(transactions)
    .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(and(eq(transactions.userId, userId), eq(transactions.id, id)))
  if (!row) throw notFound('ไม่พบรายการนี้')
  return toView(row)
}

/* ───────────────────────────── form prefill ───────────────────────────── */

export type Prefill = {
  /** close on or before the date, instrument currency */
  price: number | null
  priceDate: ISODate | null
  /** THB per 1 USD on or before the date */
  usdThb: number
  usdThbDate: ISODate | null
  /** units held in the portfolio right now (CONFIRMED only); null when no portfolio was given */
  held: number | null
}

/**
 * Values the transaction form fills in for the user (PORT-03 / PORT-07): the close of the
 * trade date — from the provider when it answers, otherwise the last stored price — the
 * USD/THB of that date, and how many units are held.
 */
export async function getPrefill(
  userId: string,
  input: { instrumentId?: string | null; portfolioId?: string | null; date?: ISODate | null },
): Promise<Prefill> {
  const date = input.date && isValidISODate(input.date) ? input.date : todayBkk()
  const usd = await getUsdThb(date)
  let price: number | null = null
  let priceDate: ISODate | null = null
  if (input.instrumentId) {
    const quote = await quoteOn(input.instrumentId, date).catch(() => null)
    if (quote && quote.close > 0) {
      price = quote.close
      priceDate = quote.date
    } else {
      const latest = (await getLatestPrices([input.instrumentId], date)).get(input.instrumentId)
      if (latest) {
        price = toNum(latest.close, 6)
        priceDate = latest.date
      }
    }
  }
  const held =
    input.instrumentId && input.portfolioId
      ? toNum(await heldQuantity(userId, input.portfolioId, input.instrumentId), 8)
      : null
  return { price, priceDate, usdThb: toNum(usd.rate, 6), usdThbDate: usd.date, held }
}

/* ───────────────────────────── save with TAX-08 pre-check ───────────────────────────── */

export const saveTransactionInput = transactionInput.extend({
  /** when set, the existing transaction is replaced */
  id: z.string().uuid().optional(),
  /** the user has seen the sell warnings and wants to save anyway */
  acknowledgeWarnings: z.boolean().optional(),
})
export type SaveTransactionInput = z.input<typeof saveTransactionInput>

export type SaveResult =
  | { saved: true; ids: string[] }
  /** TAX-08: nothing was written — show the warnings and ask again with `acknowledgeWarnings` */
  | { saved: false; warnings: SellWarning[] }

async function sellWarnings(
  userId: string,
  t: { portfolioId: string; instrumentId?: string | null; quantity?: number | string | null; tradeDate: ISODate },
  switchToInstrumentId?: string | null,
): Promise<SellWarning[]> {
  if (!t.instrumentId) return []
  const quantity = Number(String(t.quantity ?? '').replace(/,/g, ''))
  if (!(quantity > 0)) return []
  try {
    return await checkSellWarning(userId, {
      portfolioId: t.portfolioId,
      instrumentId: t.instrumentId,
      quantity,
      tradeDate: t.tradeDate,
      switchToInstrumentId: switchToInstrumentId ?? null,
    })
  } catch (err) {
    // the warning is advisory — a failing tax module must never block bookkeeping
    console.error('[portfolio] checkSellWarning failed', err)
    return []
  }
}

/** Creates or updates one transaction. A SELL / SWITCH_OUT first goes through `checkSellWarning` (TAX-08). */
export async function saveTransaction(userId: string, raw: SaveTransactionInput): Promise<SaveResult> {
  const { id, acknowledgeWarnings, ...input } = raw
  if ((input.type === 'SELL' || input.type === 'SWITCH_OUT') && !acknowledgeWarnings && (input.status ?? 'CONFIRMED') !== 'CANCELLED') {
    const warnings = await sellWarnings(userId, input)
    if (warnings.length > 0) return { saved: false, warnings }
  }
  if (id) {
    const { portfolioId, ...rest } = input
    const existing = await getTransaction(userId, id)
    if (existing.portfolioId !== portfolioId) throw invalid('ย้ายรายการข้ามพอร์ตไม่ได้ — ลบแล้วสร้างใหม่ในพอร์ตที่ถูกต้อง', { portfolioId: 'เปลี่ยนพอร์ตไม่ได้' })
    const row = await updateTransaction(userId, id, {
      ...rest,
      status: rest.status ?? existing.status,
      linkGroupId: rest.linkGroupId ?? existing.linkGroupId,
      actionItemId: rest.actionItemId ?? existing.actionItemId,
      importBatchId: rest.importBatchId ?? existing.importBatchId,
      meta: { ...existing.meta, ...(rest.meta ?? {}) },
    })
    return { saved: true, ids: [row.id] }
  }
  const row = await createTransaction(userId, input)
  return { saved: true, ids: [row.id] }
}

const num = z.union([z.number(), z.string()])

export const switchInput = z.object({
  portfolioId: z.string().uuid(),
  tradeDate: z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง'),
  fromInstrumentId: z.string().uuid({ message: 'กรุณาเลือกกองทุนต้นทาง' }),
  fromQuantity: num,
  fromPrice: num,
  toInstrumentId: z.string().uuid({ message: 'กรุณาเลือกกองทุนปลายทาง' }),
  toQuantity: num,
  toPrice: num,
  fee: num.nullish(),
  note: z.string().max(2000).nullish(),
  journalNote: z.string().max(2000).nullish(),
  mood: z.string().max(30).nullish(),
  status: z.enum(['CONFIRMED', 'PENDING_CONFIRM']).default('CONFIRMED'),
  acknowledgeWarnings: z.boolean().optional(),
})
export type SwitchInput = z.input<typeof switchInput>

/**
 * A fund switch is one user action but two ledger rows: SWITCH_OUT of the old fund and
 * SWITCH_IN of the new one, tied by `linkGroupId` so the original purchase dates carry over
 * to the new lots (TAX-04). The fee is booked on the outgoing leg.
 */
export async function saveSwitch(userId: string, raw: SwitchInput): Promise<SaveResult> {
  const input = switchInput.parse(raw)
  if (input.fromInstrumentId === input.toInstrumentId) {
    throw invalid('กองทุนต้นทางและปลายทางต้องไม่ใช่กองเดียวกัน', { toInstrumentId: 'เลือกกองทุนอื่น' })
  }
  if (!input.acknowledgeWarnings) {
    const warnings = await sellWarnings(
      userId,
      { portfolioId: input.portfolioId, instrumentId: input.fromInstrumentId, quantity: input.fromQuantity, tradeDate: input.tradeDate },
      input.toInstrumentId,
    )
    if (warnings.length > 0) return { saved: false, warnings }
  }
  const linkGroupId = randomUUID()
  const common = { portfolioId: input.portfolioId, tradeDate: input.tradeDate, status: input.status, note: input.note, linkGroupId }
  const legs: TransactionInput[] = [
    {
      ...common,
      type: 'SWITCH_OUT',
      instrumentId: input.fromInstrumentId,
      quantity: input.fromQuantity,
      price: input.fromPrice,
      fee: input.fee,
      journalNote: input.journalNote,
      mood: input.mood,
    },
    { ...common, type: 'SWITCH_IN', instrumentId: input.toInstrumentId, quantity: input.toQuantity, price: input.toPrice },
  ]
  const rows = await createTransactions(userId, legs)
  return { saved: true, ids: rows.map((r) => r.id) }
}

/** Deletes a transaction; a fund-switch leg takes its partner with it so no half switch is left behind. */
export async function removeTransaction(userId: string, id: string): Promise<number> {
  const row = await getTransaction(userId, id)
  if (!row.linkGroupId) return deleteTransactions(userId, [id])
  const group = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.linkGroupId, row.linkGroupId)))
  return deleteTransactions(userId, group.map((g) => g.id))
}

/* ───────────────────────────── quick add (PORT-07) ───────────────────────────── */

export type QuickHolding = {
  portfolioId: string
  portfolioName: string
  instrumentId: string
  symbol: string
  name: string
  market: Market
  currency: Currency
  assetClass: AssetClass
  quantity: number
  price: number
  priceDate: ISODate | null
  lastTradeDate: ISODate | null
}

export type QuickAddData = {
  today: ISODate
  usdThb: number
  /** current holdings, most recently traded first */
  holdings: QuickHolding[]
  portfolios: { id: string; name: string; currency: Currency }[]
  /** the fee of the latest confirmed BUY / SELL per portfolio (prefills quick add); missing → 0 */
  lastFees: Record<string, { BUY?: string; SELL?: string }>
}

export async function getQuickAddData(userId: string): Promise<QuickAddData> {
  const v = await getValuation(userId)
  // "most recent first": by the latest ledger activity on the position, any type (dividends count)
  const ids = v.portfolios.map((p) => p.id)
  const lastActivity = new Map<string, string>()
  if (ids.length) {
    const rows = await db
      .select({
        portfolioId: transactions.portfolioId,
        instrumentId: transactions.instrumentId,
        last: sql<string>`max(${transactions.tradeDate})::text`,
      })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), inArray(transactions.portfolioId, ids), eq(transactions.status, 'CONFIRMED')))
      .groupBy(transactions.portfolioId, transactions.instrumentId)
    for (const r of rows) if (r.instrumentId) lastActivity.set(`${r.portfolioId}:${r.instrumentId}`, r.last)
  }
  const lastFees: QuickAddData['lastFees'] = {}
  if (ids.length) {
    const feeRows = await db
      .selectDistinctOn([transactions.portfolioId, transactions.type], {
        portfolioId: transactions.portfolioId,
        type: transactions.type,
        fee: transactions.fee,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          inArray(transactions.portfolioId, ids),
          eq(transactions.status, 'CONFIRMED'),
          inArray(transactions.type, ['BUY', 'SELL']),
        ),
      )
      .orderBy(transactions.portfolioId, transactions.type, desc(transactions.tradeDate), desc(transactions.createdAt))
    for (const r of feeRows) {
      if (r.type !== 'BUY' && r.type !== 'SELL') continue
      lastFees[r.portfolioId] = { ...lastFees[r.portfolioId], [r.type]: D(r.fee).toString() }
    }
  }
  const holdings: QuickHolding[] = v.portfolios.flatMap((p) =>
    p.holdings.map((h) => ({
      portfolioId: p.id,
      portfolioName: p.name,
      instrumentId: h.instrumentId,
      symbol: h.symbol,
      name: h.name,
      market: h.market,
      currency: h.currency,
      assetClass: h.assetClass,
      quantity: h.quantity,
      price: h.price,
      priceDate: h.priceDate,
      lastTradeDate: lastActivity.get(`${p.id}:${h.instrumentId}`) ?? h.lastTradeDate,
    })),
  )
  holdings.sort((a, b) => (b.lastTradeDate ?? '').localeCompare(a.lastTradeDate ?? '') || a.symbol.localeCompare(b.symbol))
  return {
    today: v.today,
    usdThb: v.usdThb,
    holdings,
    portfolios: v.portfolios.map((p) => ({ id: p.id, name: p.name, currency: p.currency })),
    lastFees,
  }
}

/* ───────────────────────────── income (dividends / interest) ───────────────────────────── */

export type IncomeRow = {
  id: string
  date: ISODate
  type: 'DIVIDEND' | 'INTEREST'
  instrumentId: string | null
  symbol: string | null
  currency: Currency
  /** gross, transaction currency */
  amount: number
  tax: number
  net: number
  netThb: number
}

export type IncomeSummary = {
  rows: IncomeRow[]
  /** net per calendar year, newest first — THB and the portfolio currency (`net`) */
  byYear: { year: number; netThb: number; net: number }[]
  /** net per instrument, largest first ('' = interest without an instrument) */
  bySymbol: { instrumentId: string | null; symbol: string; netThb: number; net: number }[]
  totalNetThb: number
}

/** Dividends and interest received in one portfolio (CONFIRMED only), newest first. */
export async function getPortfolioIncome(userId: string, portfolioId: string): Promise<IncomeSummary> {
  const rows = await db
    .select({ tx: transactions, symbol: instruments.symbol })
    .from(transactions)
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.portfolioId, portfolioId),
        eq(transactions.status, 'CONFIRMED'),
        inArray(transactions.type, ['DIVIDEND', 'INTEREST']),
      ),
    )
    .orderBy(desc(transactions.tradeDate), desc(transactions.createdAt))
  // every transaction of a portfolio is in the portfolio currency, so native sums are safe
  const years = new Map<number, { thb: ReturnType<typeof D>; net: ReturnType<typeof D> }>()
  const symbols = new Map<string, { instrumentId: string | null; symbol: string; thb: ReturnType<typeof D>; net: ReturnType<typeof D> }>()
  let total = D(0)
  const out: IncomeRow[] = rows.map(({ tx, symbol }) => {
    const gross = D(tx.amount)
    const net = gross.minus(D(tx.tax))
    const netThb = net.times(D(tx.fxRate))
    const year = Number(tx.tradeDate.slice(0, 4))
    const y = years.get(year) ?? { thb: D(0), net: D(0) }
    years.set(year, { thb: y.thb.plus(netThb), net: y.net.plus(net) })
    const key = tx.instrumentId ?? ''
    const cur = symbols.get(key) ?? { instrumentId: tx.instrumentId, symbol: symbol ?? '', thb: D(0), net: D(0) }
    cur.thb = cur.thb.plus(netThb)
    cur.net = cur.net.plus(net)
    symbols.set(key, cur)
    total = total.plus(netThb)
    return {
      id: tx.id,
      date: tx.tradeDate,
      type: tx.type as 'DIVIDEND' | 'INTEREST',
      instrumentId: tx.instrumentId,
      symbol,
      currency: tx.currency,
      amount: toNum(gross, 2),
      tax: toNum(tx.tax, 2),
      net: toNum(net, 2),
      netThb: toNum(netThb, 2),
    }
  })
  return {
    rows: out,
    byYear: [...years].sort((a, b) => b[0] - a[0]).map(([year, v]) => ({ year, netThb: toNum(v.thb, 2), net: toNum(v.net, 2) })),
    bySymbol: [...symbols.values()]
      .sort((a, b) => b.thb.cmp(a.thb))
      .map((s) => ({ instrumentId: s.instrumentId, symbol: s.symbol, netThb: toNum(s.thb, 2), net: toNum(s.net, 2) })),
    totalNetThb: toNum(total, 2),
  }
}
