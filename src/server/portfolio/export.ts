/**
 * RPT-04 — export everything the user owns.
 *
 *  - JSON: one bundle with every user table (generic: any table with a `user_id` column is
 *    included automatically, so new module tables are exported without touching this file)
 *    plus child tables that hang off a user-owned parent, and the instruments they reference.
 *  - CSV: the transaction ledger in the import template format, so export → import round-trips.
 *
 * Secrets are never exported: password / session tables are skipped, API token hashes and
 * push-subscription keys are stripped.
 */
import { asc, eq, getTableColumns, getTableName, inArray, is, sql } from 'drizzle-orm'
import { PgTable, type PgColumn } from 'drizzle-orm/pg-core'
import { db, schema } from '@/db'
import { toTemplateCsv, type TemplateRecord } from '@/domain/csv'
import { todayBkk } from '@/domain/dates'
import { D } from '@/domain/money'

export const EXPORT_VERSION = 1

/** never exported at all */
const SKIP_TABLES = new Set(['session', 'account', 'verification', 'user'])
/** columns removed from exported rows */
const REDACT: Record<string, string[]> = {
  api_tokens: ['tokenHash', 'token_hash'],
  push_subscriptions: ['p256dh', 'auth', 'keys'],
}
/** child table → [parent table, child fk column, parent key column] */
const CHILDREN: [child: PgTable, fk: PgColumn, parent: PgTable, parentKey: PgColumn, parentUser: PgColumn][] = [
  [schema.investmentPolicies, schema.investmentPolicies.portfolioId, schema.portfolios, schema.portfolios.id, schema.portfolios.userId],
  [schema.bucketLadderRules, schema.bucketLadderRules.bucketId, schema.buckets, schema.buckets.id, schema.buckets.userId],
  [schema.aiRecommendations, schema.aiRecommendations.aiReportId, schema.aiReports, schema.aiReports.id, schema.aiReports.userId],
  [schema.noteLinks, schema.noteLinks.pageId, schema.notePages, schema.notePages.id, schema.notePages.userId],
]

export type ExportBundle = {
  app: 'portracker'
  version: number
  exportedAt: string
  /** business date of the export, Asia/Bangkok */
  asOf: string
  user: { name: string; email: string }
  /** table name → rows (numeric columns are strings, dates are ISO strings) */
  tables: Record<string, Record<string, unknown>[]>
  /** global instruments referenced by the user's data, so the bundle is self-contained */
  instruments: Record<string, unknown>[]
  counts: Record<string, number>
}

function redact(table: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const cols = REDACT[table]
  if (!cols) return rows
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !cols.includes(k))))
}

function collectInstrumentIds(value: unknown, out: Set<string>, key = ''): void {
  if (Array.isArray(value)) {
    for (const v of value) collectInstrumentIds(v, out, key)
  } else if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const [k, v] of Object.entries(value)) collectInstrumentIds(v, out, k)
  } else if (typeof value === 'string' && /instrumentid$/i.test(key) && /^[0-9a-f-]{36}$/i.test(value)) {
    out.add(value)
  }
}

export async function buildExportBundle(userId: string): Promise<ExportBundle> {
  const [owner] = await db.select().from(schema.user).where(eq(schema.user.id, userId))
  const tables: Record<string, Record<string, unknown>[]> = {}

  for (const candidate of Object.values(schema)) {
    if (!is(candidate, PgTable)) continue
    const name = getTableName(candidate)
    if (SKIP_TABLES.has(name)) continue
    const cols = getTableColumns(candidate) as Record<string, PgColumn>
    const userCol = cols.userId
    if (!userCol) continue
    const order = cols.createdAt ?? cols.date ?? cols.id
    const q = db.select().from(candidate).where(eq(userCol, userId))
    const rows = (await (order ? q.orderBy(asc(order)) : q)) as Record<string, unknown>[]
    tables[name] = redact(name, rows)
  }

  for (const [child, fk, parent, parentKey, parentUser] of CHILDREN) {
    const parents = await db.select({ id: parentKey }).from(parent).where(eq(parentUser, userId))
    const ids = parents.map((p) => p.id as string)
    tables[getTableName(child)] = ids.length
      ? ((await db.select().from(child).where(inArray(fk, ids))) as Record<string, unknown>[])
      : []
  }

  const instrumentIds = new Set<string>()
  collectInstrumentIds(tables, instrumentIds)
  const instruments = instrumentIds.size
    ? await db.select().from(schema.instruments).where(inArray(schema.instruments.id, [...instrumentIds]))
    : []

  return {
    app: 'portracker',
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    asOf: todayBkk(),
    user: { name: owner?.name ?? '', email: owner?.email ?? '' },
    tables,
    instruments: instruments as Record<string, unknown>[],
    counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
  }
}

/** plain decimal string without trailing zeros ('10.50000000' → '10.5'); null stays empty */
const dec = (v: string | null) => (v === null ? null : D(v).toFixed())
const decOrBlank = (v: string) => (D(v).isZero() ? null : D(v).toFixed())

/** Every transaction (all portfolios, all statuses) in the import template format, oldest first. */
export async function buildTransactionsCsv(userId: string): Promise<string> {
  const rows = await db
    .select({
      tx: schema.transactions,
      portfolio: schema.portfolios.name,
      symbol: schema.instruments.symbol,
      market: schema.instruments.market,
    })
    .from(schema.transactions)
    .innerJoin(schema.portfolios, eq(schema.portfolios.id, schema.transactions.portfolioId))
    .leftJoin(schema.instruments, eq(schema.instruments.id, schema.transactions.instrumentId))
    .where(eq(schema.transactions.userId, userId))
    // same processing order as the ledger: date, creation time, then money-in / split / switch-out first
    .orderBy(
      asc(schema.transactions.tradeDate),
      asc(schema.transactions.createdAt),
      sql`case ${schema.transactions.type} when 'DEPOSIT' then 0 when 'FX_CONVERT' then 0 when 'SPLIT' then 1 when 'SWITCH_OUT' then 2 else 3 end`,
      asc(schema.transactions.id),
    )

  const records: TemplateRecord[] = rows.map(({ tx, portfolio, symbol, market }) => ({
    date: tx.tradeDate,
    portfolio,
    type: tx.type,
    symbol,
    market,
    quantity: dec(tx.quantity),
    price: dec(tx.price),
    amount: dec(tx.amount),
    fee: decOrBlank(tx.fee),
    tax: decOrBlank(tx.tax),
    currency: tx.currency,
    fxRate: tx.currency === 'THB' ? null : dec(tx.fxRate),
    splitRatio: typeof tx.meta?.splitRatio === 'number' ? tx.meta.splitRatio : null,
    link: tx.linkGroupId,
    status: tx.status,
    note: tx.note,
  }))
  return toTemplateCsv(records)
}
