/**
 * PORT-08 "อัปเดตยอดแบบ snapshot": the user types what they hold right now (units, or the
 * value) instead of recording every trade; we book the difference as ADJUSTMENT transactions
 * with source SNAPSHOT so the ledger stays the single source of truth.
 */
import { eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { isValidISODate, todayBkk, type ISODate } from '@/domain/dates'
import { D, Decimal, ZERO } from '@/domain/money'
import { buildLedger, positionKey } from '@/domain/positions'
import { loadLedger, type TransactionRow } from '@/server/core/ledger'
import { createTransactions, type TransactionInput } from '@/server/core/ledger-write'
import { getLatestPrices, upsertPrice } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { afterLedgerChange } from '@/server/core/snapshots'
import { invalid, notFound } from '@/server/errors'

const num = z.union([z.number(), z.string()]).nullish()

export const snapshotUpdateInput = z.object({
  portfolioId: z.string().uuid(),
  /** date the balances were read (default today) */
  date: z.string().refine(isValidISODate, 'วันที่ไม่ถูกต้อง').optional(),
  items: z
    .array(
      z.object({
        instrumentId: z.string().uuid(),
        /** units held now … */
        quantity: num,
        /** … or the current value in the portfolio currency (units are derived from the price) */
        value: num,
        /** price per unit to book the adjustment at; default = latest close, then average cost */
        price: num,
      }),
    )
    .max(200),
  /** current cash balance (portfolios with trackCash only) */
  cash: num,
  note: z.string().max(500).nullish(),
})
export type SnapshotUpdateInput = z.input<typeof snapshotUpdateInput>

export type SnapshotUpdateResult = {
  /** ADJUSTMENT rows written */
  transactions: TransactionRow[]
  /** manual-price instruments whose price was updated instead of their units */
  pricesUpdated: number
  unchanged: number
}

const parse = (v: number | string | null | undefined, field: string): Decimal | null => {
  if (v === null || v === undefined) return null
  const s = String(v).replace(/,/g, '').trim()
  if (s === '') return null
  if (!Number.isFinite(Number(s))) throw invalid('ตัวเลขไม่ถูกต้อง', { [field]: 'ตัวเลขไม่ถูกต้อง' })
  return new Decimal(s)
}

export async function applySnapshotUpdate(userId: string, raw: SnapshotUpdateInput): Promise<SnapshotUpdateResult> {
  const input = snapshotUpdateInput.parse(raw)
  const date: ISODate = input.date ?? todayBkk()
  if (date > todayBkk()) throw invalid('วันที่อยู่ในอนาคต', { date: 'วันที่อยู่ในอนาคต' })

  const [settings, loaded] = await Promise.all([
    getSettings(userId),
    loadLedger(userId, { portfolioIds: [input.portfolioId], includeArchived: true }),
  ])
  const pf = loaded.portfolios[0]
  if (!pf) throw notFound('ไม่พบพอร์ตนี้')

  // position as of the snapshot date
  const ledger = buildLedger(
    loaded.txs.filter((t) => t.tradeDate <= date),
    { costMethod: settings.costMethod, trackCash: () => pf.trackCash },
  )
  const ids = [...new Set(input.items.map((i) => i.instrumentId))]
  const [instRows, latest] = await Promise.all([
    ids.length ? db.select().from(instruments).where(inArray(instruments.id, ids)) : Promise.resolve([]),
    getLatestPrices(ids, date),
  ])
  const insts = new Map(instRows.map((i) => [i.id, i]))

  const drafts: TransactionInput[] = []
  const priceUpdates: { instrumentId: string; price: Decimal }[] = []
  let unchanged = 0
  const note = input.note?.trim() || 'อัปเดตยอดแบบ snapshot'

  input.items.forEach((item, idx) => {
    const inst = insts.get(item.instrumentId)
    if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
    const quantity = parse(item.quantity, `items.${idx}.quantity`)
    const value = parse(item.value, `items.${idx}.value`)
    const givenPrice = parse(item.price, `items.${idx}.price`)
    if (quantity === null && value === null) return // row left blank
    if ((quantity && quantity.lt(0)) || (value && value.lt(0))) {
      throw invalid(`${inst.symbol}: ยอดติดลบไม่ได้`, { [`items.${idx}.quantity`]: 'ติดลบไม่ได้' })
    }

    const pos = ledger.positions.get(positionKey(pf.id, inst.id))
    const held = pos?.quantity ?? ZERO
    const avgCost = pos && pos.quantity.gt(0) ? pos.costNative.div(pos.quantity) : null
    const marketPrice = latest.get(inst.id)?.close ?? null

    let target: Decimal
    if (quantity !== null) {
      target = quantity
    } else if (inst.manualPrice && held.gt(0)) {
      // no market price to convert with: the units did not change, the price did
      const newPrice = value!.div(held)
      if (!marketPrice || !newPrice.toDecimalPlaces(6).eq(marketPrice.toDecimalPlaces(6))) {
        priceUpdates.push({ instrumentId: inst.id, price: newPrice })
      } else unchanged++
      return
    } else {
      const p = givenPrice ?? marketPrice
      if (!p || p.lte(0)) {
        throw invalid(`${inst.symbol}: ยังไม่มีราคาล่าสุด — กรอกเป็นจำนวนหน่วยแทน`, { [`items.${idx}.value`]: 'ยังไม่มีราคา กรอกจำนวนหน่วยแทน' })
      }
      target = value!.div(p).toDecimalPlaces(8)
    }

    const delta = target.minus(held)
    if (delta.abs().lt('0.00000001')) {
      unchanged++
      return
    }
    const price = givenPrice ?? marketPrice ?? avgCost
    if (!price) {
      throw invalid(`${inst.symbol}: กรุณาใส่ราคาต่อหน่วย`, { [`items.${idx}.price`]: 'กรุณาใส่ราคาต่อหน่วย' })
    }
    drafts.push({
      portfolioId: pf.id,
      instrumentId: inst.id,
      type: 'ADJUSTMENT',
      tradeDate: date,
      quantity: delta.toFixed(),
      price: price.toFixed(),
      source: 'SNAPSHOT',
      note,
      meta: { snapshot: { target: target.toFixed(), previous: held.toFixed() } },
    })
  })

  const cash = parse(input.cash, 'cash')
  if (cash !== null) {
    if (!pf.trackCash) throw invalid('พอร์ตนี้ไม่ได้ติดตามเงินสด', { cash: 'พอร์ตนี้ไม่ได้ติดตามเงินสด' })
    const delta = cash.minus(ledger.totalsOf(pf.id).cash)
    if (delta.abs().gte('0.01')) {
      drafts.push({
        portfolioId: pf.id,
        type: 'ADJUSTMENT',
        tradeDate: date,
        amount: delta.toFixed(4),
        source: 'SNAPSHOT',
        note,
        meta: { snapshot: { target: cash.toFixed(), previous: ledger.totalsOf(pf.id).cash.toFixed() } },
      })
    } else unchanged++
  }

  for (const u of priceUpdates) await upsertPrice(u.instrumentId, date, u.price, 'manual')
  const rows = drafts.length ? await createTransactions(userId, drafts) : []
  // a price-only update still changes the value history
  if (priceUpdates.length && rows.length === 0) await afterLedgerChange(userId, [pf.id], date)
  return { transactions: rows, pricesUpdated: priceUpdates.length, unchanged }
}

/** Manual close for instruments without a provider ("กรอกราคาเอง"); rebuilds the affected history. */
export async function saveManualPrice(
  userId: string,
  input: { instrumentId: string; date: ISODate; price: number | string },
): Promise<void> {
  const [inst] = await db.select().from(instruments).where(eq(instruments.id, input.instrumentId))
  if (!inst) throw notFound('ไม่พบหลักทรัพย์นี้')
  if (!inst.manualPrice) throw invalid('หลักทรัพย์นี้ดึงราคาอัตโนมัติ แก้ราคาเองไม่ได้')
  if (!isValidISODate(input.date) || input.date > todayBkk()) throw invalid('วันที่ไม่ถูกต้อง', { date: 'วันที่ไม่ถูกต้อง' })
  const rawPrice = String(input.price).replace(/,/g, '').trim()
  const price = Number.isFinite(Number(rawPrice)) && rawPrice !== '' ? D(rawPrice) : D(0)
  if (price.lte(0)) throw invalid('ราคาต้องมากกว่า 0', { price: 'ราคาต้องมากกว่า 0' })
  await upsertPrice(inst.id, input.date, price, 'manual')
  const loaded = await loadLedger(userId, { includeArchived: true })
  const affected = [...new Set(loaded.txs.filter((t) => t.instrumentId === inst.id).map((t) => t.portfolioId))]
  await afterLedgerChange(userId, affected, input.date)
}
