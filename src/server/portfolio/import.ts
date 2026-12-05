/**
 * CSV import (PORT-06, D-14): preview with per-row validation → confirm in one batch →
 * undo. Parsing / column mapping / shape validation is pure (`@/domain/csv`); this service
 * adds what needs the database: which portfolio a row belongs to, which instrument a symbol
 * means and whether its currency fits the portfolio.
 */
import { randomUUID } from 'node:crypto'
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { importBatches, importMappings, instruments, portfolios, transactions, type CsvMapping } from '@/db/schema'
import {
  CSV_FIELDS,
  mapCsvRows,
  missingRequiredColumns,
  type CsvColumnMapping,
  type CsvRow,
  type CsvRowError,
} from '@/domain/csv'
import { todayBkk } from '@/domain/dates'
import { CURRENCIES, MARKETS, TRANSACTION_TYPES, type Market, type TransactionStatus, type TransactionType } from '@/domain/enums'
import { createTransactions, deleteTransactions, type TransactionInput } from '@/server/core/ledger-write'
import { AppError, invalid, notFound } from '@/server/errors'
import { ensureInstrument, searchInstruments, type InstrumentCandidate } from '@/server/market'

export const MAX_IMPORT_ROWS = 5000

const mappingSchema = z.object({
  columns: z.record(z.string(), z.string()),
  dateFormat: z.string().max(10).optional(),
  typeMap: z.record(z.string(), z.enum(TRANSACTION_TYPES)).optional(),
  defaults: z.object({ currency: z.enum(CURRENCIES).optional(), market: z.enum(MARKETS).optional() }).optional(),
})

export const importInput = z.object({
  /** portfolio for rows without a `portfolio` column value */
  portfolioId: z.string().uuid().nullish(),
  /** parsed CSV records (header → cell) */
  records: z.array(z.record(z.string(), z.string())).max(MAX_IMPORT_ROWS, `นำเข้าได้ครั้งละไม่เกิน ${MAX_IMPORT_ROWS} แถว`),
  mapping: mappingSchema,
  fileName: z.string().max(200).nullish(),
})
export type ImportInput = z.input<typeof importInput>

export const commitInput = importInput.extend({
  /** import the valid rows and leave the invalid ones out */
  skipInvalid: z.boolean().optional(),
  /** the file is a partial history: do not refuse sells that exceed what the ledger knows */
  allowOversell: z.boolean().optional(),
  /** remember the mapping under this broker name */
  saveMappingAs: z.string().trim().max(60).nullish(),
})
export type CommitInput = z.input<typeof commitInput>

export type PreviewRow = {
  line: number
  date: string | null
  type: TransactionType | null
  portfolioId: string | null
  portfolioName: string | null
  symbol: string | null
  instrumentName: string | null
  /** the instrument is not in our table yet — it will be created on confirm */
  isNewInstrument: boolean
  quantity: string | null
  price: string | null
  amount: string | null
  fee: string | null
  tax: string | null
  status: TransactionStatus
  note: string | null
  errors: CsvRowError[]
}

export type ImportPreview = {
  rows: PreviewRow[]
  total: number
  valid: number
  invalid: number
  newInstruments: string[]
}

type Resolved =
  | { kind: 'local'; id: string; name: string; currency: string; market: Market }
  | { kind: 'remote'; candidate: InstrumentCandidate }
  | { kind: 'missing' }

const cleanMapping = (m: z.output<typeof mappingSchema>): CsvColumnMapping => ({
  columns: Object.fromEntries(Object.entries(m.columns).filter(([k, v]) => (CSV_FIELDS as readonly string[]).includes(k) && v !== '')),
  dateFormat: m.dateFormat,
  typeMap: m.typeMap,
  defaults: m.defaults,
})

type Analysis = {
  rows: (CsvRow & { portfolioId: string | null; portfolioName: string | null; resolved: Resolved | null })[]
}

