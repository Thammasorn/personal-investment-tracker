import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { actionItems, aiReports, journalEntries, transactions } from '@/db/schema'
import { addDays, todayBkk } from '@/domain/dates'
import { getAction, upsertAction } from '@/server/core/inbox'
import { cancelTransaction, confirmTransaction } from '@/server/core/ledger-write'
import { AppError } from '@/server/errors'
import { createGoal, savePolicy } from '@/server/goals'
import { getDashboard } from '..'
import { decideInboxItem, getInbox, getInboxItem } from '../inbox'
import { getStartChecklist } from '../start'

const t = useTestDb()
const TODAY = '2026-06-10'

let seq = 0
async function action(userId: string, over: Partial<Parameters<typeof upsertAction>[1]> = {}) {
  const res = await upsertAction(userId, {
    source: 'RULE',
    kind: 'REBALANCE',
    severity: 'NORMAL',
    title: `เรื่องที่ ${++seq}`,
    dedupeKey: `test:${seq}`,
    ...over,
  })
  return res.id
}

describe('inbox decide flow (DASH-03, AI-05, Flow A)', () => {
  it('DASH-03: รับ → ทำแล้ว → เปิดใหม่ moves the item between the tabs', async () => {
    const userId = await t.user()
    const id = await action(userId)

    let res = await decideInboxItem(userId, { id, decision: 'ACCEPT' }, TODAY)
    expect(res).toMatchObject({ drafted: false, draftTransactionIds: [], item: { status: 'ACCEPTED', drafts: [] } })
    let inbox = await getInbox(userId)
    expect(inbox.open).toHaveLength(0)
    expect(inbox.accepted.map((a) => a.id)).toEqual([id])

    res = await decideInboxItem(userId, { id, decision: 'DONE' }, TODAY)
    expect(res.item.status).toBe('DONE')
    inbox = await getInbox(userId)
    expect(inbox.decided.map((a) => a.id)).toEqual([id])

    res = await decideInboxItem(userId, { id, decision: 'REOPEN' }, TODAY)
    expect(res.item).toMatchObject({ status: 'OPEN', decidedAt: null })
  })

  it('AI-05: ปฏิเสธ with a reason and mood writes the decision journal', async () => {
    const userId = await t.user()
    const id = await action(userId, { title: 'สับเปลี่ยนกอง RMF A → B' })
    await decideInboxItem(userId, { id, decision: 'REJECT', note: 'ยังเชื่อในกองเดิม', mood: 'CALM' }, TODAY)
    const [j] = await t.db.select().from(journalEntries).where(eq(journalEntries.userId, userId))
    expect(j).toMatchObject({ kind: 'REJECT', mood: 'CALM' })
    expect(j!.note).toContain('สับเปลี่ยนกอง RMF A → B')
    expect(j!.note).toContain('ยังเชื่อในกองเดิม')
    const [row] = await t.db.select().from(actionItems).where(eq(actionItems.id, id))
    expect(row).toMatchObject({ status: 'REJECTED', decisionNote: 'ยังเชื่อในกองเดิม' })
  })

  it('AI-05: เลื่อน uses presets or a future date; past dates are refused', async () => {
    const userId = await t.user()
    const id = await action(userId)
    const res = await decideInboxItem(userId, { id, decision: 'SNOOZE', snoozePreset: 'WEEK' }, TODAY)
    expect(res.item).toMatchObject({ status: 'SNOOZED', snoozedUntil: '2026-06-17' })
    expect((await getInbox(userId)).snoozed.map((a) => a.id)).toEqual([id])

    await expect(decideInboxItem(userId, { id, decision: 'SNOOZE', snoozeUntil: TODAY }, TODAY)).rejects.toBeInstanceOf(AppError)
    const later = await decideInboxItem(userId, { id, decision: 'SNOOZE', snoozeUntil: '2026-07-01' }, TODAY)
    expect(later.item.snoozedUntil).toBe('2026-07-01')
  })

  it('DASH-03: an item already decided cannot be decided again (stale screen)', async () => {
    const userId = await t.user()
    const id = await action(userId)
    await decideInboxItem(userId, { id, decision: 'REJECT' }, TODAY)
    await expect(decideInboxItem(userId, { id, decision: 'ACCEPT' }, TODAY)).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('AI-05: accepting an AI item with nothing to draft says so instead of promising drafts', async () => {
    const userId = await t.user()
    const id = await action(userId, { source: 'AI', kind: 'AI_RECOMMENDATION' })
    const res = await decideInboxItem(userId, { id, decision: 'ACCEPT' }, TODAY)
    expect(res).toMatchObject({ drafted: false, draftTransactionIds: [], item: { status: 'ACCEPTED', drafts: [] } })
  })

  it('BR-08: confirming the last draft finishes the accepted item; cancelling every draft opens it again', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const ins = await makeInstrument()
    const draft = (actionItemId: string) =>
      addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: ins.id, quantity: 10, price: 20, status: 'PENDING_CONFIRM', actionItemId })

    const done = await action(userId)
    const [d1, d2] = [await draft(done), await draft(done)]
    await decideInboxItem(userId, { id: done, decision: 'ACCEPT' }, TODAY)
    const inbox = await getInbox(userId)
    expect(inbox.accepted[0]!.drafts.map((d) => d.id).sort()).toEqual([d1.id, d2.id].sort())
    await confirmTransaction(userId, d1.id)
    expect((await getAction(userId, done)).status).toBe('ACCEPTED') // one draft still waits
    await cancelTransaction(userId, d2.id)
    expect((await getAction(userId, done)).status).toBe('DONE')
    expect((await getInboxItem(userId, done))!.drafts).toEqual([])

    const reopened = await action(userId)
    const d3 = await draft(reopened)
    await decideInboxItem(userId, { id: reopened, decision: 'ACCEPT' }, TODAY)
    await cancelTransaction(userId, d3.id)
    expect(await getAction(userId, reopened)).toMatchObject({ status: 'OPEN', decidedAt: null })
  })

  it('AI-05: changing your mind after accepting cancels the drafts made for the item', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const ins = await makeInstrument()
    const id = await action(userId)
    const d = await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: ins.id, quantity: 10, price: 20, status: 'PENDING_CONFIRM', actionItemId: id })
    await decideInboxItem(userId, { id, decision: 'ACCEPT' }, TODAY)
    const res = await decideInboxItem(userId, { id, decision: 'REOPEN' }, TODAY)
    expect(res).toMatchObject({ cancelledDrafts: 1, item: { status: 'OPEN', drafts: [] } })
    const [row] = await t.db.select().from(transactions).where(eq(transactions.id, d.id))
    expect(row!.status).toBe('CANCELLED')
  })

  it('ALERT-06: the ?action= deep link only resolves the owner’s items', async () => {
    const userId = await t.user()
    const other = await t.user()
    const id = await action(userId)
    expect((await getInboxItem(userId, id))?.id).toBe(id)
    expect(await getInboxItem(other, id)).toBeNull()
    expect(await getInboxItem(userId, 'not-a-uuid')).toBeNull()
  })
})

