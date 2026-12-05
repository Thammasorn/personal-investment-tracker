'use server'
/** Server actions of the PORT module. Every action is session-scoped (`ctx.userId`). */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { isValidISODate } from '@/domain/dates'
import { action, actionNoInput } from '@/server/action'
import { cancelTransaction, confirmTransaction } from '@/server/core/ledger-write'
import {
  commitImport,
  commitInput,
  deleteMapping,
  importInput,
  previewImport,
  saveMapping,
  undoImport,
} from './import'
import {
  createPortfolio,
  deletePortfolio,
  portfolioInput,
  setPortfolioArchived,
  updatePortfolio,
} from './portfolios'
import { applySnapshotUpdate, saveManualPrice, snapshotUpdateInput } from './snapshot-update'
import {
  getPrefill,
  getQuickAddData,
  removeTransaction,
  saveSwitch,
  saveTransaction,
  saveTransactionInput,
  switchInput,
} from './transactions'

/** Ledger changes move numbers on almost every screen (dashboard, portfolios, tax, buckets …). */
const refreshAll = () => revalidatePath('/', 'layout')

const idInput = z.object({ id: z.string().uuid() })
const num = z.union([z.number(), z.string()]).nullish()

/* ── portfolios (PORT-01) ── */

export const createPortfolioAction = action(portfolioInput, async (input, { userId }) => {
  const row = await createPortfolio(userId, input)
  refreshAll()
  return { id: row.id }
})

export const updatePortfolioAction = action(portfolioInput.extend({ id: z.string().uuid() }), async ({ id, ...input }, { userId }) => {
  await updatePortfolio(userId, id, input)
  refreshAll()
  return { id }
})

export const archivePortfolioAction = action(idInput.extend({ archived: z.boolean() }), async ({ id, archived }, { userId }) => {
  await setPortfolioArchived(userId, id, archived)
  refreshAll()
  return { id }
})

export const deletePortfolioAction = action(idInput, async ({ id }, { userId }) => {
  await deletePortfolio(userId, id)
  refreshAll()
  return { id }
})

/* ── transactions (PORT-03, BR-08, TAX-08) ── */

export const saveTransactionAction = action(saveTransactionInput, async (input, { userId }) => {
  const res = await saveTransaction(userId, input)
  if (res.saved) refreshAll()
  return res
})

export const saveSwitchAction = action(switchInput, async (input, { userId }) => {
  const res = await saveSwitch(userId, input)
  if (res.saved) refreshAll()
  return res
})

export const deleteTransactionAction = action(idInput, async ({ id }, { userId }) => {
  const removed = await removeTransaction(userId, id)
  refreshAll()
  return { removed }
})

export const confirmTransactionAction = action(
  idInput.extend({
    tradeDate: z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง').optional(),
    quantity: num,
    price: num,
    amount: num,
    fee: num,
    tax: num,
    note: z.string().max(2000).nullish(),
  }),
  async ({ id, ...patch }, { userId }) => {
    // only send what the user actually filled in — the rest keeps the drafted values
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== null && v !== ''))
    const rows = await confirmTransaction(userId, id, clean)
    refreshAll()
    return { ids: rows.map((r) => r.id) }
  },
)

export const cancelTransactionAction = action(idInput, async ({ id }, { userId }) => {
  await cancelTransaction(userId, id)
  refreshAll()
  return { id }
})

export const getPrefillAction = action(
  z.object({
    instrumentId: z.string().uuid().nullish(),
    portfolioId: z.string().uuid().nullish(),
    date: z.string().nullish(),
  }),
  async (input, { userId }) => getPrefill(userId, input),
)

/* ── quick add (PORT-07) ── */

export const getQuickAddDataAction = actionNoInput(async ({ userId }) => getQuickAddData(userId))

/* ── snapshot update (PORT-08) + manual prices ── */

export const snapshotUpdateAction = action(snapshotUpdateInput, async (input, { userId }) => {
  const res = await applySnapshotUpdate(userId, input)
  refreshAll()
  return { adjustments: res.transactions.length, pricesUpdated: res.pricesUpdated, unchanged: res.unchanged }
})

export const saveManualPriceAction = action(
  z.object({ instrumentId: z.string().uuid(), date: z.string(), price: z.union([z.number(), z.string()]) }),
  async (input, { userId }) => {
    await saveManualPrice(userId, input)
    refreshAll()
    return { ok: true }
  },
)

/* ── CSV import (PORT-06) ── */

export const previewImportAction = action(importInput, async (input, { userId }) => previewImport(userId, input))

export const commitImportAction = action(commitInput, async (input, { userId }) => {
  const res = await commitImport(userId, input)
  refreshAll()
  return res
})

export const undoImportAction = action(idInput, async ({ id }, { userId }) => {
  const removed = await undoImport(userId, id)
  refreshAll()
  return { removed }
})

export const saveMappingAction = action(
  z.object({ name: z.string().trim().min(1, 'กรุณาตั้งชื่อ').max(60), mapping: importInput.shape.mapping }),
  async ({ name, mapping }, { userId }) => saveMapping(userId, name, mapping),
)

export const deleteMappingAction = action(idInput, async ({ id }, { userId }) => {
  await deleteMapping(userId, id)
  return { id }
})