async function analyse(userId: string, input: z.output<typeof importInput>): Promise<Analysis> {
  const mapping = cleanMapping(input.mapping)
  const missing = missingRequiredColumns(mapping.columns)
  if (missing.length) throw invalid('ยังไม่ได้จับคู่คอลัมน์ วันที่ และ ประเภทรายการ', Object.fromEntries(missing.map((f) => [f, 'ต้องเลือกคอลัมน์'])))

  const pfs = await db.select().from(portfolios).where(eq(portfolios.userId, userId))
  const byName = new Map(pfs.map((p) => [p.name.trim().toLowerCase(), p]))
  const fallback = input.portfolioId ? pfs.find((p) => p.id === input.portfolioId) : undefined
  if (input.portfolioId && !fallback) throw notFound('ไม่พบพอร์ตนี้')

  const rows = mapCsvRows(input.records, mapping, { today: todayBkk() })

  // 1) which portfolio
  const placed = rows.map((r) => {
    let pf = fallback
    if (r.portfolio) {
      pf = byName.get(r.portfolio.trim().toLowerCase())
      if (!pf) r.errors.push({ field: 'portfolio', code: 'PORTFOLIO_NOT_FOUND', value: r.portfolio })
    } else if (!pf) {
      r.errors.push({ field: 'portfolio', code: 'PORTFOLIO_REQUIRED' })
    }
    if (pf && r.currency && r.currency !== pf.currency) {
      r.errors.push({ field: 'currency', code: 'CURRENCY_MISMATCH', value: `${r.currency} ≠ ${pf.currency}` })
    }
    return { ...r, portfolioId: pf?.id ?? null, portfolioName: pf?.name ?? null, pfCurrency: pf?.currency ?? null }
  })

  // 2) which instrument: local table first (exact symbol, case-insensitive), then the providers
  const symbols = [...new Set(placed.map((r) => r.symbol?.toLowerCase()).filter((s): s is string => !!s))]
  const local = symbols.length
    ? await db.select().from(instruments).where(inArray(sql`lower(${instruments.symbol})`, symbols))
    : []
  const remoteCache = new Map<string, InstrumentCandidate[]>()
  const lookupRemote = async (symbol: string, market: Market | null): Promise<InstrumentCandidate[]> => {
    const key = `${symbol.toLowerCase()}|${market ?? ''}`
    let hit = remoteCache.get(key)
    if (!hit) {
      try {
        const found = await searchInstruments(symbol, { market: market ?? undefined, limit: 10 })
        hit = found.filter((c) => c.symbol.toLowerCase() === symbol.toLowerCase())
      } catch (err) {
        console.error('[import] instrument search failed', err)
        hit = []
      }
      remoteCache.set(key, hit)
    }
    return hit
  }

  const out: Analysis['rows'] = []
  for (const r of placed) {
    const { pfCurrency, ...row } = r
    let resolved: Resolved | null = null
    if (row.symbol) {
      const sym = row.symbol.toLowerCase()
      const pool = local.filter((i) => i.symbol.toLowerCase() === sym && (!row.market || i.market === row.market))
      // same ticker on two markets: prefer the one that trades in the portfolio currency
      const pick = pool.find((i) => i.currency === pfCurrency) ?? pool[0]
      if (pick) {
        resolved = { kind: 'local', id: pick.id, name: pick.name, currency: pick.currency, market: pick.market }
      } else {
        const candidates = await lookupRemote(row.symbol, row.market)
        const cand = candidates.find((c) => c.currency === pfCurrency) ?? candidates[0]
        if (cand?.id) {
          resolved = { kind: 'local', id: cand.id, name: cand.name, currency: cand.currency, market: cand.market }
        } else if (cand) {
          resolved = { kind: 'remote', candidate: cand }
        } else {
          resolved = { kind: 'missing' }
          row.errors.push({ field: 'symbol', code: 'SYMBOL_NOT_FOUND', value: row.symbol })
        }
      }
      const cur = resolved.kind === 'local' ? resolved.currency : resolved.kind === 'remote' ? resolved.candidate.currency : null
      if (cur && pfCurrency && cur !== pfCurrency) {
        row.errors.push({ field: 'symbol', code: 'CURRENCY_MISMATCH', value: `${row.symbol} ${cur} ≠ ${pfCurrency}` })
      }
    }
    out.push({ ...row, resolved })
  }
  return { rows: out }
}

