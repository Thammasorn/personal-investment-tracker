/**
 * Demo data for the buy plans "แผนซื้อ" (WATCH-07…16). The base seed recreates the AVGO / BDMS
 * watch-list rows (legacy single-price rows); here they become real plans, plus one plan that is
 * READY today so the inbox shows a WATCHLIST_HIT. Thresholds come from the stored prices, so the
 * states hold with synthetic and with --live history. Idempotent (plans are updated in place).
 */
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { dividendEvents, watchlistConditions, watchlistItems } from '@/db/schema'
import { trailingYield } from '@/domain/buy-conditions'
import { addDays } from '@/domain/dates'
import { getLatestPrices } from '@/server/core/prices'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { createBuyPlan, evaluateBuyPlans, updateBuyPlan, type BuyPlanInput } from '@/server/watch/buy-plans'
import { followInstrument } from '@/server/watch/follows'
import { saveThesis } from '@/server/watch/thesis'
import type { SeedContext } from '../seed-demo'

const r2 = (n: number) => Math.round(n * 100) / 100

async function upsertPlan(userId: string, input: BuyPlanInput): Promise<string> {
  const [existing] = await db
    .select({ id: watchlistItems.id })
    .from(watchlistItems)
    .where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.instrumentId, input.instrumentId)))
  if (existing) {
    // start from a clean slate so the demo conditions are exactly these
    await db.delete(watchlistConditions).where(eq(watchlistConditions.watchlistItemId, existing.id))
    await db.update(watchlistItems).set({ status: 'WATCHING', tranches: [], readyAt: null, boughtAt: null, alertedAt: null }).where(eq(watchlistItems.id, existing.id))
    return (await updateBuyPlan(userId, existing.id, input)).id
  }
  return (await createBuyPlan(userId, input)).id
}

export async function seed(ctx: SeedContext) {
  const { userId, today } = ctx
  const ids = { AVGO: ctx.instrumentId('AVGO'), BDMS: ctx.instrumentId('BDMS'), KO: ctx.instrumentId('KO') }
  const prices = await getLatestPrices(Object.values(ids), today)
  const last = (k: keyof typeof ids) => prices.get(ids[k])?.close.toNumber() ?? ctx.price(k, today)

  // AVGO — ALL: 10 % off the 52-week high + RSI(14) < 40 + Claude checks the valuation
  await upsertPlan(userId, {
    instrumentId: ids.AVGO,
    note: 'ชิป AI อีกตัว ธุรกิจ networking + software แข็งแรง — รอย่อแล้วค่อยเริ่มเก็บ',
    portfolioId: ctx.portfolioId('us'),
    plannedAmount: 20_000,
    matchMode: 'ALL',
    expiresAt: addDays(today, 180),
    cooldownDays: 7,
    conditions: [
      { key: 'dip', type: 'DROP_FROM_HIGH', params: { pct: 10, window: '52W' } },
      { key: 'rsi', type: 'RSI_BELOW', params: { value: 40, period: 14 } },
      { key: 'pe', type: 'AI_CHECK', params: { text: 'P/E ต่ำกว่า 35' } },
    ],
  })

  // BDMS — ANY: trailing yield ≥ 3 % or a price level; bought in two halves (the second half lower)
  const divs = await db.select({ xdDate: dividendEvents.xdDate, amount: dividendEvents.amountPerUnit }).from(dividendEvents).where(eq(dividendEvents.instrumentId, ids.BDMS))
  const yieldNow = trailingYield(
    divs.map((d) => ({ xdDate: d.xdDate, amount: Number(d.amount) })),
    today,
    last('BDMS'),
  ).yieldPct
  // keep the demo plan "watching": ask for a bit more than today's yield when 3 % is already reached
  const wantYield = yieldNow >= 3 ? Math.ceil((yieldNow + 0.5) * 2) / 2 : 3
  await upsertPlan(userId, {
    instrumentId: ids.BDMS,
    note: 'หุ้นโรงพยาบาล ปันผลสม่ำเสมอ สำหรับพอร์ตไทย — ซื้อเมื่อปันผลคุ้มหรือราคาย่อ',
    portfolioId: ctx.portfolioId('th'),
    plannedAmount: 30_000,
    matchMode: 'ANY',
    cooldownDays: 7,
    conditions: [
      { key: 'yield', type: 'DIVIDEND_YIELD_AT_LEAST', params: { pct: wantYield } },
      { key: 'price', type: 'PRICE_AT_OR_BELOW', params: { price: r2(last('BDMS') * 0.97) } },
      { key: 'lower', type: 'PRICE_AT_OR_BELOW', params: { price: r2(last('BDMS') * 0.9) } },
    ],
    tranches: [
      { label: 'ไม้แรก', pct: 50 },
      { label: 'ไม้สอง (ถูกลงอีก)', pct: 50, conditionKeys: ['lower'] },
    ],
  })

  // KO — READY today: top up the dividend stock below a price, once the bonus has arrived (ticked)
  const koId = await upsertPlan(userId, {
    instrumentId: ids.KO,
    note: 'เติมหุ้นปันผลตัวเดิม เมื่อราคาไม่แพงและมีเงินเย็นจากโบนัส',
    portfolioId: ctx.portfolioId('us'),
    plannedAmount: 15_000,
    matchMode: 'ALL',
    cooldownDays: 7,
    conditions: [
      { key: 'price', type: 'PRICE_AT_OR_BELOW', params: { price: r2(last('KO') * 1.02) } },
      { key: 'bonus', type: 'MANUAL', params: { text: 'โบนัสเข้าแล้ว' } },
    ],
  })
  await db
    .update(watchlistConditions)
    .set({ state: 'MET', evaluatedAt: new Date() })
    .where(and(eq(watchlistConditions.watchlistItemId, koId), eq(watchlistConditions.type, 'MANUAL')))

  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  await evaluateBuyPlans({ userId, today, valuation, settings })

  // "หุ้นที่ติดตาม": two stocks followed without a plan (AVGO / BDMS show up through their plans)
  const asml = ctx.instrumentId('ASML')
  await followInstrument(userId, { instrumentId: asml, note: 'ผูกขาดเครื่อง EUV ที่ทุกโรงงานชิปต้องใช้ — อยากได้ถ้าราคาย่อแรง ๆ' })
  await followInstrument(userId, { instrumentId: ctx.instrumentId('AOT'), note: 'รอดูนักท่องเที่ยวฟื้นเต็มที่ก่อน ยังไม่รีบ' })
  await saveThesis(userId, {
    instrumentId: asml,
    role: 'GROWTH',
    reason: 'ผู้ผลิตเครื่อง EUV รายเดียวในโลก ได้ประโยชน์ทุกครั้งที่มีโรงงานชิปใหม่',
    targetPrice: r2(ctx.price('ASML', today) * 1.3),
    exitCondition: null,
    nextReviewDate: addDays(today, 60),
  })
}
