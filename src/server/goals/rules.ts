/**
 * GOAL rule evaluator (GOAL-05, BR-03/04/05, ALERT-01 "ครบกำหนด DCA").
 *
 *   REBALANCE  drift beyond the IPS band            NORMAL    drift:<portfolioId>:<YYYY-MM>
 *   DRAWDOWN   portfolio drawdown beyond the limit  CRITICAL  drawdown:<portfolioId>:<YYYY-MM>
 *   DCA_DUE    DCA day reached, no BUY this month   INFO→NORMAL  dca:<portfolioId>:<YYYY-MM>
 *   GOAL_EVENT a planned event of a goal is near    NORMAL    goal-event:<goalId>:<eventId>:<start|end>:<date>
 *   GOAL_SPLIT_REVIEW  money left a shared portfolio INFO     goal-split:<portfolioId>:<date>
 *   GOAL_LOW_CHANCE  the Monte Carlo chance of a goal is low, or its money is riskier than the
 *              goal can carry (GOAL-09)                NORMAL    goal-chance:<goalId>:<YYYY-MM>
 *
 * Keys carry the month so a decision (accept / reject) holds for that month and the situation
 * is raised again next month if it is still true. Everything that is no longer true is expired
 * through `resolveActions`. A goal event happens once, so its key carries its date instead: a
 * reminder that was dealt with stays quiet unless the event is moved.
 */