function toPreview(a: Analysis): ImportPreview {
  const rows: PreviewRow[] = a.rows.map((r) => ({
    line: r.line,
    date: r.date,
    type: r.type,
    portfolioId: r.portfolioId,
    portfolioName: r.portfolioName,
    symbol: r.symbol,
    instrumentName: r.resolved?.kind === 'local' ? r.resolved.name : r.resolved?.kind === 'remote' ? r.resolved.candidate.name : null,
    isNewInstrument: r.resolved?.kind === 'remote',
    quantity: r.quantity,
    price: r.price,
    amount: r.amount,
    fee: r.fee,
    tax: r.tax,
    status: r.status,
    note: r.note,
    errors: r.errors,
  }))
  const invalid = rows.filter((r) => r.errors.length > 0).length
  return {
    rows,
    total: rows.length,
    valid: rows.length - invalid,
    invalid,
    newInstruments: [...new Set(rows.filter((r) => r.isNewInstrument && r.symbol).map((r) => r.symbol!))],
  }
}

/** Step 3 of the wizard: nothing is written. */
export async function previewImport(userId: string, raw: ImportInput): Promise<ImportPreview> {
  return toPreview(await analyse(userId, importInput.parse(raw)))
}

export type ImportResult = { batchId: string; created: number; skipped: number }

/**
 * Step 4: saves all valid rows atomically as one import batch (so it can be undone).
 * Refuses to save when any row is invalid unless `skipInvalid` is set.
 */
export async function commitImport(userId: string, raw: CommitInput): Promise<ImportResult> {
  const input = commitInput.parse(raw)
  const analysis = await analyse(userId, input)
  const good = analysis.rows.filter((r) => r.errors.length === 0)
  const bad = analysis.rows.length - good.length
  if (bad > 0 && !input.skipInvalid) {
    throw new AppError('VALIDATION', `มี ${bad} แถวที่ยังมีข้อผิดพลาด — แก้ไฟล์ หรือเลือก "ข้ามแถวที่ผิด"`, undefined, { invalid: bad })
  }
  if (good.length === 0) throw invalid('ไม่มีแถวที่นำเข้าได้')

  // create instruments that only exist at the provider (back-fills prices, best effort)
  const created = new Map<string, string>()
  for (const r of good) {
    if (r.resolved?.kind !== 'remote') continue
    const key = `${r.resolved.candidate.market}:${r.resolved.candidate.symbol}`
    if (!created.has(key)) created.set(key, (await ensureInstrument(r.resolved.candidate)).id)
  }

  const [batch] = await db
    .insert(importBatches)
    .values({ userId, portfolioId: input.portfolioId ?? null, fileName: input.fileName ?? null, rowCount: good.length })
    .returning()
  const links = new Map<string, string>()
  const inputs: TransactionInput[] = good.map((r) => {
    const instrumentId =
      r.resolved?.kind === 'local'
        ? r.resolved.id
        : r.resolved?.kind === 'remote'
          ? created.get(`${r.resolved.candidate.market}:${r.resolved.candidate.symbol}`)!
          : null
    let linkGroupId: string | null = null
    if (r.link) {
      const key = `${r.portfolioId}:${r.link}`
      linkGroupId = links.get(key) ?? randomUUID()
      links.set(key, linkGroupId)
    }
    return {
      portfolioId: r.portfolioId!,
      instrumentId,
      type: r.type!,
      tradeDate: r.date!,
      quantity: r.quantity,
      price: r.price,
      amount: r.amount,
      fee: r.fee,
      tax: r.tax,
      fxRate: r.fxRate,
      status: r.status,
      source: 'CSV',
      note: r.note,
      linkGroupId,
      importBatchId: batch!.id,
      meta: r.type === 'SPLIT' && r.splitRatio ? { splitRatio: Number(r.splitRatio) } : undefined,
    }
  })

  try {
    await createTransactions(userId, inputs, { allowOversell: input.allowOversell })
  } catch (err) {
    await db.delete(importBatches).where(eq(importBatches.id, batch!.id))
    throw err
  }
  if (input.saveMappingAs) await saveMapping(userId, input.saveMappingAs, cleanMapping(input.mapping))
  return { batchId: batch!.id, created: inputs.length, skipped: bad }
}

