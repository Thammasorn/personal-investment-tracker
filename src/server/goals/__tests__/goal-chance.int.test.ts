// GOAL-09 / GOAL-10 (proposed): Monte Carlo risk model of a goal, the GOAL_LOW_CHANCE rule, and the
// "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า" round trip (request → queue → goal-context → report → goal page).
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMonths, type ISODate } from '@/domain/dates'
import { db } from '@/db'
import { actionItems, aiFollowUps, investmentPolicies, noteLinks } from '@/db/schema'
import { parseAiReport } from '@/domain/ai-report'
import { buildPrompt } from '@/modules/ai/prompts'
import { GET as queueGet } from '@/app/api/ai/research-queue/route'
import type { RuleContext } from '@/server/core/rules'
import { getSettings, updateSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { listPendingRequests, requestGoalReview } from '@/server/ai/followups'
import { ingestReport } from '@/server/ai/ingest'
import { MCP_TOOLS, runTool } from '@/server/ai/mcp-tools'
import { buildResearchQueue } from '@/server/ai/research'
import { buildSnapshot } from '@/server/ai/snapshot'
import { createApiToken } from '@/server/ai/tokens'
import { addTx, makeAllocation, makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { buildGoalContext, createGoal, getGoalAiReview, getGoalRiskModel, getGoalSummary, updateGoal } from '../index'
import { evaluateGoalChances } from '../rules'
import { goalChance } from '../risk'

const t = useTestDb()
const TODAY: ISODate = '2026-06-10'
const BASE = 'http://localhost:3210'

async function ctxFor(userId: string): Promise<RuleContext> {
  const [valuation, settings] = await Promise.all([computeValuation(userId, { today: TODAY }), getSettings(userId)])
  return { userId, today: TODAY, valuation, settings }
}

/** 40 month-ends of prices, growing `drift` a month and swinging ±`swing` */
async function history(instrumentId: string, start: number, drift: number, swing: number) {
  let v = start
  for (let i = 40; i >= 0; i--) {
    await setPrice(instrumentId, addMonths('2026-05-31', -i), v.toFixed(4))
    v *= 1 + drift + (i % 2 ? swing : -swing)
  }
  await setPrice(instrumentId, TODAY, v.toFixed(4))
  return v
}

/** a user with a US ETF portfolio (shared 60/40 by two goals) and a Thai bond-fund portfolio */
async function setup() {
  const userId = await t.user()
  await updateSettings(userId, { riskLevel: 3 })
  for (let i = 40; i >= 0; i--) await setFx(addMonths('2026-05-31', -i), 35)
  await setFx(TODAY, 35)
  const etf = await makeInstrument({ market: 'US', currency: 'USD', assetClass: 'ETF' })
  const bond = await makeInstrument({ market: 'TH_FUND', currency: 'THB', assetClass: 'FUND_FIXED_INCOME', category: 'Mid Term General Bond' })
  const etfPx = await history(etf.id, 100, 0.008, 0.05)
  const bondPx = await history(bond.id, 10, 0.002, 0.002)
  const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', name: 'US' })
  const th = await makePortfolio(userId, { type: 'MUTUAL_FUND', name: 'Bonds' })
  await addTx(userId, us.id, 'BUY', '2026-01-05', { instrumentId: etf.id, quantity: Math.round(20_000 / etfPx), price: etfPx.toFixed(4), currency: 'USD', fxRate: 35 })
  await addTx(userId, th.id, 'BUY', '2026-01-05', { instrumentId: bond.id, quantity: Math.round(300_000 / bondPx), price: bondPx.toFixed(4) })
  const retire = await createGoal(userId, { name: 'เกษียณ', targetAmount: 3_000_000, targetDate: '2046-06-10', monthlyContribution: 15_000 })
  const wedding = await createGoal(userId, { name: 'แต่งงาน', targetAmount: 900_000, targetDate: '2028-06-10', monthlyContribution: 5_000 })
  await makeAllocation(userId, us.id, retire.id, 60)
  await makeAllocation(userId, us.id, wedding.id, 40)
  await makeAllocation(userId, th.id, retire.id, 100)
  const valuation = await computeValuation(userId, { today: TODAY })
  return { userId, etf, bond, us, th, retire, wedding, valuation }
}

describe('GOAL-09 (proposed): risk model of a goal', () => {
  it('GOAL-02/GOAL-09: the chance uses the goal\'s own expected return (one assumption); the mix only sets the swing', async () => {
    const { userId, retire, valuation } = await setup()
    const settings = await getSettings(userId)
    const r = (await getGoalSummary(userId, retire.id, valuation))!
    const m = (await getGoalRiskModel(userId, r, valuation, settings))!
    const own = goalChance(r, m, TODAY, { paths: 400 })
    expect(own).toEqual(goalChance(r, m, TODAY, { paths: 400, mix: { returnPct: r.expectedReturnPct, volPct: m.volPct } }))
    const lower = goalChance({ ...r, expectedReturnPct: -2 }, m, TODAY, { paths: 400 })
    expect(lower.successPct).toBeLessThan(own.successPct)
  })

  it('GOAL-09: the mix follows the goal\'s share of each portfolio; history nudges the assumptions; the cap follows profile and time', async () => {
    const { userId, retire, wedding, valuation } = await setup()
    const settings = await getSettings(userId)
    const r = (await getGoalSummary(userId, retire.id, valuation))!
    const m = (await getGoalRiskModel(userId, r, valuation, settings))!
    expect(m.source).toBe('HOLDINGS')
    const intl = m.mix.find((x) => x.group === 'EQUITY_INTL')!.weightPct
    const bond = m.mix.find((x) => x.group === 'BOND')!.weightPct
    const usPart = valuation.portfolios.find((p) => p.name === 'US')!.valueThb * 0.6
    const thPart = valuation.portfolios.find((p) => p.name === 'Bonds')!.valueThb
    expect(intl).toBeCloseTo((usPart / (usPart + thPart)) * 100, 0)
    expect(intl + bond).toBeCloseTo(100, 1)
    const g = m.groups.find((x) => x.group === 'EQUITY_INTL')!
    expect(g.hist?.months).toBeGreaterThanOrEqual(30)
    expect(g.histWeight).toBeGreaterThan(0.4)
    expect(g.volPct).not.toBe(g.cma.volPct)
    expect(m.riskCapPct).toBe(11) // level 3, 20 years left
    const w = (await getGoalRiskModel(userId, (await getGoalSummary(userId, wedding.id, valuation))!, valuation, settings))!
    expect(w.mix).toEqual([{ group: 'EQUITY_INTL', weightPct: 100 }])
    expect(w.riskCapPct).toBe(7) // 24 months left
  })

  it('GOAL-09: nothing held yet → the IPS asset-class targets; nothing linked → no model', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId, { name: 'Empty' })
    const goal = await createGoal(userId, { name: 'บ้าน', targetAmount: 500_000, targetDate: '2030-01-01', monthlyContribution: 5_000 })
    const lonely = await createGoal(userId, { name: 'เที่ยว', targetAmount: 50_000, targetDate: '2027-01-01' })
    await makeAllocation(userId, pf.id, goal.id, 100)
    await db.insert(investmentPolicies).values({
      portfolioId: pf.id,
      targetAllocation: [
        { kind: 'ASSET_CLASS', key: 'FUND_EQUITY', targetPct: 30 },
        { kind: 'ASSET_CLASS', key: 'MONEY_MARKET', targetPct: 70 },
      ],
    })
    const valuation = await computeValuation(userId, { today: TODAY })
    const m = (await getGoalRiskModel(userId, (await getGoalSummary(userId, goal.id, valuation))!, valuation))!
    expect(m.source).toBe('POLICY')
    expect(m.mix).toEqual([
      { group: 'EQUITY_TH', weightPct: 30 },
      { group: 'CASH_LIKE', weightPct: 70 },
    ])
    expect(await getGoalRiskModel(userId, (await getGoalSummary(userId, lonely.id, valuation))!, valuation)).toBeNull()
  })
})