import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import { db } from '@/db'
import { goalAllocations, goals, portfolioSnapshots, transactions } from '@/db/schema'
import { addDays, diffDays, endOfMonth, monthKey, startOfMonth, todayBkk, type ISODate } from '@/domain/dates'
import { eventTiming, type GoalEvent } from '@/domain/goal-plan'
import { D, ZERO, pctOf, toNum } from '@/domain/money'
import { formatDate, formatMoney, formatNumber, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import type { Valuation } from '@/server/core/valuation'
import { getPortfolioSplits } from './allocations'
import { getDriftReports, type DriftReportView, type PlanView, type TradeView } from './drift'
import { getGoalSummaries, type GoalSummary } from './goals'
import { getCurrentPolicies } from './policy'
import { getGoalRiskModels, goalChance, type GoalChance, type GoalRiskModel } from './risk'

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
    `แนะนำ (ซื้อขายเท่าที่จำเป็นให้กลับเข้ากรอบ): ${describePlan(r.plan)}`,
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
/** a goal event is announced this long before its date and kept this long after it */
const EVENT_LEAD_DAYS = 30
const EVENT_GRACE_DAYS = 14

function goalEventDraft(goalName: string, e: GoalEvent, edge: 'start' | 'end', date: ISODate, today: ISODate) {
  const day = (d: ISODate) => formatDate(d, 'th')
  const days = diffDays(today, date)
  const lump = Math.abs(e.lumpSum)
  const monthly = Math.abs(e.monthly)
  const from = e.monthlyFrom ?? e.date
  const run = e.monthlyCount ? `รวม ${e.monthlyCount} งวด` : 'เป็นต้นไป'
  const of = `ในแผนของเป้าหมาย "${goalName}"`
  const facts: string[] = []
  const todo: string[] = []
  let title: string
  if (edge === 'start') {
    title = days > 0 ? `อีก ${days} วัน ถึง "${e.name}" ${of}` : days === 0 ? `วันนี้ถึง "${e.name}" ${of}` : `ถึงกำหนด "${e.name}" ${of} แล้ว`
    if (e.lumpSum < 0) {
      facts.push(`แผนนับว่าจะถอนเงินออกจากเป้าหมายนี้ ${baht(lump)} วันที่ ${day(e.date)}`)
      todo.push('เตรียมเงินก้อนนี้ให้พร้อมก่อนถึงวัน')
    } else if (e.lumpSum > 0) {
      facts.push(`แผนนับว่าจะมีเงินก้อนเข้าเป้าหมายนี้ ${baht(lump)} วันที่ ${day(e.date)}`)
      todo.push('เมื่อเงินเข้าแล้ว นำไปลงทุนตามแผนและบันทึกรายการ')
    }
    if (e.monthly > 0) facts.push(`แผนนับว่าจะเติมเงินเพิ่มเดือนละ ${baht(monthly)} ตั้งแต่ ${day(from)} ${run}`)
    else if (e.monthly < 0) facts.push(`แผนนับว่าเงินเติมจะลดลงเดือนละ ${baht(monthly)} ตั้งแต่ ${day(from)} ${run}`)
    if (e.monthly !== 0) todo.push('ปรับยอดลงทุนประจำเดือน (DCA) ที่โบรกเกอร์ให้ตรงกับแผน')
  } else {
    title = days > 0 ? `อีก ${days} วัน "${e.name}" ครบงวดสุดท้าย — ${of}` : `"${e.name}" ครบงวดสุดท้ายแล้ว — ${of}`
    facts.push(`งวดสุดท้ายของ "${e.name}" (เดือนละ ${baht(monthly)} ${run}) คือวันที่ ${day(date)}`)
    if (e.monthly < 0) {
      facts.push(`หลังจากนั้นแผนนับว่าคุณเติมเงินได้มากขึ้นเดือนละ ${baht(monthly)}`)
      todo.push('ปรับยอดลงทุนประจำเดือน (DCA) ขึ้นตามนั้น')
    } else {
      facts.push(`หลังจากนั้นแผนนับว่าเงินเติมจะลดลงเดือนละ ${baht(monthly)}`)
      todo.push('ปรับยอดลงทุนประจำเดือน (DCA) ลงตามนั้น หรือถ้ายังเติมต่อได้ ให้เพิ่มยอด "เติมเงินต่อเดือน" ของเป้าหมาย')
    }
  }
  return {
    title,
    body: [
      ...facts,
      'ตัวเลขคาดการณ์ของเป้าหมายคิดตามนี้ไว้แล้ว ถ้าของจริงไม่ตรงกับแผน เป้าหมายจะคลาดจากที่เห็น',
      `สิ่งที่ต้องทำ: ${todo.join(' · ')}`,
      'ถ้าแผนเปลี่ยน แก้วันที่หรือจำนวนเงินของเหตุการณ์ได้ที่หน้าเป้าหมาย',
    ].join('\n'),
    payload: {
      eventDate: date,
      ...(e.lumpSum < 0 ? { withdrawThb: lump } : e.lumpSum > 0 ? { depositThb: lump } : {}),
      ...(e.monthly > 0 ? { monthlyMoreThb: monthly } : e.monthly < 0 ? { monthlyLessThb: monthly } : {}),
      ...(e.monthly !== 0 && e.monthlyCount ? { instalments: e.monthlyCount } : {}),
    },
  }
}

/**
 * GOAL-07: reminds of a planned event when it starts and when its last instalment is paid. Only
 * states what the plan assumes — what to buy or sell is not a rule's call.
 */
export async function evaluateGoalEvents(userId: string, today: ISODate): Promise<void> {
  const rows = await db
    .select({ id: goals.id, name: goals.name, plan: goals.plan })
    .from(goals)
    .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)))
  const keep: string[] = []
  for (const g of rows) {
    for (const e of g.plan.events ?? []) {
      const timing = eventTiming(e, today)
      const edges: { edge: 'start' | 'end'; date: ISODate }[] = [{ edge: 'start', date: timing.start }]
      if (timing.end && timing.end !== timing.start) edges.push({ edge: 'end', date: timing.end })
      for (const { edge, date } of edges) {
        if (today < addDays(date, -EVENT_LEAD_DAYS) || today > addDays(date, EVENT_GRACE_DAYS)) continue
        const key = `goal-event:${g.id}:${e.id}:${edge}:${date}`
        keep.push(key)
        await upsertAction(userId, {
          source: 'RULE',
          kind: 'GOAL_EVENT',
          severity: 'NORMAL',
          dedupeKey: key,
          dueDate: date,
          ref: { goalId: g.id, href: `${routes.goal(g.id)}#events` },
          ...goalEventDraft(g.name, e, edge, date, today),
        })
      }
    }
  }
  await resolveActions(userId, 'goal-event:', keep, { includeAccepted: true })
}

/** money that left a shared portfolio is looked at over this many days */
const SPLIT_REVIEW_DAYS = 14

/**
 * GOAL-08: money left a portfolio that several goals share. Every goal's slice shrank pro-rata —
 * right when the money came from all of them, wrong when one goal spent it. The rule only states
 * what happened; whose money it was is the owner's call (the split editor). Buying back within
 * the window cancels a sale, and the reminder goes away once the split is edited.
 */