describe('getDashboard', () => {
  it('DASH-01: the total equals the sum of the portfolio cards (±0.01 THB) and carries the price date', async () => {
    const today = todayBkk()
    const priceDate = addDays(today, -1)
    const userId = await t.user()
    const us = await makePortfolio(userId, { type: 'US_STOCK', currency: 'USD', name: 'US' })
    const th = await makePortfolio(userId, { name: 'TH' })
    const bucket = await makePortfolio(userId, { type: 'SINKING_FUND', trackCash: true, name: 'Bucket' })
    await setFx(addDays(today, -30), 34.5)
    await setFx(priceDate, 35.25)
    for (let i = 0; i < 3; i++) {
      const a = await makeInstrument({ market: 'US', currency: 'USD' })
      await addTx(userId, us.id, 'BUY', addDays(today, -20), { instrumentId: a.id, quantity: 1.5 + i, price: 101.37, currency: 'USD', fxRate: 34.5 })
      await setPrice(a.id, priceDate, 110.13 + i)
      const b = await makeInstrument()
      await addTx(userId, th.id, 'BUY', addDays(today, -20), { instrumentId: b.id, quantity: 100, price: 33.25 + i })
      await setPrice(b.id, priceDate, 35.75 + i)
    }
    await addTx(userId, bucket.id, 'DEPOSIT', addDays(today, -10), { amount: 18000 })
    await action(userId, { severity: 'CRITICAL', ref: { portfolioId: th.id }, title: 'ต้องตัดสินใจ' })

    const d = await getDashboard(userId)
    expect(d.hasPortfolios).toBe(true)
    expect(d.portfolios).toHaveLength(3)
    const sum = d.portfolios.reduce((a, p) => a + p.valueThb, 0)
    expect(Math.abs(d.total.valueThb - sum)).toBeLessThanOrEqual(0.01)
    // MKT-07: the label is Valuation.dataAsOf — the Bangkok day of the latest close (a US close lands on the next Bangkok day)
    expect([priceDate, today]).toContain(d.priceAsOf)
    // BR-05: an open critical action makes the portfolio red, with the reason on the card
    const thCard = d.portfolios.find((p) => p.id === th.id)!
    expect(thCard.status).toBe('RED')
    expect(thCard.reason).toMatchObject({ kind: 'CRITICAL', count: 1 })
    expect(d.portfolios.find((p) => p.id === bucket.id)!.status).toBe('GREEN')
    expect(d.actions).toMatchObject({ open: 1, critical: 1 })
    expect(d.chart.at(-1)?.d).toBe(today)
  })

  it('DASH-05: macro / earnings events come from the latest Claude report that has any', async () => {
    const today = todayBkk()
    const userId = await t.user()
    const p = await makePortfolio(userId, { name: 'TH' })
    const held = await makeInstrument()
    await addTx(userId, p.id, 'BUY', addDays(today, -20), { instrumentId: held.id, quantity: 100, price: 10 })
    await setPrice(held.id, addDays(today, -1), 11)

    const report = (reportId: string, receivedAt: Date, payload: Record<string, unknown>) =>
      t.db
        .insert(aiReports)
        .values({ userId, reportId, type: 'WEEKLY_PORTFOLIO_REVIEW', summary: ['s'], payload: { report_id: reportId, ...payload }, receivedAt })
        .returning({ id: aiReports.id })
    const now = Date.now()
    await report('old', new Date(now - 14 * 86_400_000), { upcoming_events: [{ kind: 'MACRO', date: addDays(today, 3), title: 'รายการเก่า' }] })
    const [latest] = await report('latest', new Date(now - 7 * 86_400_000), {
      upcoming_events: [
        { kind: 'MACRO', date: addDays(today, 2), time: '20:30', title: 'CPI สหรัฐ', importance: 'HIGH', note: 'กระทบหุ้นเทค' },
        { kind: 'EARNINGS', date: addDays(today, 4), symbol: held.symbol.toLowerCase() },
        { kind: 'EARNINGS', date: addDays(today, 5), symbol: 'NOTINAPP' },
        { kind: 'MACRO', date: addDays(today, 6), title: 'ไม่สำคัญ', importance: 'LOW' },
        { kind: 'MACRO', date: 'broken', title: 'อ่านไม่ได้' },
      ],
    })
    // a newer report without events (or an empty list) does not wipe the calendar
    await report('newer-none', new Date(now - 86_400_000), {})
    await report('newer-empty', new Date(now - 3_600_000), { upcoming_events: [] })

    const d = await getDashboard(userId)
    const market = d.upcoming.filter((e) => e.kind === 'MACRO' || e.kind === 'EARNINGS')
    expect(market.map((e) => `${e.kind} ${e.name}`)).toEqual(['MACRO CPI สหรัฐ', `EARNINGS ${held.symbol}`, 'EARNINGS NOTINAPP'])
    expect(market[0]).toMatchObject({ time: '20:30', detail: 'กระทบหุ้นเทค', entity: { type: 'AI_REPORT', id: latest!.id } })
    expect(market[1]!.entity).toEqual({ type: 'INSTRUMENT', id: held.id })
    expect(market[2]!.entity).toEqual({ type: 'AI_REPORT', id: latest!.id })
  })

  it('DASH-03: no portfolios and nothing to do → friendly empty state data', async () => {
    const userId = await t.user()
    const d = await getDashboard(userId)
    expect(d).toMatchObject({ hasPortfolios: false, hasHoldings: false, chart: [], actions: { open: 0, critical: 0 } })
    expect(d.actions.top).toEqual([])
  })
})