describe('GOAL-09: GOAL_LOW_CHANCE', () => {
  it('GOAL-09: a goal out of reach is flagged once a month, and the item goes when the plan is fixed', async () => {
    const { userId, retire } = await setup()
    await updateGoal(userId, retire.id, { name: 'เกษียณ', targetAmount: 50_000_000, targetDate: '2046-06-10', monthlyContribution: 15_000 })
    await evaluateGoalChances(await ctxFor(userId))
    await evaluateGoalChances(await ctxFor(userId))
    const items = await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.dedupeKey, `goal-chance:${retire.id}:2026-06`)))
    expect(items).toHaveLength(1)
    expect(items[0]!.kind).toBe('GOAL_LOW_CHANCE')
    expect(items[0]!.status).toBe('OPEN')
    expect(items[0]!.title).toContain('เกษียณ')
    expect((items[0]!.ref as { href: string }).href).toBe(`/goals/${retire.id}#chance`)
    expect((items[0]!.payload as { successPct: number }).successPct).toBeLessThan(50)

    await updateGoal(userId, retire.id, { name: 'เกษียณ', targetAmount: 1_000_000, targetDate: '2046-06-10', monthlyContribution: 15_000 })
    await evaluateGoalChances(await ctxFor(userId))
    const [after] = await db.select().from(actionItems).where(eq(actionItems.id, items[0]!.id))
    expect(after!.status).not.toBe('OPEN')
  })

  it('GOAL-09: money due soon in stocks is flagged as too risky even when the goal is already reached', async () => {
    const { userId, wedding } = await setup()
    await updateGoal(userId, wedding.id, { name: 'แต่งงาน', targetAmount: 10_000, targetDate: '2027-03-10', monthlyContribution: 0 })
    await evaluateGoalChances(await ctxFor(userId))
    const [item] = await db.select().from(actionItems).where(and(eq(actionItems.userId, userId), eq(actionItems.dedupeKey, `goal-chance:${wedding.id}:2026-06`)))
    expect(item?.title).toContain('เสี่ยงเกินกรอบ')
    expect((item!.payload as { riskCapPct: number }).riskCapPct).toBe(3)
  })
})

