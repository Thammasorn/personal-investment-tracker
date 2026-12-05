/**
 * Demo data for DASH + ALERT: upcoming dividend dates, a handful of the user's alert rules,
 * and a few inbox items standing in for the other modules' rule evaluators (drift, bucket
 * top-up, AI recommendation, tax room) so the dashboard and inbox have realistic content.
 * Idempotent: rules / dividend events are replaced, action items are keyed by `demo:*`.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { alertRules, buckets, dividendEvents } from '@/db/schema'
import { addDays } from '@/domain/dates'
import { routes } from '@/lib/routes'
import { sendDigest } from '@/server/alerts/digest'
import { evaluate } from '@/server/alerts/rules'
import { decideAction, upsertAction } from '@/server/core/inbox'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import type { SeedContext } from '../seed-demo'

export async function seed(ctx: SeedContext) {
  const { userId, today } = ctx
  const id = ctx.instrumentId

  /* ── dividend calendar (DASH-05, DIVIDEND_XD rules) ── */
  const divs: { symbol: string; xd: number; pay: number | null; amount: string; currency: 'THB' | 'USD' }[] = [
    { symbol: 'PTT', xd: 3, pay: 19, amount: '0.90', currency: 'THB' },
    { symbol: 'KO', xd: 6, pay: 12, amount: '0.485', currency: 'USD' },
    { symbol: 'KBANK', xd: 10, pay: 26, amount: '2.50', currency: 'THB' },
    { symbol: 'ADVANC', xd: -9, pay: 5, amount: '6.90', currency: 'THB' },
    { symbol: 'VOO', xd: 16, pay: 21, amount: '1.74', currency: 'USD' },
  ]
  await db.delete(dividendEvents).where(
    and(
      eq(dividendEvents.source, 'demo'),
      inArray(
        dividendEvents.instrumentId,
        divs.map((d) => id(d.symbol)),
      ),
    ),
  )
  await db
    .insert(dividendEvents)
    .values(
      divs.map((d) => ({
        instrumentId: id(d.symbol),
        xdDate: addDays(today, d.xd),
        payDate: d.pay === null ? null : addDays(today, d.pay),
        amountPerUnit: d.amount,
        currency: d.currency,
        source: 'demo',
      })),
    )
    .onConflictDoNothing()

  /* ── the user's own alert rules (ALERT-01) ── */
  await db.delete(alertRules).where(and(eq(alertRules.userId, userId), eq(alertRules.origin, 'USER')))
  const round = (n: number) => Number(n.toFixed(n < 50 ? 1 : 0))
  await db.insert(alertRules).values([
    { userId, type: 'PRICE_BELOW', instrumentId: id('NVDA'), params: { price: round(ctx.price('NVDA', today) * 0.9) } },
    { userId, type: 'PRICE_ABOVE', instrumentId: id('AAPL'), params: { price: round(ctx.price('AAPL', today) * 1.08) } },
    { userId, type: 'PRICE_BELOW', instrumentId: id('CPALL'), params: { price: round(ctx.price('CPALL', today) * 1.02) } },
    { userId, type: 'DRAWDOWN_PCT', instrumentId: id('TSLA'), params: { pct: 25 } },
    { userId, type: 'DAILY_CHANGE_PCT', params: { pct: 6 } },
    { userId, type: 'DIVIDEND_XD', params: { daysBefore: 7 } },
  ])

  /* ── inbox items standing in for other modules (replaced by their evaluators later) ── */
  const us = ctx.portfolioId('us')
  const tax = ctx.portfolioId('tax')
  const [bucketTax] = await db.select({ id: buckets.id }).from(buckets).where(eq(buckets.portfolioId, ctx.portfolioId('bucketTax')))

  await upsertAction(userId, {
    source: 'RULE',
    kind: 'REBALANCE',
    severity: 'NORMAL',
    title: 'พอร์ตหุ้น US เพี้ยนจากแผน — NVDA หนักเกินเป้า',
    body: 'NVDA โตจนมีสัดส่วนมากกว่าที่วางไว้ในแผนเกินกรอบ 5% ถ้าปล่อยไว้ พอร์ตจะแกว่งตามหุ้นตัวเดียวมากขึ้น แนะนำให้ใช้เงิน DCA เดือนนี้ซื้อ VOO เพิ่มก่อน แล้วค่อยพิจารณาขายบางส่วน',
    ref: { portfolioId: us, href: routes.strategy(us) },
    payload: {
      driftPct: 6.4,
      bandPct: 5,
      trades: [
        { side: 'BUY', symbol: 'VOO', amountThb: 20000, note: 'ใช้เงิน DCA เดือนนี้' },
        { side: 'SELL', symbol: 'NVDA', amountThb: 22000 },
        { side: 'BUY', symbol: 'QQQ', amountThb: 22000 },
      ],
    },
    dedupeKey: 'demo:rebalance-us',
    notify: true,
  })

  if (bucketTax) {
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'BUCKET_CONTRIBUTION',
      severity: 'NORMAL',
      title: 'เงิน 18,000 บาทเข้า "เงินพัก: ลดหย่อนปลายปี" แล้วหรือยัง?',
      body: 'ถึงรอบเติมเงินประจำเดือนแล้ว ถ้าโอนแล้วกดรับเพื่อบันทึกรายการ ถ้ายังไม่โอนยอดจะไม่พอซื้อกองทุนลดหย่อนตามแผนปลายปี',
      ref: { bucketId: bucketTax.id, portfolioId: ctx.portfolioId('bucketTax'), href: routes.bucket(bucketTax.id) },
      payload: { amountThb: 18000, contributionDay: 25, shortfallThb: 18000 },
      dedupeKey: `demo:bucket-contribution:${today.slice(0, 7)}`,
      dueDate: addDays(today, 2),
    })
  }

  await upsertAction(userId, {
    source: 'AI',
    kind: 'AI_RECOMMENDATION',
    severity: 'NORMAL',
    title: 'AI แนะนำ: สับเปลี่ยน K-TNZ-ThaiESG → B-TOP-THAIESG',
    body: 'กอง K-TNZ-ThaiESG ให้ผลตอบแทนแย่กว่ากองในกลุ่มเดียวกันต่อเนื่อง 6 เดือน และลดลงจากจุดสูงสุดมากกว่าเกณฑ์ที่ตั้งไว้ การสับเปลี่ยนภายในประเภท ThaiESG เดียวกันไม่ผิดเงื่อนไขภาษี',
    ref: { portfolioId: tax, instrumentId: id('K-TNZ-ThaiESG'), href: routes.ai() },
    payload: {
      rationale: 'ผลตอบแทนย้อนหลัง 6 เดือนต่ำกว่าค่าเฉลี่ยกลุ่ม 7.2% และค่าธรรมเนียมสูงกว่า',
      risks: 'กองปลายทางกระจุกตัวในหุ้น 10 ตัว ผันผวนได้มากกว่าในช่วงสั้น',
      confidence: 0.72,
      trades: [
        { side: 'SWITCH_OUT', symbol: 'K-TNZ-ThaiESG', amountThb: 30000 },
        { side: 'SWITCH_IN', symbol: 'B-TOP-THAIESG', amountThb: 30000 },
      ],
    },
    dedupeKey: 'demo:ai-switch-thaiesg',
  })

  await upsertAction(userId, {
    source: 'RULE',
    kind: 'TAX_ROOM',
    severity: 'INFO',
    title: 'ปีนี้ยังซื้อกองทุนลดหย่อนภาษีได้อีก',
    body: 'เหลือเวลาถึงสิ้นปีไม่ถึงเดือน ดูยอดที่ยังซื้อเพิ่มได้และวันปิดรับคำสั่งซื้อของ บลจ. ที่หน้าลดหย่อนภาษี',
    ref: { href: routes.tax() },
    payload: { daysLeft: 26 },
    dedupeKey: `demo:tax-room:${today.slice(0, 4)}`,
    dueDate: `${today.slice(0, 4)}-12-28`,
  })

  // one item in each of the other tabs, so the whole inbox can be looked at
  const accepted = await upsertAction(userId, {
    source: 'RULE',
    kind: 'DCA_DUE',
    severity: 'NORMAL',
    title: 'ถึงรอบ DCA พอร์ตหุ้น US เดือนนี้',
    body: 'ตามแผนลงทุนเดือนละ 20,000 บาท ซื้อ VOO และ QQQ ตามสัดส่วนเป้าหมาย',
    ref: { portfolioId: us, href: routes.portfolio(us) },
    payload: { amountThb: 20000 },
    dedupeKey: `demo:dca-us:${today.slice(0, 7)}`,
  })
  if (accepted.created) await decideAction(userId, accepted.id, 'ACCEPT', { note: 'จะซื้อคืนนี้หลังตลาดเปิด', mood: 'CALM' })

  const snoozed = await upsertAction(userId, {
    source: 'RULE',
    kind: 'THESIS_REVIEW',
    severity: 'NORMAL',
    title: 'ถึงรอบทบทวนเหตุผลที่ถือ DIS',
    body: 'ไม่ได้ทบทวนมาเกิน 6 เดือนแล้ว ลองอ่านเหตุผลที่เคยเขียนไว้ว่ายังเป็นจริงอยู่ไหม',
    ref: { instrumentId: id('DIS'), href: routes.instrument(id('DIS')) },
    dedupeKey: 'demo:thesis-dis',
  })
  if (snoozed.created) await decideAction(userId, snoozed.id, 'SNOOZE', { snoozeUntil: addDays(today, 7) })

  const rejected = await upsertAction(userId, {
    source: 'RULE',
    kind: 'HYGIENE',
    severity: 'INFO',
    title: 'COST มีสัดส่วนเล็กมาก (ต่ำกว่า 1% ของพอร์ต)',
    body: 'หุ้นที่ถือเล็กเกินไปแทบไม่มีผลกับผลตอบแทน แต่ต้องคอยตาม ลองตัดสินใจว่าจะซื้อเพิ่มหรือขายออก',
    ref: { portfolioId: us, instrumentId: id('COST'), href: routes.hygiene() },
    payload: { weightPct: 0.8, minWeightPct: 1 },
    dedupeKey: 'demo:hygiene-cost',
  })
  if (rejected.created) await decideAction(userId, rejected.id, 'REJECT', { note: 'ตั้งใจถือไว้ดูเฉย ๆ ยังไม่ซื้อเพิ่ม', mood: 'CONFIDENT' })

  /* ── real items from the user's rules above + today's digest in the notification centre ── */
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today }), getSettings(userId)])
  await evaluate({ userId, today, valuation, settings })
  await sendDigest(userId)
}
