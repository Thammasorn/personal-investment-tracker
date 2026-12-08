/**
 * Write side of the ledger — the ONLY place that inserts / edits / deletes transactions.
 * Every module (PORT forms, CSV import, quick-add, bucket deposits, AI drafts) goes through
 * here so validation, snapshots and the journal stay consistent.
 *
 * Rules enforced
 *  - the portfolio belongs to the user; transaction currency = portfolio currency
 *  - the instrument (when present) trades in the portfolio currency
 *  - required fields per type (see `@/domain/positions` header)
 *  - a CONFIRMED sale can not exceed the quantity held on that date (unless `allowOversell`)
 *  - USD transactions without an fxRate get the USD/THB of the trade date
 *  - only CONFIRMED rows touch positions (BR-08); snapshots are rebuilt from the earliest touched date
 */
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { instruments, portfolios, transactions, type TransactionMeta } from '@/db/schema'
import { isValidISODate, todayBkk, type ISODate } from '@/domain/dates'
import {
  CURRENCIES,
  TRANSACTION_SOURCES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  type TransactionType,
} from '@/domain/enums'
import { D, ZERO } from '@/domain/money'
import { buildLedger, positionKey } from '@/domain/positions'
import { AppError, invalid, notFound } from '../errors'
import { syncActionAfterDrafts } from './inbox'
import { addJournalEntry } from './journal'
import { loadLedger, toLedgerTx, type TransactionRow } from './ledger'
import { getUsdThb } from './prices'
import { getSettings } from './settings'
import { afterLedgerChange } from './snapshots'

const isNumeric = (v: string) => v !== '' && Number.isFinite(Number(v))
/** number | numeric string (commas allowed) | '' | null | undefined → numeric string or null */
const optNum = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .refine((v) => v == null || typeof v === 'number' || v.trim() === '' || isNumeric(v.replace(/,/g, '').trim()), 'ตัวเลขไม่ถูกต้อง')
const norm = (v: number | string | null | undefined): string | null => {
  if (v == null) return null
  const s = typeof v === 'number' ? String(v) : v.replace(/,/g, '').trim()
  return s === '' ? null : s
}
const isoDate = z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง')

export const transactionInput = z.object({
  portfolioId: z.string().uuid(),
  instrumentId: z.string().uuid().nullish(),
  type: z.enum(TRANSACTION_TYPES),
  tradeDate: isoDate,
  quantity: optNum,
  price: optNum,
  amount: optNum,
  fee: optNum,
  tax: optNum,
  currency: z.enum(CURRENCIES).optional(),
  /** THB per 1 unit of currency; filled automatically when omitted */
  fxRate: optNum,
  status: z.enum(TRANSACTION_STATUSES).default('CONFIRMED'),
  source: z.enum(TRANSACTION_SOURCES).default('MANUAL'),
  note: z.string().max(2000).nullish(),
  linkGroupId: z.string().uuid().nullish(),
  actionItemId: z.string().uuid().nullish(),
  importBatchId: z.string().uuid().nullish(),
  meta: z.record(z.string(), z.unknown()).optional(),
  /** REV-04: optional reason / mood written to the decision journal */
  journalNote: z.string().max(2000).nullish(),
  mood: z.string().max(30).nullish(),
})
export type TransactionInput = z.input<typeof transactionInput>
type Raw = z.output<typeof transactionInput>
type Parsed = Omit<Raw, 'quantity' | 'price' | 'amount' | 'fee' | 'tax' | 'fxRate'> & {
  quantity: string | null
  price: string | null
  amount: string | null
  fee: string | null
  tax: string | null
  fxRate: string | null
}
const normalize = (r: Raw): Parsed => ({
  ...r,
  quantity: norm(r.quantity),
  price: norm(r.price),
  amount: norm(r.amount),
  fee: norm(r.fee),
  tax: norm(r.tax),
  fxRate: norm(r.fxRate),
})

const NEEDS_TRADE: TransactionType[] = ['BUY', 'SELL', 'SWITCH_IN', 'SWITCH_OUT']
const NEEDS_AMOUNT: TransactionType[] = ['DIVIDEND', 'INTEREST', 'DEPOSIT', 'WITHDRAW', 'FEE', 'TAX_WITHHOLDING']
const JOURNAL_KIND: Partial<Record<TransactionType, string>> = {
  BUY: 'BUY',
  SELL: 'SELL',
  SWITCH_IN: 'SWITCH',
  SWITCH_OUT: 'SWITCH',
}