export type ImportBatchView = {
  id: string
  fileName: string | null
  portfolioName: string | null
  rowCount: number
  /** transactions of the batch that still exist */
  remaining: number
  createdAt: string
}

export async function listImportBatches(userId: string, limit = 20): Promise<ImportBatchView[]> {
  const rows = await db
    .select({
      id: importBatches.id,
      fileName: importBatches.fileName,
      rowCount: importBatches.rowCount,
      createdAt: importBatches.createdAt,
      portfolioName: portfolios.name,
      remaining: sql<number>`(select count(*)::int from ${transactions} where ${transactions.importBatchId} = ${importBatches.id})`,
    })
    .from(importBatches)
    .leftJoin(portfolios, eq(portfolios.id, importBatches.portfolioId))
    .where(eq(importBatches.userId, userId))
    .orderBy(desc(importBatches.createdAt))
    .limit(limit)
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
}

/** Undo: deletes every transaction of the batch (and the batch). Fails if later sales depend on it. */
export async function undoImport(userId: string, batchId: string): Promise<number> {
  const [batch] = await db
    .select()
    .from(importBatches)
    .where(and(eq(importBatches.userId, userId), eq(importBatches.id, batchId)))
  if (!batch) throw notFound('ไม่พบการนำเข้าครั้งนี้')
  const ids = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.importBatchId, batchId)))
  const removed = await deleteTransactions(userId, ids.map((r) => r.id))
  await db.delete(importBatches).where(eq(importBatches.id, batchId))
  return removed
}

/* ───────────────────────────── saved mappings per broker ───────────────────────────── */

export type SavedMapping = { id: string; name: string; mapping: CsvColumnMapping }

export async function listMappings(userId: string): Promise<SavedMapping[]> {
  const rows = await db
    .select()
    .from(importMappings)
    .where(eq(importMappings.userId, userId))
    .orderBy(desc(importMappings.updatedAt))
  return rows.map((r) => ({ id: r.id, name: r.name, mapping: r.mapping as CsvColumnMapping }))
}

/** Upsert by broker name (case-insensitive). */
export async function saveMapping(userId: string, name: string, mapping: CsvColumnMapping): Promise<SavedMapping> {
  const clean = name.trim()
  if (!clean) throw invalid('กรุณาตั้งชื่อ เช่น ชื่อโบรกเกอร์', { name: 'กรุณาตั้งชื่อ' })
  const value = mapping as CsvMapping
  const [existing] = await db
    .select()
    .from(importMappings)
    .where(and(eq(importMappings.userId, userId), sql`lower(${importMappings.name}) = ${clean.toLowerCase()}`))
  if (existing) {
    await db.update(importMappings).set({ name: clean, mapping: value }).where(eq(importMappings.id, existing.id))
    return { id: existing.id, name: clean, mapping }
  }
  const [row] = await db.insert(importMappings).values({ userId, name: clean, mapping: value }).returning()
  return { id: row!.id, name: clean, mapping }
}

export async function deleteMapping(userId: string, id: string): Promise<void> {
  await db.delete(importMappings).where(and(eq(importMappings.userId, userId), eq(importMappings.id, id)))
}

export async function countImportBatches(userId: string): Promise<number> {
  const [n] = await db.select({ n: count() }).from(importBatches).where(eq(importBatches.userId, userId))
  return n?.n ?? 0
}
