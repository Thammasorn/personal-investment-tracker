// AI recommendation cards: one per subject, no HOLD cards, rule cards absorb AI duplicates (real Postgres).
import { and, eq, inArray, like } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { db } from '@/db'
import { actionItems, aiRecommendations, buckets } from '@/db/schema'
import { parseAiReport } from '@/domain/ai-report'
import { addDays, todayBkk } from '@/domain/dates'
import { createTransaction } from '@/server/core/ledger-write'
import { computeValuation } from '@/server/core/valuation'
import { decideAction, listActions, upsertAction } from '@/server/core/inbox'
import { makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { reconcileAiActions } from '../dedupe'
import { ingestReport } from '../ingest'

vi.mock('@/server/watch/ai-contract', async (importOriginal) => importOriginal())

const t = useTestDb()
const today = todayBkk()
const rnd = () => Math.random().toString(36).slice(2, 6)

async function setup() {
  const userId = await t.user({ name: 'Somchai', email: `dedupe.${rnd()}${rnd()}@example.com` })
  const tax = await makePortfolio(userId, { type: 'TAX_FUND', name: 'กองลดหย่อน' })
  const us = await makePortfolio(userId, { type: 'US_STOCK', name: 'หุ้น US', currency: 'USD' })
  const bucketPf = await makePortfolio(userId, { type: 'SINKING_FUND', name: 'เงินพัก', trackCash: true })
  const fundA = await makeInstrument({ symbol: `TNZ-${rnd()}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'THAIESG', taxEligible: true })
  const fundB = await makeInstrument({ symbol: `TOP-${rnd()}`, market: 'TH_FUND', assetClass: 'FUND_EQUITY', fundType: 'THAIESG', taxEligible: true })
  const tsla = await makeInstrument({ symbol: `TSLA${rnd()}`, market: 'US', currency: 'USD', assetClass: 'EQUITY' })
  const voo = await makeInstrument({ symbol: `VOO${rnd()}`, market: 'US', currency: 'USD', assetClass: 'ETF' })
  const d0 = addDays(today, -400)
  for (const i of [fundA, fundB]) await setPrice(i.id, d0, 10)
  for (const i of [tsla, voo]) await setPrice(i.id, d0, 100)
  await createTransaction(userId, { portfolioId: tax.id, type: 'BUY', tradeDate: d0, instrumentId: fundA.id, quantity: 1000, price: 10 })
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: d0, instrumentId: tsla.id, quantity: 10, price: 100, fxRate: 35 })
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: d0, instrumentId: voo.id, quantity: 10, price: 100, fxRate: 35 })
  await createTransaction(userId, { portfolioId: bucketPf.id, type: 'DEPOSIT', tradeDate: d0, amount: 50000 })
  const [bucket] = await db
    .insert(buckets)
    .values({ userId, portfolioId: bucketPf.id, name: 'ลดหย่อนปลายปี', purpose: 'TAX_FUND', targetAmount: '60000', dueDate: addDays(today, 40) })
    .returning()
  return { userId, tax, us, bucketPf, bucket: bucket!, fundA, fundB, tsla, voo }
}

type S = Awaited<ReturnType<typeof setup>>

function report(s: S, id: string, recs: unknown[]) {
  const raw = { report_id: id, type: 'WEEKLY_PORTFOLIO_REVIEW', period: { start: addDays(today, -6), end: today }, summary: ['สรุป'], recommendations: recs }
  const parsed = parseAiReport(raw)
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return ingestReport(s.userId, parsed.data, raw, { notify: false })
}

const recs = (s: S, rationale = 'แพ้กลุ่ม') => [
  { kind: 'SWITCH_FUND', target: { from: s.fundA.symbol, to: s.fundB.symbol, amount_thb: 40000 }, rationale },
  { kind: 'REVIEW_THESIS', target: { symbol: s.tsla.symbol }, rationale: 'thesis อาจไม่จริงแล้ว' },
  { kind: 'HOLD', target: { symbol: s.voo.symbol }, rationale: 'ตามแผน' },
]

const openAi = async (userId: string) => (await listActions(userId, { status: ['OPEN', 'SNOOZED'] })).filter((a) => a.source === 'AI')

describe('AI recommendation cards (AI-05, DASH-03)', () => {
  it('AI-05: a newer report with the same advice refreshes the open card instead of adding one; HOLD makes no card', async () => {
    const s = await setup()
    const first = await report(s, `w1-${rnd()}`, recs(s))
    expect(first.actionItemIds).toHaveLength(2) // HOLD stays in the report only
    const second = await report(s, `w2-${rnd()}`, recs(s, 'แพ้กลุ่มต่อเนื่อง 6 เดือน'))
    const open = await openAi(s.userId)
    expect(open).toHaveLength(2)
    const sw = open.find((a) => a.kind === 'SWITCH_FUND')!
    expect(sw.dedupeKey).toBe(`ai:rec:switch:${s.fundA.symbol.toUpperCase()}>${s.fundB.symbol.toUpperCase()}`)
    expect(sw.ref.aiReportId).toBe(second.id) // the newest report's advice
    expect(sw.body).toContain('ต่อเนื่อง 6 เดือน')
    // both reports' recommendations point at the same live card
    const rows = await db.select().from(aiRecommendations).where(eq(aiRecommendations.kind, 'SWITCH_FUND'))
    const mine = rows.filter((r) => r.aiReportId === first.id || r.aiReportId === second.id)
    expect(new Set(mine.map((r) => r.actionItemId))).toEqual(new Set([sw.id]))
    const hold = (await db.select().from(aiRecommendations).where(eq(aiRecommendations.aiReportId, second.id))).find((r) => r.kind === 'HOLD')!
    expect(hold.actionItemId).toBeNull()
  })

  it('AI-05: a rejected card is not raised again by the next report; after 30 days it can be', async () => {
    const s = await setup()
    await report(s, `r1-${rnd()}`, recs(s))
    const sw = (await openAi(s.userId)).find((a) => a.kind === 'SWITCH_FUND')!
    await decideAction(s.userId, sw.id, 'REJECT')
    await report(s, `r2-${rnd()}`, recs(s))
    expect((await openAi(s.userId)).filter((a) => a.kind === 'SWITCH_FUND')).toHaveLength(0)

    await db.update(actionItems).set({ decidedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(actionItems.id, sw.id))
    await report(s, `r3-${rnd()}`, recs(s))
    const again = (await openAi(s.userId)).filter((a) => a.kind === 'SWITCH_FUND')
    expect(again).toHaveLength(1)
    expect(again[0]!.id).not.toBe(sw.id)
    const [old] = await db.select().from(actionItems).where(eq(actionItems.id, sw.id))
    expect(old!.status).toBe('REJECTED')
    expect(old!.dedupeKey).toBe(`${again[0]!.dedupeKey}@${sw.id}`)
  })

  it('AI-05: a newer "hold" retires an older open trim card on the same instrument', async () => {
    const s = await setup()
    await report(s, `t1-${rnd()}`, [{ kind: 'TRIM', target: { symbol: s.tsla.symbol, pct: 30 }, rationale: 'แพง' }])
    expect((await openAi(s.userId)).map((a) => a.dedupeKey)).toEqual([`ai:rec:trade:${s.tsla.id}`])
    await report(s, `t2-${rnd()}`, [{ kind: 'HOLD', target: { symbol: s.tsla.symbol }, rationale: 'ถือต่อ' }])
    expect(await openAi(s.userId)).toHaveLength(0)
  })

  it('DASH-03: an AI recommendation on the subject of an open rule card is attached to it ("AI เห็นด้วย") instead of a second card', async () => {
    const s = await setup()
    const rule = await upsertAction(s.userId, {
      source: 'RULE',
      kind: 'GLIDE_DOWN',
      severity: 'CRITICAL',
      title: 'ย้ายเงินไปที่ปลอดภัย',
      ref: { bucketId: s.bucket.id },
      payload: { amountToMove: 30000 },
      dedupeKey: `bucket:${s.bucket.id}:glide:x`,
    })
    const out = await report(s, `b1-${rnd()}`, [{ kind: 'MOVE_BUCKET_TO_SAFE', severity: 'CRITICAL', target: { bucket_ref: s.bucket.id }, rationale: '- ครบกำหนดใน 2 เดือน\n- ไม่ควรเสี่ยง' }])
    expect(await openAi(s.userId)).toHaveLength(0)
    expect(out.actionItemIds).toEqual([rule.id])
    let [card] = await db.select().from(actionItems).where(eq(actionItems.id, rule.id))
    expect(card!.payload.aiView).toMatchObject({ kind: 'MOVE_BUCKET_TO_SAFE', reportId: out.id, summary: 'ครบกำหนดใน 2 เดือน' })
    // the rule's own refresh keeps the AI view
    await upsertAction(s.userId, { source: 'RULE', kind: 'GLIDE_DOWN', severity: 'CRITICAL', title: 'ย้ายเงิน (ใหม่)', ref: { bucketId: s.bucket.id }, payload: { amountToMove: 31000 }, dedupeKey: `bucket:${s.bucket.id}:glide:x` })
    ;[card] = await db.select().from(actionItems).where(eq(actionItems.id, rule.id))
    expect(card!.payload).toMatchObject({ amountToMove: 31000, aiView: { reportId: out.id } })
  })

  it('AI-05: reconcile cleans up cards left by the old per-recommendation keys (idempotent)', async () => {
    const s = await setup()
    const a = await report(s, `l1-${rnd()}`, recs(s))
    const b = await report(s, `l2-${rnd()}`, recs(s))
    // simulate the old behaviour: two open cards with ai:rec:<recommendationId> keys + a HOLD card
    await db.update(actionItems).set({ status: 'EXPIRED' }).where(and(eq(actionItems.userId, s.userId), like(actionItems.dedupeKey, 'ai:rec:%')))
    const legacy: string[] = []
    for (const rep of [a, b]) {
      const rows = await db.select().from(aiRecommendations).where(eq(aiRecommendations.aiReportId, rep.id))
      for (const r of rows) {
        const up = await upsertAction(s.userId, {
          source: 'AI',
          kind: r.kind === 'SWITCH_FUND' ? 'SWITCH_FUND' : 'AI_RECOMMENDATION',
          severity: r.severity,
          title: `legacy ${r.kind}`,
          ref: { aiReportId: rep.id, recommendationId: r.id, instrumentId: r.instrumentId ?? undefined },
          payload: { recommendationId: r.id, fromSymbol: (r.target as { from?: string }).from, toSymbol: (r.target as { to?: string }).to },
          dedupeKey: `ai:rec:${r.id}`,
        })
        await db.update(aiRecommendations).set({ actionItemId: up.id }).where(eq(aiRecommendations.id, r.id))
        legacy.push(up.id)
      }
    }
    expect(await openAi(s.userId)).toHaveLength(6)
    expect(await reconcileAiActions(s.userId)).toBe(4) // 2 HOLD + 2 older duplicates
    const open = await openAi(s.userId)
    expect(open).toHaveLength(2)
    expect(open.map((o) => o.dedupeKey).sort()).toEqual([`ai:rec:switch:${s.fundA.symbol.toUpperCase()}>${s.fundB.symbol.toUpperCase()}`, `ai:rec:thesis:${s.tsla.id}`].sort())
    expect(await reconcileAiActions(s.userId)).toBe(0)
  })

  it('DASH-03: cards about a bucket that was re-created (new id, same name) merge into its rule card; a vanished bucket\'s card expires', async () => {
    const s = await setup()
    const rule = await upsertAction(s.userId, {
      source: 'RULE',
      kind: 'GLIDE_DOWN',
      severity: 'CRITICAL',
      title: 'ย้ายเงินไปที่ปลอดภัย',
      ref: { bucketId: s.bucket.id },
      dedupeKey: `bucket:${s.bucket.id}:glide:y`,
    })
    const out = await report(s, `g1-${rnd()}`, [{ kind: 'MOVE_BUCKET_TO_SAFE', severity: 'CRITICAL', target: { bucket_ref: s.bucket.id }, rationale: 'ใกล้ครบกำหนด' }])
    const [rec] = await db.select().from(aiRecommendations).where(eq(aiRecommendations.aiReportId, out.id))
    // two stale cards from earlier data loads: bucket ids that no longer exist, same bucket name
    const stale = async (bucketName: string) =>
      upsertAction(s.userId, {
        source: 'AI',
        kind: 'AI_RECOMMENDATION',
        severity: 'CRITICAL',
        title: `AI แนะนำ: ย้ายเงินพัก "${bucketName}"`,
        ref: { bucketId: crypto.randomUUID(), portfolioId: crypto.randomUUID(), aiReportId: out.id },
        payload: { recommendationId: rec!.id, bucketName },
        dedupeKey: `ai:rec:bucket:${crypto.randomUUID()}`,
      })
    const a = await stale('ลดหย่อนปลายปี')
    const b = await stale('ลดหย่อนปลายปี')
    const gone = await stale('เงินพักที่ลบไปแล้ว')
    expect(await reconcileAiActions(s.userId)).toBe(3)
    expect(await openAi(s.userId)).toHaveLength(0)
    const [card] = await db.select().from(actionItems).where(eq(actionItems.id, rule.id))
    expect(card!.payload.aiView).toMatchObject({ kind: 'MOVE_BUCKET_TO_SAFE' })
    const statuses = await db.select({ id: actionItems.id, status: actionItems.status }).from(actionItems).where(inArray(actionItems.id, [a.id, b.id, gone.id]))
    expect(statuses.every((x) => x.status === 'EXPIRED')).toBe(true)
  })

  it('DASH-03: a rebalance card whose portfolio id went stale is matched again by its snapshot ref and merges into the drift card', async () => {
    const s = await setup()
    await report(s, `p1-${rnd()}`, [{ kind: 'REBALANCE', target: { portfolio_ref: 'us-stock-1', trades: [{ side: 'SELL', symbol: s.tsla.symbol, amount_thb: 1000 }, { side: 'BUY', symbol: s.voo.symbol, amount_thb: 1000 }] }, rationale: 'กลับตามแผน' }])
    const [card] = await openAi(s.userId)
    expect(card!.ref.portfolioId).toBe(s.us.id)
    await db.update(actionItems).set({ ref: { ...card!.ref, portfolioId: crypto.randomUUID() } }).where(eq(actionItems.id, card!.id))
    const drift = await upsertAction(s.userId, { source: 'RULE', kind: 'REBALANCE', severity: 'NORMAL', title: 'ควรปรับสัดส่วน', ref: { portfolioId: s.us.id }, dedupeKey: `drift:${s.us.id}:x` })
    expect(await reconcileAiActions(s.userId)).toBe(0) // without the snapshot refs the stale id cannot be resolved
    expect(await reconcileAiActions(s.userId, { valuation: await computeValuation(s.userId) })).toBe(1)
    expect(await openAi(s.userId)).toHaveLength(0)
    const [rule] = await db.select().from(actionItems).where(eq(actionItems.id, drift.id))
    expect(rule!.payload.aiView).toMatchObject({ kind: 'REBALANCE' })
  })
})