function checkShape(t: Parsed): void {
  const errs: Record<string, string> = {}
  const pos = (v: string | null) => v !== null && D(v).gt(0)
  if (NEEDS_TRADE.includes(t.type)) {
    if (!t.instrumentId) errs.instrumentId = 'กรุณาเลือกหลักทรัพย์'
    if (!pos(t.quantity)) errs.quantity = 'จำนวนต้องมากกว่า 0'
    if (t.price === null || D(t.price).lt(0)) errs.price = 'กรุณาใส่ราคา'
  } else if (NEEDS_AMOUNT.includes(t.type)) {
    if (!pos(t.amount)) errs.amount = 'จำนวนเงินต้องมากกว่า 0'
    if (t.type === 'DIVIDEND' && !t.instrumentId) errs.instrumentId = 'กรุณาเลือกหลักทรัพย์ที่จ่ายปันผล'
  } else if (t.type === 'FX_CONVERT') {
    if (!pos(t.amount)) errs.amount = 'กรุณาใส่จำนวนเงินบาทที่แลก'
    if (!pos(t.quantity)) errs.quantity = 'กรุณาใส่จำนวนเงินต่างประเทศที่ได้รับ'
  } else if (t.type === 'SPLIT') {
    if (!t.instrumentId) errs.instrumentId = 'กรุณาเลือกหลักทรัพย์'
    const r = Number((t.meta as TransactionMeta | undefined)?.splitRatio)
    if (!(r > 0)) errs['meta.splitRatio'] = 'กรุณาใส่อัตราส่วนแตกหุ้น (เช่น 4 สำหรับ 4:1)'
  } else if (t.type === 'ADJUSTMENT') {
    if (t.instrumentId) {
      if (t.quantity === null || D(t.quantity).isZero()) errs.quantity = 'กรุณาใส่จำนวนที่ปรับ (+/−)'
      if (t.price === null || D(t.price).lt(0)) errs.price = 'กรุณาใส่ราคาต่อหน่วย'
    } else if (t.amount === null || D(t.amount).isZero()) errs.amount = 'กรุณาใส่จำนวนเงินที่ปรับ (+/−)'
  }
  if (t.fee !== null && D(t.fee).lt(0)) errs.fee = 'ค่าธรรมเนียมติดลบไม่ได้'
  if (t.tax !== null && D(t.tax).lt(0)) errs.tax = 'ภาษีติดลบไม่ได้'
  if (t.tradeDate > todayBkk() && t.status === 'CONFIRMED') errs.tradeDate = 'วันที่ทำรายการอยู่ในอนาคต'
  if (Object.keys(errs).length) throw invalid(Object.values(errs)[0]!, errs)
}

async function loadContext(userId: string, portfolioIds: string[], instrumentIds: string[]) {
  const pfs = await db
    .select()
    .from(portfolios)
    .where(and(eq(portfolios.userId, userId), inArray(portfolios.id, portfolioIds)))
  const insts = instrumentIds.length ? await db.select().from(instruments).where(inArray(instruments.id, instrumentIds)) : []
  return { pfs: new Map(pfs.map((p) => [p.id, p])), insts: new Map(insts.map((i) => [i.id, i])) }
}