export async function evaluateSharedOutflows(userId: string, today: ISODate, valuation: Valuation, thresholdPct: number): Promise<void> {
  const splits = await getPortfolioSplits(userId, valuation)
  const shared = [...splits.values()].filter((s) => s.shares.length >= 2)
  const keep: string[] = []
  if (shared.length > 0) {
    const ids = shared.map((s) => s.portfolioId)
    const [flows, edits] = await Promise.all([
      db
        .select({ portfolioId: portfolioSnapshots.portfolioId, date: portfolioSnapshots.date, netFlowThb: portfolioSnapshots.netFlowThb })
        .from(portfolioSnapshots)
        .where(and(inArray(portfolioSnapshots.portfolioId, ids), gte(portfolioSnapshots.date, addDays(today, -SPLIT_REVIEW_DAYS)), lte(portfolioSnapshots.date, today))),
      db
        .select({ portfolioId: goalAllocations.portfolioId, at: sql<Date>`max(${goalAllocations.updatedAt})` })
        .from(goalAllocations)
        .where(and(eq(goalAllocations.userId, userId), inArray(goalAllocations.portfolioId, ids)))
        .groupBy(goalAllocations.portfolioId),
    ])
    const editedOn = new Map(edits.map((e) => [e.portfolioId, todayBkk(new Date(e.at))]))
    for (const s of shared) {
      const mine = flows.filter((f) => f.portfolioId === s.portfolioId)
      const net = mine.reduce((a, f) => a.plus(f.netFlowThb), ZERO)
      const biggest = mine.reduce<(typeof mine)[number] | null>((a, f) => (D(f.netFlowThb).lt(a?.netFlowThb ?? 0) ? f : a), null)
      if (!biggest || net.gte(0)) continue
      const out = net.neg()
      // share of what the portfolio was worth before the money left
      const outPct = pctOf(out, out.plus(s.valueThb))
      if (outPct.lt(thresholdPct) || (editedOn.get(s.portfolioId) ?? '') >= biggest.date) continue
      const key = `goal-split:${s.portfolioId}:${biggest.date}`
      keep.push(key)
      const split = s.shares.map((x) => `${x.goalName} ${formatPct(x.sharePct, { dp: Number.isInteger(x.sharePct) ? 0 : 1 })}`).join(' · ')
      await upsertAction(userId, {
        source: 'RULE',
        kind: 'GOAL_SPLIT_REVIEW',
        severity: 'INFO',
        dedupeKey: key,
        title: `เงินออกจากพอร์ต "${s.portfolioName}" ${baht(toNum(out, 0))} — พอร์ตนี้เก็บเงินให้ ${s.shares.length} เป้าหมาย ดูสัดส่วนหน่อย`,
        body: [
          `ช่วง ${SPLIT_REVIEW_DAYS} วันที่ผ่านมามีเงินออกจากพอร์ตนี้สุทธิ ${baht(toNum(out, 0))} (ราว ${formatPct(toNum(outPct, 1), { dp: 0 })} ของพอร์ต) ก้อนใหญ่ที่สุดวันที่ ${formatDate(biggest.date, 'th')}`,
          `ระบบนับว่าเงินก้อนนี้ออกจากทุกเป้าหมายตามสัดส่วนเดิม: ${split}`,
          'ถ้าเงินที่ออกเป็นของเป้าหมายเดียว (เช่น ถอนไปใช้ตามเป้าหมายนั้น) ความคืบหน้าของอีกเป้าหมายจะดูน้อยกว่าความจริง',
          'สิ่งที่ต้องทำ: เปิดหน้าพอร์ต กด "แบ่งเงิน" แล้วแก้ตัวเลขของแต่ละเป้าหมายให้ตรงกับความจริง — ถ้าตั้งใจให้ลดทุกเป้าหมายตามสัดส่วนอยู่แล้ว กด "ทำแล้ว" ได้เลย',
        ].join('\n'),
        ref: { portfolioId: s.portfolioId, href: `${routes.portfolio(s.portfolioId)}#goals` },
        payload: {
          portfolioId: s.portfolioId,
          outflowThb: toNum(out, 2),
          outflowPct: toNum(outPct, 2),
          largestOutflowDate: biggest.date,
          shares: s.shares.map((x) => ({ goalId: x.goalId, goalName: x.goalName, sharePct: x.sharePct, valueThb: x.valueThb })),
        },
      })
    }
  }
  await resolveActions(userId, 'goal-split:', keep, { includeAccepted: true })
}

/** paths for the daily check — enough for a stable whole-percent answer */
const RULE_PATHS = 1000