describe('getting-started checklist (Flow A first run)', () => {
  it('DASH-03: steps are read from the data — nothing to tick by hand; the optional Claude step never blocks completion', async () => {
    const userId = await t.user()
    const keys = (c: Awaited<ReturnType<typeof getStartChecklist>>) => c.steps.filter((s) => s.done).map((s) => s.key)
    let c = await getStartChecklist(userId)
    expect(c).toMatchObject({ complete: false, firstPortfolioId: null })
    expect(keys(c)).toEqual([])

    const pf = await makePortfolio(userId)
    const ins = await makeInstrument()
    // a draft is not a transaction yet (BR-08)
    await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: ins.id, quantity: 1, price: 10, status: 'PENDING_CONFIRM' })
    c = await getStartChecklist(userId)
    expect(c.firstPortfolioId).toBe(pf.id)
    expect(keys(c)).toEqual(['portfolio'])

    await addTx(userId, pf.id, 'BUY', TODAY, { instrumentId: ins.id, quantity: 1, price: 10 })
    await createGoal(userId, { name: 'เกษียณ', targetAmount: 1_000_000, targetDate: '2040-12-31' })
    // a plan without target weights does not count as "target allocation set"
    await savePolicy(userId, pf.id, { rebalanceBandPct: 5, targetAllocation: [] })
    c = await getStartChecklist(userId)
    expect(keys(c)).toEqual(['portfolio', 'transaction', 'goal'])
    expect(c.complete).toBe(false)

    await savePolicy(userId, pf.id, { rebalanceBandPct: 5, targetAllocation: [{ kind: 'INSTRUMENT', key: ins.id, label: 'A', targetPct: 100 }] })
    c = await getStartChecklist(userId)
    expect(keys(c)).toEqual(['portfolio', 'transaction', 'goal', 'plan'])
    expect(c.complete).toBe(true) // Claude is optional
    expect(c.steps.find((s) => s.key === 'ai')).toMatchObject({ done: false, optional: true })
  })
})