async function toRow(
  userId: string,
  t: Parsed,
  ctx: Awaited<ReturnType<typeof loadContext>>,
  fxCache: Map<ISODate, string>,
): Promise<typeof transactions.$inferInsert> {
  const pf = ctx.pfs.get(t.portfolioId)
  if (!pf) throw notFound('ไม่พบพอร์ตนี้')
  if (t.currency && t.currency !== pf.currency) {
    throw invalid(`รายการต้องเป็นสกุลเงินเดียวกับพอร์ต (${pf.currency})`, { currency: 'สกุลเงินไม่ตรงกับพอร์ต' })
  }
  if (t.instrumentId) {
    const inst = ctx.insts.get(t.instrumentId)
    if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
    if (inst.currency !== pf.currency) {
      throw invalid(`${inst.symbol} ซื้อขายเป็น ${inst.currency} แต่พอร์ตนี้เป็น ${pf.currency}`, {
        instrumentId: 'สกุลเงินของหลักทรัพย์ไม่ตรงกับพอร์ต',
      })
    }
  }
  checkShape(t)

  let fxRate = t.fxRate
  if (pf.currency === 'THB') fxRate = '1'
  else if (t.type === 'FX_CONVERT' && t.amount && t.quantity && !fxRate) {
    fxRate = D(t.amount).div(D(t.quantity)).toFixed(6)
  } else if (!fxRate || D(fxRate).lte(0)) {
    let cached = fxCache.get(t.tradeDate)
    if (!cached) fxCache.set(t.tradeDate, (cached = (await getUsdThb(t.tradeDate)).rate.toFixed(6)))
    fxRate = cached
  }

  return {
    userId,
    portfolioId: t.portfolioId,
    instrumentId: t.instrumentId ?? null,
    type: t.type,
    tradeDate: t.tradeDate,
    quantity: t.quantity,
    price: t.price,
    amount: t.amount,
    fee: t.fee ?? '0',
    tax: t.tax ?? '0',
    currency: pf.currency,
    fxRate,
    status: t.status,
    source: t.source,
    note: t.note ?? null,
    linkGroupId: t.linkGroupId ?? null,
    actionItemId: t.actionItemId ?? null,
    importBatchId: t.importBatchId ?? null,
    meta: (t.meta ?? {}) as TransactionMeta,
  }
}

/** Throws when replaying the ledger (with `candidate` rows swapped in) would sell more than is held. */
async function assertNoOversell(userId: string, portfolioIds: string[], mutate: (rows: TransactionRow[]) => TransactionRow[]) {
  const [settings, loaded] = await Promise.all([
    getSettings(userId),
    loadLedger(userId, { portfolioIds, includeArchived: true }),
  ])
  const rows = mutate(loaded.rows).filter((r) => r.status === 'CONFIRMED')
  const ledger = buildLedger(
    rows.map((r, i) => toLedgerTx(r, i)),
    { costMethod: settings.costMethod, trackCash: (id) => loaded.portfolios.find((p) => p.id === id)?.trackCash ?? false },
  )
  const over = ledger.warnings.find((w) => w.code === 'OVERSELL')
  if (over) {
    const row = rows.find((r) => r.id === over.txId)
    const inst = row?.instrumentId
      ? (await db.select({ symbol: instruments.symbol }).from(instruments).where(eq(instruments.id, row.instrumentId)))[0]
      : undefined
    throw new AppError(
      'VALIDATION',
      `ขายเกินจำนวนที่ถืออยู่${inst ? ` (${inst.symbol})` : ''} ณ วันที่ ${row?.tradeDate ?? ''} — ตรวจจำนวนหรือวันที่อีกครั้ง`,
      { quantity: 'เกินจำนวนที่ถืออยู่' },
    )
  }
  return ledger
}

export type CreateOptions = {
  /** skip the "cannot sell more than held" check (CSV imports of partial history) */
  allowOversell?: boolean
  /** skip snapshot rebuild — caller will do it (bulk imports) */
  skipRebuild?: boolean
}