function goalChanceDraft(g: GoalSummary, m: GoalRiskModel, c: GoalChance, low: boolean) {
  const pct = (v: number) => formatPct(v, { dp: 0 })
  const risky = c.overCap
  const title = low
    ? `โอกาสถึงเป้าหมาย "${g.name}" ตามกำหนดเหลือราว ${pct(c.successPct)}`
    : `เงินของเป้าหมาย "${g.name}" เสี่ยงเกินกรอบที่เหมาะกับคุณ`
  const facts: string[] = []
  if (low) {
    facts.push(
      `จำลองตลาด ${formatNumber(RULE_PATHS, 0)} แบบด้วยสัดส่วนที่ถือจริงตอนนี้ มีราว ${pct(c.successPct)} ที่ถึง ${baht(g.targetAmount)} ภายใน ${formatDate(g.targetDate, 'th')}`,
    )
    if (c.requiredMonthlyForConfidence !== null)
      facts.push(`ถ้าอยากมีโอกาส ${pct(m.confidencePct)} ต้องเติมราวเดือนละ ${baht(c.requiredMonthlyForConfidence)} (ตอนนี้ ${baht(g.monthlyContribution)})`)
    facts.push(`กรณีตลาดแย่ 1 ใน 10 ยอดวันครบกำหนดจะอยู่ราว ${baht(c.p10Thb)}`)
  }
  if (risky) {
    facts.push(
      `สัดส่วนตอนนี้แกว่งราว ${pct(m.volPct)} ต่อปี เกินกรอบ ${pct(m.riskCapPct)} ที่เหมาะกับระดับความเสี่ยงของคุณและเวลาที่เหลือ ${g.monthsLeft} เดือน — ปีที่แย่อาจลดลงราว ${pct(Math.abs(m.badYearPct))}`,
    )
  }
  return {
    title,
    body: [
      ...facts,
      'ทำไมสำคัญ: ตัวเลขคาดการณ์ปกติใช้ผลตอบแทนเฉลี่ยเส้นเดียว แต่ตลาดจริงขึ้นลง การจำลองนี้บอกว่าแผนพลาดได้แค่ไหน',
      'สิ่งที่ทำได้: เพิ่มเงินเติม · เลื่อนวันหรือลดยอดเป้า · ปรับสัดส่วนให้อยู่ในกรอบ — ดูตาราง "ลองสัดส่วนอื่น" หรือกด "ขอ AI ช่วยปรับพอร์ต" ที่หน้าเป้าหมาย',
    ].join('\n'),
    payload: {
      goalId: g.id,
      successPct: c.successPct,
      lowChancePct: m.lowChancePct,
      volPct: m.volPct,
      riskCapPct: m.riskCapPct,
      requiredMonthlyThb: c.requiredMonthlyForConfidence,
      p10Thb: c.p10Thb,
    },
  }
}

/**
 * GOAL-09: flags a goal whose Monte Carlo chance is below the settings threshold, or whose money
 * swings more than the goal can carry. States facts only — how to change the mix is the AI's /
 * the user's call.
 */
export async function evaluateGoalChances(ctx: RuleContext): Promise<void> {
  const { userId, today, valuation, settings } = ctx
  const month = monthKey(today)
  // an achieved goal can still lose its money to a fall before it is spent — only the risk check applies to it
  const summaries = (await getGoalSummaries(userId, valuation)).filter((g) => g.verdict !== 'OVERDUE' && g.monthsLeft > 0)
  const models = await getGoalRiskModels(userId, summaries, valuation, settings)
  const keep: string[] = []
  for (const g of summaries) {
    const m = models.get(g.id)
    if (!m) continue
    const c = goalChance(g, m, today, { paths: RULE_PATHS })
    const low = g.verdict !== 'ACHIEVED' && c.successPct < m.lowChancePct
    if (!low && !c.overCap) continue
    const key = `goal-chance:${g.id}:${month}`
    keep.push(key)
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'GOAL_LOW_CHANCE',
      severity: 'NORMAL',
      dedupeKey: key,
      ref: { goalId: g.id, href: `${routes.goal(g.id)}#chance` },
      ...goalChanceDraft(g, m, c, low),
    })
  }
  await resolveActions(userId, 'goal-chance:', keep, { includeAccepted: true })
}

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

  await evaluateGoalEvents(userId, today)
  await evaluateSharedOutflows(userId, today, valuation, ctx.settings.resolvedThresholds.sharedOutflowReviewPct)
  await evaluateGoalChances(ctx)
}