describe('GOAL-10 (proposed): AI review of a goal', () => {
  it('GOAL-10: a request waits in the on-demand queue as a goal review, outside the daily research', async () => {
    const { userId, retire } = await setup()
    const a = await requestGoalReview(userId, retire.id, null, TODAY)
    const b = await requestGoalReview(userId, retire.id, 'ขอแบบเสี่ยงน้อย', TODAY)
    expect(b.id).toBe(a.id)
    expect(await listPendingRequests(userId, TODAY)).toHaveLength(1)

    const { token } = await createApiToken(userId, { name: 'runner', scopes: ['ai:read'], expiresAt: null })
    const res = await queueGet(new Request(`${BASE}/api/ai/research-queue?pending=1`, { headers: { authorization: `Bearer ${token}` } }))
    const body = (await res.json()) as { pending: number; next: string; goal_id: string }
    expect(body).toMatchObject({ pending: 1, next: 'GOAL_PLAN_REVIEW', goal_id: retire.id })

    const queue = await buildResearchQueue(userId, { only: 'requested' })
    expect(JSON.stringify(queue)).not.toContain(a.id)
    const snap = await buildSnapshot(userId)
    expect(JSON.stringify(snap.follow_ups ?? [])).not.toContain(a.id)

    expect(buildPrompt('GOAL_PLAN_REVIEW', { appUrl: BASE, token: 'ptk_x', goalId: retire.id })).toContain(`/api/ai/goal-context?goal=${retire.id}`)
  })

  it('GOAL-10: goal-context carries the plan, the shared funding, the risk model, the simulation and the mix options', async () => {
    const { userId, retire, wedding, etf } = await setup()
    await requestGoalReview(userId, wedding.id, null, TODAY)
    const ctx = await buildGoalContext(userId, null)
    expect(ctx.goals.map((g) => g.goal.id)).toEqual([wedding.id])
    const one = (await buildGoalContext(userId, retire.id)).goals[0]!
    expect(one.goal.id).toBe(retire.id)
    const us = one.funding.find((f) => f.label === 'US')!
    expect(us.share_pct).toBe(60)
    expect(us.shared_with).toEqual(['แต่งงาน'])
    expect(us.holdings[0]).toMatchObject({ symbol: etf.symbol, risk_group: 'EQUITY_INTL' })
    expect(one.risk?.risk_cap_vol_pct).toBe(11)
    expect(one.simulation?.success_pct).toBeGreaterThanOrEqual(0)
    expect(one.mix_options.filter((o) => o.current)).toHaveLength(1)
    expect(one.mix_options.length).toBeGreaterThanOrEqual(4)

    const tool = MCP_TOOLS.find((x) => x.name === 'get_goal_context')!
    const viaMcp = (await runTool({ userId, scopes: ['ai:read'] }, tool, { goal_id: retire.id })) as { goals: { goal: { id: string } }[] }
    expect(viaMcp.goals[0]!.goal.id).toBe(retire.id)

    const snap = await buildSnapshot(userId)
    const sg = snap.goals.find((g) => g.id === retire.id)!
    expect(sg.monte_carlo?.risk_cap_vol_pct).toBe(11)
    expect(sg.monte_carlo?.mix.length).toBe(2)
  })

  it('GOAL-10: a GOAL_PLAN_REVIEW closes the request, links the note, points its items at the goal, and the app re-checks the proposal', async () => {
    const { userId, retire, us, etf } = await setup()
    const request = await requestGoalReview(userId, retire.id, null, TODAY)
    const raw = {
      report_id: 'goal-test-1',
      type: 'GOAL_PLAN_REVIEW',
      summary: ['ลดหุ้นลงเล็กน้อยและเติมเงินเพิ่ม'],
      goal_reviews: [
        {
          goal_ref: retire.id,
          summary: 'เติมเพิ่มเดือนละ 5,000 และถือตราสารหนี้มากขึ้น',
          proposed_mix: [
            { group: 'EQUITY_INTL', weight_pct: 40 },
            { group: 'BOND', weight_pct: 60 },
          ],
          monthly_contribution_thb: 20_000,
          steps: '- เดือนนี้: ปรับเงินเติม',
          sources: ['https://example.com/a'],
        },
        { goal_ref: 'goal-2', summary: 'ref แบบ snapshot ต้องไม่ถูกนับ' },
      ],
      recommendations: [
        {
          kind: 'REBALANCE',
          target: { goal_ref: retire.id, portfolio_ref: us.id, trades: [{ symbol: etf.symbol, side: 'SELL', amount_thb: 10_000 }] },
          rationale: 'ลดความผันผวน',
        },
      ],
    }
    const parsed = parseAiReport(raw)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const res = await ingestReport(userId, parsed.data, raw)
    expect(res.goalReviews.applied).toBe(1)
    expect(res.goalReviews.ignored).toEqual([{ goal_ref: 'goal-2', reason: expect.any(String) }])

    const [req] = await db.select().from(aiFollowUps).where(eq(aiFollowUps.id, request.id))
    expect(req!.status).toBe('DONE')
    const [item] = await db.select().from(actionItems).where(eq(actionItems.id, res.actionItemIds[0]!))
    expect((item!.ref as { href: string; goalId: string }).href).toBe(`/goals/${retire.id}#ai`)
    const links = await db.select().from(noteLinks).where(and(eq(noteLinks.entityType, 'GOAL'), eq(noteLinks.entityId, retire.id)))
    expect(links).toHaveLength(1)

    const valuation = await computeValuation(userId, { today: TODAY })
    const goal = (await getGoalSummary(userId, retire.id, valuation))!
    const model = await getGoalRiskModel(userId, goal, valuation)
    const review = (await getGoalAiReview(userId, goal, model, TODAY))!
    expect(review.summary).toContain('5,000')
    expect(review.after!.volPct).toBeLessThan(review.before.volPct)
    expect(review.after!.successPct).toBeGreaterThanOrEqual(review.before.successPct)
    expect(review.recommendations).toHaveLength(1)
    expect(review.recommendations[0]!.actionItemId).toBe(res.actionItemIds[0])
  })
})
