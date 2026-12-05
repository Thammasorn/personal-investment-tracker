'use server'
/** Server actions of Settings → System: refresh now, manual price / FX entry (MKT-06, MKT-07). */
import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { isValidISODate, todayBkk } from '@/domain/dates'
import { runPriceRefresh, runRulesForAll, runSnapshots } from '@/jobs/daily'
import { action, actionNoInput } from '@/server/action'
import { upsertFx, upsertPrice, USDTHB } from '@/server/core/prices'
import { rebuildSnapshots } from '@/server/core/snapshots'
import { AppError } from '@/server/errors'

export type RefreshNowResult = {
  /** the price job itself ran to the end (individual instruments may still have failed) */
  ok: boolean
  instruments: number
  pricesWritten: number
  fxWritten: number
  fxError: string | null
  /** symbols whose price could not be fetched — their last stored price stays in use */
  failed: string[]
  snapshotsOk: boolean
  rulesOk: boolean
}

/** "ดึงราคาตอนนี้": prices + FX → snapshots → rules, exactly what the scheduled job does. */
export const refreshMarketNowAction = actionNoInput(async (): Promise<RefreshNowResult> => {
  const prices = await runPriceRefresh()
  const snapshots = await runSnapshots()
  const rules = await runRulesForAll()
  revalidatePath('/', 'layout')
  if (!prices.ok || !prices.stats) {
    throw new AppError('UNAVAILABLE', 'ดึงราคาไม่สำเร็จ ระบบยังใช้ราคาล่าสุดที่มีอยู่ — ลองใหม่อีกครั้งภายหลัง')
  }
  return {
    ok: true,
    instruments: prices.stats.instruments,
    pricesWritten: prices.stats.pricesWritten,
    fxWritten: prices.stats.fxWritten,
    fxError: prices.stats.fxError ?? null,
    failed: prices.stats.failed.map((f) => f.symbol),
    snapshotsOk: snapshots.ok,
    rulesOk: rules.ok,
  }
})

const isoDate = z
  .string()
  .refine(isValidISODate, 'วันที่ไม่ถูกต้อง')
  .refine((d) => d <= todayBkk(), 'ยังกรอกราคาของวันในอนาคตไม่ได้')
  .refine((d) => d >= '1990-01-01', 'วันที่เก่าเกินไป')

const positive = (message: string) =>
  z
    .union([z.number(), z.string().trim().min(1, message)])
    .transform((v) => Number(v))
    .refine((n) => Number.isFinite(n) && n > 0 && n < 1e12, message)

const manualPriceInput = z.object({
  instrumentId: z.string().uuid('เลือกหลักทรัพย์ก่อน'),
  date: isoDate,
  price: positive('ราคาต้องมากกว่า 0'),
})

/** One close typed in by hand for an instrument and a date (MKT-07 fallback, manual instruments). */
export const saveManualPriceAction = action(manualPriceInput, async (input, { userId }) => {
  const [inst] = await db.select().from(instruments).where(eq(instruments.id, input.instrumentId))
  if (!inst) throw new AppError('NOT_FOUND', 'ไม่พบหลักทรัพย์นี้')
  await upsertPrice(inst.id, input.date, input.price, 'manual')
  await rebuildSnapshots(userId, { from: input.date })
  revalidatePath('/', 'layout')
  return { symbol: inst.symbol, date: input.date, price: input.price }
})

const manualFxInput = z.object({
  date: isoDate,
  rate: positive('อัตราแลกเปลี่ยนต้องมากกว่า 0').refine((n) => n >= 10 && n <= 100, 'USD/THB ควรอยู่ระหว่าง 10–100 บาท'),
})

/** USD/THB typed in by hand for a date (MKT-02 / MKT-07 fallback). */
export const saveManualFxAction = action(manualFxInput, async (input, { userId }) => {
  await upsertFx(input.date, input.rate, USDTHB, 'manual')
  await rebuildSnapshots(userId, { from: input.date })
  revalidatePath('/', 'layout')
  return { date: input.date, rate: input.rate }
})