/** Inserts one or more transactions atomically. Returns the stored rows in input order. */
export async function createTransactions(
  userId: string,
  inputs: TransactionInput[],
  opts: CreateOptions = {},
): Promise<TransactionRow[]> {
  if (inputs.length === 0) return []
  const parsed = inputs.map((i, idx) => {
    const r = transactionInput.safeParse(i)
    if (!r.success) {
      const issue = r.error.issues[0]
      throw invalid(`แถวที่ ${idx + 1}: ${issue?.message ?? 'ข้อมูลไม่ถูกต้อง'}`, { [issue?.path.join('.') ?? 'row']: issue?.message ?? '' })
    }
    return normalize(r.data)
  })
  const ctx = await loadContext(
    userId,
    [...new Set(parsed.map((p) => p.portfolioId))],
    [...new Set(parsed.map((p) => p.instrumentId).filter((x): x is string => !!x))],
  )
  const fxCache = new Map<ISODate, string>()
  const values: (typeof transactions.$inferInsert)[] = []
  for (const p of parsed) values.push(await toRow(userId, p, ctx, fxCache))

  const portfolioIds = [...new Set(values.map((v) => v.portfolioId))]
  if (!opts.allowOversell && values.some((v) => v.status === 'CONFIRMED' && ['SELL', 'SWITCH_OUT', 'ADJUSTMENT'].includes(v.type))) {
    const now = new Date()
    await assertNoOversell(userId, portfolioIds, (rows) => [
      ...rows,
      ...values.map(
        (v, i) =>
          ({
            ...v,
            id: `new-${i}`,
            createdAt: new Date(now.getTime() + i),
            updatedAt: now,
            fee: v.fee ?? '0',
            tax: v.tax ?? '0',
            fxRate: v.fxRate ?? '1',
            meta: v.meta ?? {},
          }) as unknown as TransactionRow,
      ),
    ])
  }

  const rows: TransactionRow[] = []
  await db.transaction(async (tx) => {
    for (let i = 0; i < values.length; i += 500) {
      rows.push(...(await tx.insert(transactions).values(values.slice(i, i + 500)).returning()))
    }
  })

  for (let i = 0; i < parsed.length; i++) {
    const p = parsed[i]!
    if (p.journalNote?.trim()) {
      await addJournalEntry(userId, {
        kind: JOURNAL_KIND[p.type] ?? 'NOTE',
        note: p.journalNote.trim(),
        mood: p.mood,
        ref: { transactionId: rows[i]!.id, portfolioId: p.portfolioId, instrumentId: p.instrumentId ?? undefined },
      })
    }
  }

  const confirmed = rows.filter((r) => r.status === 'CONFIRMED')
  if (!opts.skipRebuild && confirmed.length) {
    const from = confirmed.reduce((min, r) => (r.tradeDate < min ? r.tradeDate : min), confirmed[0]!.tradeDate)
    await afterLedgerChange(userId, [...new Set(confirmed.map((r) => r.portfolioId))], from)
  }
  return rows
}

export async function createTransaction(userId: string, input: TransactionInput, opts?: CreateOptions): Promise<TransactionRow> {
  return (await createTransactions(userId, [input], opts))[0]!
}

export async function getTransaction(userId: string, id: string): Promise<TransactionRow> {
  const [row] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.id, id)))
  if (!row) throw notFound('ไม่พบรายการนี้')
  return row
}

/** Replaces a transaction's fields. The portfolio cannot be changed (delete + re-create instead). */
export async function updateTransaction(
  userId: string,
  id: string,
  input: Omit<TransactionInput, 'portfolioId'>,
  opts: CreateOptions = {},
): Promise<TransactionRow> {
  const existing = await getTransaction(userId, id)
  const parsed = transactionInput.safeParse({ ...input, portfolioId: existing.portfolioId })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw invalid(issue?.message ?? 'ข้อมูลไม่ถูกต้อง', { [issue?.path.join('.') ?? 'row']: issue?.message ?? '' })
  }
  const p = normalize(parsed.data)
  const ctx = await loadContext(userId, [existing.portfolioId], p.instrumentId ? [p.instrumentId] : [])
  const value = await toRow(userId, p, ctx, new Map())
  if (!opts.allowOversell) {
    await assertNoOversell(userId, [existing.portfolioId], (rows) =>
      rows.filter((r) => r.id !== id).concat([{ ...existing, ...value, id } as TransactionRow]),
    )
  }
  const [row] = await db
    .update(transactions)
    .set({ ...value, source: existing.source })
    .where(and(eq(transactions.userId, userId), eq(transactions.id, id)))
    .returning()
  const from = existing.tradeDate < row!.tradeDate ? existing.tradeDate : row!.tradeDate
  if (!opts.skipRebuild) await afterLedgerChange(userId, [existing.portfolioId], from)
  return row!
}

export async function deleteTransactions(userId: string, ids: string[], opts: CreateOptions = {}): Promise<number> {
  if (ids.length === 0) return 0
  const rows = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.userId, userId), inArray(transactions.id, ids)))
  if (rows.length === 0) return 0
  const portfolioIds = [...new Set(rows.map((r) => r.portfolioId))]
  if (!opts.allowOversell && rows.some((r) => r.status === 'CONFIRMED')) {
    const gone = new Set(rows.map((r) => r.id))
    await assertNoOversell(userId, portfolioIds, (all) => all.filter((r) => !gone.has(r.id)))
  }
  await db.delete(transactions).where(and(eq(transactions.userId, userId), inArray(transactions.id, rows.map((r) => r.id))))
  const from = rows.reduce((min, r) => (r.tradeDate < min ? r.tradeDate : min), rows[0]!.tradeDate)
  if (!opts.skipRebuild) await afterLedgerChange(userId, portfolioIds, from)
  return rows.length
}

