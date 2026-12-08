/**
 * GOAL rule evaluator (GOAL-05, BR-03/04/05, ALERT-01 "ครบกำหนด DCA").
 *
 *   REBALANCE  drift beyond the IPS band            NORMAL    drift:<portfolioId>:<YYYY-MM>
 *   DRAWDOWN   portfolio drawdown beyond the limit  CRITICAL  drawdown:<portfolioId>:<YYYY-MM>
 *   DCA_DUE    DCA day reached, no BUY this month   INFO→NORMAL  dca:<portfolioId>:<YYYY-MM>
 *
 * Keys carry the month so a decision (accept / reject) holds for that month and the situation
 * is raised again next month if it is still true. Everything that is no longer true is expired
 * through `resolveActions`.
 */
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { db } from '@/db'
import { transactions } from '@/db/schema'
import { addDays, endOfMonth, monthKey, startOfMonth, type ISODate } from '@/domain/dates'
import { formatMoney, formatNumber, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { getDriftReports, type DriftReportView, type PlanView, type TradeView } from './drift'
import { getCurrentPolicies } from './policy'

const baht = (n: number) => formatMoney(n, { dp: 0 })
const pts = (n: number) => formatPct(Math.abs(n), { dp: 1 })

function tradeText(t: TradeView): string {
  const verb = t.action === 'SELL' ? 'ขาย' : 'ซื้อ'
  const name = t.kind === 'OTHER' ? 'ส่วนอื่น ๆ ที่ไม่ได้ตั้งเป้า' : t.label
  const units = t.units !== null ? ` (≈ ${formatNumber(t.units, 4)} หน่วย)` : ''
  return `${verb} ${name} ประมาณ ${baht(t.amountThb)}${units}`
}

/** Thai one-paragraph instruction for a plan — also used by the strategy page. */
export function describePlan(plan: PlanView): string {
  if (plan.trades.length === 0) return ''
  const sells = plan.trades.filter((t) => t.action === 'SELL')
  const buys = plan.trades.filter((t) => t.action === 'BUY')
  const lines: string[] = []
  if (plan.dcaOnly) {
    lines.push(`ไม่ต้องขายอะไร — ใช้เงิน DCA เดือนนี้ ${baht(plan.dcaThb)} เติมฝั่งที่ขาด: ${buys.map(tradeText).join(' · ')}`)
  } else {
    if (plan.dcaThb > 0) lines.push(`ใช้เงิน DCA เดือนนี้ ${baht(plan.dcaThb)} เติมฝั่งที่ขาดก่อน แล้วขายเฉพาะส่วนที่ยังเกิน`)
    if (sells.length) lines.push(sells.map(tradeText).join(' · '))
    if (buys.length) lines.push(buys.map(tradeText).join(' · '))
  }
  return lines.join('\n')
}

function rebalanceDraft(r: DriftReportView) {
  const flagged = r.items.filter((i) => i.outOfBand).sort((a, b) => Math.abs(b.driftPct) - Math.abs(a.driftPct))
  const worst = flagged[0]!
  const name = (i: (typeof flagged)[number]) => (i.kind === 'OTHER' ? 'ส่วนที่ไม่ได้ตั้งเป้า' : i.label)
  const why = flagged
    .slice(0, 4)
    .map((i) => `${name(i)} อยู่ที่ ${formatPct(i.actualPct, { dp: 1 })} (เป้า ${formatPct(i.targetPct, { dp: 1 })}) ${i.driftPct > 0 ? 'เกิน' : 'ขาด'} ${pts(i.driftPct)}`)
    .join(' · ')
  const more = flagged.length > 4 ? ` และอีก ${flagged.length - 4} รายการ` : ''
  const body = [
    `${why}${more} — เกินกรอบ ±${formatPct(r.bandPct, { dp: 0 })} ที่ตั้งไว้ในแผน ถ้าปล่อยไว้ความเสี่ยงของพอร์ตจะไม่ตรงกับที่ตั้งใจ`,
    `แนะนำ: ${describePlan(r.plan)}`,
    'ระบบไม่ส่งคำสั่งซื้อขายให้ — ทำรายการที่โบรกเกอร์แล้วกลับมาบันทึก',
  ].join('\n')
  return {
    title: `ควรปรับสัดส่วนพอร์ต "${r.portfolioName}" — ${name(worst)} ${worst.driftPct > 0 ? 'หนักเกิน' : 'น้อยกว่า'}เป้า ${pts(worst.driftPct)}`,
    body,
    payload: {
      portfolioId: r.portfolioId,
      bandPct: r.bandPct,
      totalThb: r.totalThb,
      outOfBand: flagged.map((i) => ({
        key: i.key,
        kind: i.kind,
        label: i.label,
        targetPct: i.targetPct,
        actualPct: i.actualPct,
        driftPct: i.driftPct,
        /** THB to sell (−) / buy (+) to sit exactly on target at today's total */
        amountToTargetThb: i.gapThb,
      })),
      plan: r.plan,
    },
  }
}

/** Portfolios that already have a confirmed purchase in the month of `today`. */
async function portfoliosWithBuyThisMonth(userId: string, portfolioIds: string[], today: ISODate): Promise<Set<string>> {
  if (portfolioIds.length === 0) return new Set()
  const rows = await db
    .select({ portfolioId: transactions.portfolioId, n: sql<number>`count(*)::int` })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.status, 'CONFIRMED'),
        inArray(transactions.type, ['BUY', 'SWITCH_IN']),
        inArray(transactions.portfolioId, portfolioIds),
        gte(transactions.tradeDate, startOfMonth(today)),
        lte(transactions.tradeDate, endOfMonth(today)),
      ),
    )
    .groupBy(transactions.portfolioId)
  return new Set(rows.map((r) => r.portfolioId))
}

/** days before the DCA day from which the reminder is shown */
const DCA_LEAD_DAYS = 2

export async function evaluate(ctx: RuleContext): Promise<void> {
  const { userId, today, valuation } = ctx
  const month = monthKey(today)
  const [reports, policies] = await Promise.all([
    getDriftReports(userId, valuation),
    getCurrentPolicies(
      userId,
      valuation.portfolios.map((p) => p.id),
    ),
  ])
  const keep = { drift: [] as string[], drawdown: [] as string[], dca: [] as string[] }

  for (const r of reports) {
    // REBALANCE (GOAL-05 / BR-03)
    if (r.hasTargets && r.outOfBand) {
      const key = `drift:${r.portfolioId}:${month}`
      keep.drift.push(key)
      await upsertAction(userId, {
        source: 'RULE',
        kind: 'REBALANCE',
        severity: 'NORMAL',
        dedupeKey: key,
        ref: { portfolioId: r.portfolioId, href: `${routes.strategy(r.portfolioId)}#drift` },
        ...rebalanceDraft(r),
      })
    }

    // DRAWDOWN (BR-04 / BR-05 / D-10)
    if (r.drawdownBreached && r.drawdownLimitPct !== null) {
      const key = `drawdown:${r.portfolioId}:${month}`
      keep.drawdown.push(key)
      await upsertAction(userId, {
        source: 'RULE',
        kind: 'DRAWDOWN',
        severity: 'CRITICAL',
        dedupeKey: key,
        title: `พอร์ต "${r.portfolioName}" ลดลงจากจุดสูงสุด ${pts(r.drawdownPct)} — เกินขีดจำกัด ${formatPct(r.drawdownLimitPct, { dp: 0 })} ที่ตั้งไว้`,
        body: [
          `แผนลงทุนของพอร์ตนี้กำหนดว่าถ้าลดลงเกิน ${formatPct(r.drawdownLimitPct, { dp: 0 })} จากจุดสูงสุด (ไม่นับเงินเข้า-ออก) ต้องหยุดทบทวน`,
          'สิ่งที่ควรทำ: ดูว่าตัวไหนฉุดพอร์ต เหตุผลที่ถือยังจริงอยู่ไหม แล้วตัดสินใจ ถือต่อ / ลดความเสี่ยง / ปรับแผน — อย่าขายเพราะตกใจ',
        ].join('\n'),
        ref: { portfolioId: r.portfolioId, href: routes.strategy(r.portfolioId) },
        payload: { portfolioId: r.portfolioId, drawdownPct: r.drawdownPct, limitPct: r.drawdownLimitPct },
      })
    }
  }

  // DCA_DUE (GOAL-03 monthly DCA)
  const dcaPolicies = [...policies.values()].filter((p) => (p.monthlyDca ?? 0) > 0 && p.dcaDay !== null)
  const bought = await portfoliosWithBuyThisMonth(
    userId,
    dcaPolicies.map((p) => p.portfolioId),
    today,
  )
  for (const p of dcaPolicies) {
    const due = `${month}-${String(p.dcaDay).padStart(2, '0')}`
    if (today < addDays(due, -DCA_LEAD_DAYS) || bought.has(p.portfolioId)) continue
    const pf = valuation.portfolios.find((x) => x.id === p.portfolioId)
    if (!pf) continue
    const report = reports.find((r) => r.portfolioId === p.portfolioId)
    const buys = report?.hasTargets ? report.planDcaFirst.trades.filter((t) => t.action === 'BUY' && t.fromDcaThb > 0) : []
    const where = buys.length
      ? `ตามแผน ควรเติมตัวที่ยังต่ำกว่าเป้า: ${buys.map((t) => `${t.kind === 'OTHER' ? 'ส่วนอื่น ๆ' : t.label} ${baht(t.fromDcaThb)}`).join(' · ')}`
      : 'ซื้อตามสัดส่วนในแผนของคุณ'
    const key = `dca:${p.portfolioId}:${month}`
    keep.dca.push(key)
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'DCA_DUE',
      severity: today < due ? 'INFO' : 'NORMAL',
      dedupeKey: key,
      dueDate: due,
      title:
        today < due
          ? `ใกล้ถึงรอบ DCA พอร์ต "${pf.name}" — ${baht(p.monthlyDca!)} วันที่ ${p.dcaDay}`
          : `ถึงรอบ DCA พอร์ต "${pf.name}" — ${baht(p.monthlyDca!)} (เดือนนี้ยังไม่มีรายการซื้อ)`,
      body: [`${where}`, 'ซื้อที่โบรกเกอร์แล้วกลับมาบันทึกรายการ การ์ดนี้จะหายไปเอง'].join('\n'),
      ref: { portfolioId: p.portfolioId, href: routes.strategy(p.portfolioId) },
      payload: { portfolioId: p.portfolioId, amountThb: p.monthlyDca, dcaDay: p.dcaDay, suggestions: buys },
    })
  }

  // an accepted rebalance / DCA reminder is finished once the condition is gone — no "ทำแล้ว" needed
  await resolveActions(userId, 'drift:', keep.drift, { includeAccepted: true })
  await resolveActions(userId, 'drawdown:', keep.drawdown)
  await resolveActions(userId, 'dca:', keep.dca, { includeAccepted: true })
}