/**
 * PENDING_CONFIRM → CONFIRMED (BR-08: the user did the trade at the broker). `patch` lets the
 * user correct the actual date / quantity / price / fee before confirming. Confirms the whole
 * link group when the draft is one leg of a fund switch.
 */
export async function confirmTransaction(
  userId: string,
  id: string,
  patch: Partial<Pick<TransactionInput, 'tradeDate' | 'quantity' | 'price' | 'amount' | 'fee' | 'tax' | 'fxRate' | 'note'>> = {},
): Promise<TransactionRow[]> {
  const draft = await getTransaction(userId, id)
  if (draft.status !== 'PENDING_CONFIRM') throw new AppError('CONFLICT', 'รายการนี้ยืนยันหรือยกเลิกไปแล้ว')
  const group = draft.linkGroupId
    ? await db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            eq(transactions.linkGroupId, draft.linkGroupId),
            eq(transactions.status, 'PENDING_CONFIRM'),
          ),
        )
    : [draft]
  const out: TransactionRow[] = []
  // SWITCH_OUT must be confirmed before SWITCH_IN so the oversell check sees the right order
  const ordered = [...group].sort((a, b) => (a.type === 'SWITCH_OUT' ? -1 : b.type === 'SWITCH_OUT' ? 1 : 0))
  for (const g of ordered) {
    const merged = g.id === id ? { ...g, ...patch } : { ...g, tradeDate: patch.tradeDate ?? g.tradeDate }
    out.push(
      await updateTransaction(
        userId,
        g.id,
        {
          instrumentId: merged.instrumentId,
          type: merged.type,
          tradeDate: merged.tradeDate,
          quantity: merged.quantity,
          price: merged.price,
          amount: merged.amount,
          fee: merged.fee,
          tax: merged.tax,
          fxRate: g.currency === 'THB' ? '1' : (patch.fxRate ?? null),
          status: 'CONFIRMED',
          source: merged.source,
          note: merged.note,
          linkGroupId: merged.linkGroupId,
          actionItemId: merged.actionItemId,
          meta: merged.meta,
        },
        { skipRebuild: true },
      ),
    )
  }
  const from = out.reduce((min, r) => (r.tradeDate < min ? r.tradeDate : min), out[0]!.tradeDate)
  await afterLedgerChange(userId, [...new Set(out.map((r) => r.portfolioId))], from)
  // the last draft of an accepted action item is confirmed → the item is done
  for (const actionItemId of new Set(out.map((r) => r.actionItemId))) if (actionItemId) await syncActionAfterDrafts(userId, actionItemId)
  return out
}

/** PENDING_CONFIRM → CANCELLED (whole link group). */
export async function cancelTransaction(userId: string, id: string): Promise<void> {
  const draft = await getTransaction(userId, id)
  if (draft.status !== 'PENDING_CONFIRM') throw new AppError('CONFLICT', 'ยกเลิกได้เฉพาะรายการที่รอยืนยัน')
  await db
    .update(transactions)
    .set({ status: 'CANCELLED' })
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.status, 'PENDING_CONFIRM'),
        draft.linkGroupId ? eq(transactions.linkGroupId, draft.linkGroupId) : eq(transactions.id, id),
      ),
    )
  if (draft.actionItemId) await syncActionAfterDrafts(userId, draft.actionItemId)
}

/**
 * Cancels every draft made for an action item (the user rejected or reopened it after
 * accepting). Does not touch the item itself — the caller is deciding it.
 */
export async function cancelDraftsForAction(userId: string, actionItemId: string): Promise<number> {
  const rows = await db
    .update(transactions)
    .set({ status: 'CANCELLED' })
    .where(and(eq(transactions.userId, userId), eq(transactions.actionItemId, actionItemId), eq(transactions.status, 'PENDING_CONFIRM')))
    .returning({ id: transactions.id })
  return rows.length
}

/** Quantity of an instrument held in a portfolio right now (CONFIRMED rows only). */
export async function heldQuantity(userId: string, portfolioId: string, instrumentId: string) {
  const [settings, loaded] = await Promise.all([getSettings(userId), loadLedger(userId, { portfolioIds: [portfolioId], includeArchived: true })])
  const ledger = buildLedger(loaded.txs, { costMethod: settings.costMethod, trackCash: () => loaded.portfolios[0]?.trackCash ?? false })
  return ledger.positions.get(positionKey(portfolioId, instrumentId))?.quantity ?? ZERO
}
