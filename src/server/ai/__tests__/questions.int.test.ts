// AI-18 (proposed) — questions left for the AI: asking, the queue Claude reads, answers through reports / MCP, read models (real Postgres).
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db'
import { aiQuestions, aiReports, goals, noteLinks, notePages, notifications } from '@/db/schema'
import { MAX_OPEN_QUESTIONS, MAX_QUESTIONS_PER_RUN, QUESTION_EXPIRE_DAYS } from '@/domain/ai-questions'
import { addDays, todayBkk } from '@/domain/dates'
import { GET as instrumentGet } from '@/app/api/ai/instrument/route'
import { GET as questionsGet } from '@/app/api/ai/questions/route'
import { POST as reportsPost } from '@/app/api/ai/reports/route'
import { GET as queueGet } from '@/app/api/ai/research-queue/route'
import { createTransaction } from '@/server/core/ledger-write'
import { makeInstrument, makePortfolio, setFx, setPrice } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { requestResearchNow } from '../followups'
import { resetRateLimits } from '../http'
import { MCP_TOOLS, runTool } from '../mcp-tools'
import {
  askQuestion,
  buildQuestionsForAi,
  cancelQuestion,
  countQuestions,
  countUrgentQuestions,
  expireQuestions,
  getAskPanel,
  listAllThreads,
  markAnswersSeen,
  saveAnswerAsNote,
} from '../questions'
import { getReportDetail } from '../reports'
import { getAiStatus } from '../status'
import { createApiToken } from '../tokens'

const t = useTestDb()
const BASE = 'http://localhost:3210'
const today = todayBkk()
const rnd = () => Math.random().toString(36).slice(2, 6).toUpperCase()

beforeEach(() => resetRateLimits())

const req = (path: string, tok: string, body?: unknown) =>
  new Request(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

/** A US portfolio holding NVDA, and a retirement goal. */
async function setup() {
  const userId = await t.user({ name: 'Somchai Jaidee' })
  const tok = (await createApiToken(userId, { name: 't', scopes: ['ai:read', 'ai:write'], expiresAt: null })).token
  const us = await makePortfolio(userId, { type: 'US_STOCK', name: 'หุ้น US', currency: 'USD' })
  const nvda = await makeInstrument({ symbol: `NV${rnd()}`, market: 'US', currency: 'USD', assetClass: 'EQUITY', sector: 'Technology' })
  const d0 = addDays(today, -200)
  await setFx(d0, 35)
  await setFx(addDays(today, -1), 35)
  await setPrice(nvda.id, d0, 100)
  await setPrice(nvda.id, addDays(today, -1), 150)
  await createTransaction(userId, { portfolioId: us.id, type: 'BUY', tradeDate: d0, instrumentId: nvda.id, quantity: 10, price: 100, fxRate: 35 })
  const [goal] = await db
    .insert(goals)
    .values({ userId, name: 'เกษียณ', category: 'RETIREMENT', targetAmount: '5000000', targetDate: addDays(today, 3650), monthlyContribution: '10000' })
    .returning()
  return { userId, tok, us, nvda, goal: goal! }
}

type S = Awaited<ReturnType<typeof setup>>
type ForAi = Awaited<ReturnType<typeof buildQuestionsForAi>>

const forAi = async (s: S): Promise<ForAi & { ok: boolean }> => (await questionsGet(req('/api/ai/questions', s.tok))).json()
const pending = async (s: S) => (await queueGet(req('/api/ai/research-queue?pending=1', s.tok))).json()
const post = async (s: S, body: unknown) => {
  const res = await reportsPost(req('/api/ai/reports', s.tok, body))
  return { status: res.status, json: await res.json() }
}
const answers = (id: string, list: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ report_id: id, type: 'QUESTION_ANSWERS', summary: ['ตอบคำถาม'], question_answers: list, ...extra })
const notes = (userId: string) => db.select().from(notifications).where(eq(notifications.userId, userId))

describe('leaving a question (AI-18)', () => {
  it('AI-18: a question belongs to the place it was asked from; the same words twice are one question; a record of someone else is refused', async () => {
    const s = await setup()
    const other = await setup()
    const q = await askQuestion(s.userId, { scope: { type: 'INSTRUMENT', id: s.nvda.id }, body: '  งบล่าสุดกระทบเหตุผลที่ถือไหม  ' })
    expect(q).toMatchObject({ scope: { type: 'INSTRUMENT', id: s.nvda.id }, body: 'งบล่าสุดกระทบเหตุผลที่ถือไหม', urgency: 'NOW', status: 'OPEN', seen: false, parentId: null })
    const again = await askQuestion(s.userId, { scope: { type: 'INSTRUMENT', id: s.nvda.id }, body: 'งบล่าสุดกระทบเหตุผลที่ถือไหม' })
    expect(again.id).toBe(q.id)

    // a whole-screen scope carries no id, even when one is sent
    const tax = await askQuestion(s.userId, { scope: { type: 'TAX', id: s.nvda.id }, body: 'ปีนี้ควรซื้อ RMF เพิ่มเท่าไร', urgency: 'NEXT_RUN' })
    expect(tax.scope).toEqual({ type: 'TAX', id: null })

    await expect(askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'กข' })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'ก'.repeat(1001) })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(askQuestion(s.userId, { scope: { type: 'GOAL', id: null }, body: 'ถามเรื่องเป้าหมาย' })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(askQuestion(s.userId, { scope: { type: 'GOAL', id: other.goal.id }, body: 'ถามเป้าหมายของคนอื่น' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(askQuestion(s.userId, { scope: { type: 'PORTFOLIO', id: other.us.id }, body: 'ถามพอร์ตของคนอื่น' })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(await countQuestions(s.userId)).toEqual({ open: 2, unseen: 0 })
    expect((await getAiStatus(s.userId)).openQuestions).toBe(2)
  })

  it(`AI-18: at most ${MAX_OPEN_QUESTIONS} questions wait at once; cancelling one makes room`, async () => {
    const s = await setup()
    const made: Awaited<ReturnType<typeof askQuestion>>[] = []
    for (let i = 0; i < MAX_OPEN_QUESTIONS; i++) made.push(await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: `คำถามข้อที่ ${i}` }))
    await expect(askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'ข้อที่เกิน' })).rejects.toMatchObject({ code: 'VALIDATION' })
    expect((await cancelQuestion(s.userId, made[0]!.id)).status).toBe('CANCELLED')
    await expect(cancelQuestion(s.userId, made[0]!.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'ข้อที่เกิน' })).status).toBe('OPEN')
    // a cancelled question is not shown
    expect((await getAskPanel(s.userId, { type: 'GENERAL', id: null })).threads.some((th) => th.rootId === made[0]!.id)).toBe(false)
  })
})

describe('GET /api/ai/questions (AI-18)', () => {
  it('AI-18: each question comes with where it was asked, the facts of that place and what to read for more; personal data is scrubbed', async () => {
    const s = await setup()
    const qi = await askQuestion(s.userId, { scope: { type: 'INSTRUMENT', id: s.nvda.id }, body: 'ควรซื้อเพิ่มไหม ติดต่อ somchai@example.com บัญชี 123-456-7890' })
    const qg = await askQuestion(s.userId, { scope: { type: 'GOAL', id: s.goal.id }, body: 'ควรลงทุนหุ้นรายตัวหรือซื้อกองทุนดี เมื่อคิดเรื่องภาษีด้วย (Somchai)' })
    const qp = await askQuestion(s.userId, { scope: { type: 'PORTFOLIO', id: s.us.id }, body: 'พอร์ตนี้เสี่ยงเกินไปไหม' })
    const qa = await askQuestion(s.userId, { scope: { type: 'ALLOCATION', id: null }, body: 'พอร์ตรวมกระจุกตรงไหน' })
    const qt = await askQuestion(s.userId, { scope: { type: 'TAX', id: null }, body: 'ปีนี้ควรซื้อกองลดหย่อนเพิ่มไหม' })
    const qn = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'ดอกเบี้ยลดแล้วพอร์ตฉันได้หรือเสีย' })
    const qd = await askQuestion(s.userId, { scope: { type: 'IDEAS', id: null }, body: 'ช่วยหาหุ้นปันผล' })

    const out = await forAi(s)
    expect(out).toMatchObject({ ok: true, version: 1, as_of: today, remaining: 0 })
    const by = new Map(out.questions.map((q) => [q.id, q]))

    const i = by.get(qi.id)!
    expect(i.scope).toMatchObject({ type: 'INSTRUMENT', symbol: s.nvda.symbol, market: 'US' })
    expect(i.scope.about).toContain(s.nvda.symbol)
    expect(i.question).toBe('ควรซื้อเพิ่มไหม ติดต่อ [email] บัญชี [number]')
    const ic = i.context as { instrument: { symbol: string }; positions: { portfolio_ref: string; quantity: number }[]; latest_ai_analysis: unknown }
    expect(ic.instrument.symbol).toBe(s.nvda.symbol)
    expect(ic.positions).toEqual([expect.objectContaining({ portfolio_ref: 'us-stock-1', quantity: 10 })])
    expect(ic.latest_ai_analysis).toBeNull()
    expect(i.read_more[0]).toBe(`/api/ai/instrument?symbol=${s.nvda.symbol}&market=US`)
    expect(i.thread).toEqual([])

    const g = by.get(qg.id)!
    expect(g.scope).toMatchObject({ type: 'GOAL', goal_id: s.goal.id })
    expect(g.question).toContain('[name]')
    expect(g.question).not.toContain('Somchai')
    expect((g.context as { goal: { id: string } }).goal.id).toBe(s.goal.id)
    expect(g.context).toHaveProperty('tax') // which vehicle to use is a tax question too
    expect(g.read_more).toContain(`/api/ai/goal-context?goal=${s.goal.id}`)

    expect(by.get(qp.id)!.scope).toMatchObject({ type: 'PORTFOLIO', portfolio_ref: 'us-stock-1' })
    expect((by.get(qp.id)!.context as { portfolio: { ref: string; holdings: unknown[] } }).portfolio.holdings).toHaveLength(1)
    expect(by.get(qa.id)!.context).toHaveProperty('exposure_total')
    expect(by.get(qt.id)!.context).toHaveProperty('tax')
    expect((by.get(qn.id)!.context as { portfolios: unknown[] }).portfolios).toHaveLength(1)
    expect(by.get(qd.id)!.read_more).toContain('/api/ai/ideas-context')

    // read_more for an instrument is a real endpoint
    const detail = await (await instrumentGet(req(i.read_more[0]!, s.tok))).json()
    expect(detail).toMatchObject({ ok: true, instrument: { symbol: s.nvda.symbol }, totals: { quantity: 10 } })
    expect((await instrumentGet(req('/api/ai/instrument', s.tok))).status).toBe(422)
    expect((await instrumentGet(req('/api/ai/instrument?symbol=NOPE-XYZ', s.tok))).status).toBe(404)
  })

  it(`AI-18: one run gets at most ${MAX_QUESTIONS_PER_RUN} questions, urgent first; the rest wait for a later run`, async () => {
    const s = await setup()
    for (let i = 0; i < MAX_QUESTIONS_PER_RUN + 1; i++) await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: `ไม่รีบ ${i}`, urgency: 'NEXT_RUN' })
    const urgent = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'ด่วน' })
    const out = await forAi(s)
    expect(out.questions).toHaveLength(MAX_QUESTIONS_PER_RUN)
    expect(out.questions[0]!.id).toBe(urgent.id)
    expect(out.remaining).toBe(2)
  })

  it('AI-18: only urgent questions wake the on-demand runner — and a question handed out twice without an answer stops waking it', async () => {
    const s = await setup()
    expect(await pending(s)).toMatchObject({ pending: 0, questions: 0, next: null })
    await askQuestion(s.userId, { scope: { type: 'TAX', id: null }, body: 'ไม่รีบ ตอบพร้อมรอบถัดไป', urgency: 'NEXT_RUN' })
    expect(await pending(s)).toMatchObject({ pending: 0, next: null })
    await askQuestion(s.userId, { scope: { type: 'GOAL', id: s.goal.id }, body: 'ถึงเป้าทันไหม' })
    expect(await pending(s)).toMatchObject({ pending: 1, questions: 1, next: 'QUESTION_ANSWERS' })

    // an instrument re-analysis request goes first; its run answers the questions too
    await requestResearchNow(s.userId, { instrumentId: s.nvda.id })
    expect(await pending(s)).toMatchObject({ pending: 2, questions: 1, next: 'DAILY_ASSET_RESEARCH', symbols: [s.nvda.symbol] })

    await forAi(s)
    expect(await countUrgentQuestions(s.userId)).toBe(1)
    await forAi(s)
    expect(await countUrgentQuestions(s.userId)).toBe(0)
    expect((await pending(s)).questions).toBe(0)
    // … but every later run still gets it
    expect((await buildQuestionsForAi(s.userId)).questions).toHaveLength(2)
  })
})

describe('answers (AI-18)', () => {
  it('AI-18: a QUESTION_ANSWERS report answers the questions, tells the owner where to read each one, and makes neither a note page nor a "new report" notice', async () => {
    const s = await setup()
    const qg = await askQuestion(s.userId, { scope: { type: 'GOAL', id: s.goal.id }, body: 'ควรลงทุนหุ้นรายตัวหรือซื้อกองทุนดี' })
    const qi = await askQuestion(s.userId, { scope: { type: 'INSTRUMENT', id: s.nvda.id }, body: 'แพงไปหรือยัง' })
    const r = await post(
      s,
      answers('2026-12-09-answers-1430', [
        { id: qg.id, answer: '- สรุป: ใช้กองทุนดัชนีเป็นแกน\n- เหตุผล: ค่าธรรมเนียมต่ำและกระจายความเสี่ยง', detail_markdown: '| ทางเลือก | ภาษี |\n| --- | --- |\n| กองทุน | … |', sources: ['https://www.rd.go.th/x', 'javascript:alert(1)'] },
        { id: qi.id, answer: 'ยังไม่แพงเกินไปเมื่อเทียบกับการเติบโต' },
        { id: '00000000-0000-4000-8000-000000000000', answer: 'ไม่มีคำถามนี้' },
        { id: 'not-an-id', answer: 'id ผิด' },
      ]),
    )
    expect(r.status).toBe(201)
    expect(r.json.questions.answered).toBe(2)
    expect(r.json.questions.ignored.map((x: { id: string }) => x.id)).toEqual(['00000000-0000-4000-8000-000000000000', 'not-an-id'])
    expect(r.json.note_page_id).toBeNull()

    const [row] = await db.select().from(aiQuestions).where(eq(aiQuestions.id, qg.id))
    expect(row).toMatchObject({ status: 'ANSWERED', sources: ['https://www.rd.go.th/x'], seenAt: null })
    expect(row!.answer).toContain('กองทุนดัชนี')
    expect(row!.detailMarkdown).toContain('| ทางเลือก |')
    expect(row!.answerReportId).toBe(r.json.id)

    const list = await notes(s.userId)
    expect(list).toHaveLength(2)
    const goalNote = list.find((n) => n.href === `/goals/${s.goal.id}#ask-ai`)!
    expect(goalNote.title).toBe('AI ตอบแล้ว: ควรลงทุนหุ้นรายตัวหรือซื้อกองทุนดี')
    expect(goalNote.body).toBe('สรุป: ใช้กองทุนดัชนีเป็นแกน')
    expect(list.some((n) => n.href === `/instruments/${s.nvda.id}#ask-ai`)).toBe(true)

    // answering again changes nothing; the questions no longer wait
    const again = await post(s, answers('2026-12-09-answers-1500', [{ id: qg.id, answer: 'คำตอบใหม่' }]))
    expect(again.json.questions).toMatchObject({ answered: 0, ignored: [{ id: qg.id }] })
    expect((await forAi(s)).questions).toEqual([])
    expect(await countQuestions(s.userId)).toEqual({ open: 0, unseen: 2 })
    expect((await getAiStatus(s.userId)).unseenAnswers).toBe(2)

    // the report page lists what it answered, with the way back to the thread
    const detail = await getReportDetail(s.userId, r.json.id)
    expect(detail.questionAnswers.map((a) => [a.scopeType, a.scopeLabel, a.href])).toEqual([
      ['GOAL', 'เกษียณ', `/goals/${s.goal.id}#ask-ai`],
      ['INSTRUMENT', s.nvda.symbol, `/instruments/${s.nvda.id}#ask-ai`],
    ])
    expect(detail.sources).toContain('https://www.rd.go.th/x')
  })

  it('AI-18: any report may answer questions on the way; an answer that needs a decision still reaches the inbox and is announced as a report', async () => {
    const s = await setup()
    const q = await askQuestion(s.userId, { scope: { type: 'INSTRUMENT', id: s.nvda.id }, body: 'ควรลดน้ำหนักไหม', urgency: 'NEXT_RUN' })
    const daily = await post(s, {
      report_id: 'd1',
      type: 'DAILY_ASSET_RESEARCH',
      period: { start: today, end: today },
      summary: ['สรุปวันนี้'],
      asset_analyses: [{ symbol: s.nvda.symbol, market: 'US', action: 'HOLD', headline: 'ถือต่อ' }],
      question_answers: [{ id: q.id, answer: '- สรุป: ยังไม่ต้องลด' }],
    })
    expect(daily.json.questions.answered).toBe(1)
    expect((await notes(s.userId)).map((n) => n.title)).toEqual(['AI ตอบแล้ว: ควรลดน้ำหนักไหม'])

    const q2 = await askQuestion(s.userId, { scope: { type: 'PORTFOLIO', id: s.us.id }, body: 'พอร์ตนี้ควรปรับอะไร' })
    const withRec = await post(
      s,
      answers('a2', [{ id: q2.id, answer: '- สรุป: ลด NVDA ลง 20%' }], { recommendations: [{ kind: 'TRIM', target: { symbol: s.nvda.symbol, pct: 20 }, rationale: 'กระจุกเกินไป', confidence: 0.6 }] }),
    )
    expect(withRec.json).toMatchObject({ recommendations: 1, action_items: 1, note_page_id: null })
    const titles = (await notes(s.userId)).map((n) => n.title)
    expect(titles).toContain('AI ตอบแล้ว: พอร์ตนี้ควรปรับอะไร')
    expect(titles).toContain('รายงานใหม่พร้อมแล้ว: 1 เรื่องควรพิจารณา')
    const [report] = await db.select().from(aiReports).where(and(eq(aiReports.userId, s.userId), eq(aiReports.reportId, 'a2')))
    expect(report!.type).toBe('QUESTION_ANSWERS')
  })

  it('AI-18: more than three answers in one report are announced once, linking to "คำถามของฉัน"', async () => {
    const s = await setup()
    const qs: Awaited<ReturnType<typeof askQuestion>>[] = []
    for (let i = 0; i < 4; i++) qs.push(await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: `คำถาม ${i}` }))
    await post(s, answers('many', qs.map((q) => ({ id: q.id, answer: 'ตอบ' }))))
    const list = await notes(s.userId)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ title: 'AI ตอบคำถามที่คุณฝากไว้แล้ว 4 ข้อ', href: '/ai/questions' })
  })

  it('AI-18: MCP — get_open_questions lists what waits and answer_questions stores the answers without a report', async () => {
    const s = await setup()
    const q = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'ควรมีเงินสดสำรองเท่าไร' })
    const ctx = { userId: s.userId, scopes: ['ai:read', 'ai:write'] as ('ai:read' | 'ai:write')[] }
    const tool = (name: string) => MCP_TOOLS.find((x) => x.name === name)!
    const open = (await runTool(ctx, tool('get_open_questions'), {})) as ForAi
    expect(open.questions.map((x) => x.id)).toEqual([q.id])
    const out = await runTool(ctx, tool('answer_questions'), { answers: [{ id: q.id, answer: '- สรุป: 6 เดือนของรายจ่าย', sources: ['https://x.test/a'] }] })
    expect(out).toMatchObject({ ok: true, answered: 1, ignored: [] })
    const [row] = await db.select().from(aiQuestions).where(eq(aiQuestions.id, q.id))
    expect(row).toMatchObject({ status: 'ANSWERED', answerReportId: null, sources: ['https://x.test/a'] })
    expect((await notes(s.userId))[0]).toMatchObject({ href: '/ai/questions' })
    // a read-only token cannot answer
    await expect(runTool({ userId: s.userId, scopes: ['ai:read'] }, tool('answer_questions'), { answers: [{ id: q.id, answer: 'x' }] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('threads and read models (AI-18)', () => {
  it('AI-18: a follow-up stays in the thread and the place of the first question, and Claude gets the earlier turns', async () => {
    const s = await setup()
    const root = await askQuestion(s.userId, { scope: { type: 'GOAL', id: s.goal.id }, body: 'ควรใช้กองทุนหรือหุ้นรายตัว' })
    await post(s, answers('t1', [{ id: root.id, answer: '- สรุป: กองทุนดัชนี' }]))
    // asked from anywhere ("คำถามของฉัน"), the scope sent along is ignored for a follow-up
    const follow = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'ถ้าเป็น RMF จะดีกว่าไหม', parentId: root.id })
    expect(follow).toMatchObject({ parentId: root.id, scope: { type: 'GOAL', id: s.goal.id } })
    const second = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'แล้ว ThaiESG ล่ะ', parentId: follow.id })
    expect(second.parentId).toBe(root.id)

    const out = await buildQuestionsForAi(s.userId)
    const f = out.questions.find((q) => q.id === follow.id)!
    expect(f.thread).toEqual([expect.objectContaining({ question: 'ควรใช้กองทุนหรือหุ้นรายตัว', answer: '- สรุป: กองทุนดัชนี' })])
    expect(f.scope.type).toBe('GOAL')

    const panel = await getAskPanel(s.userId, { type: 'GOAL', id: s.goal.id })
    expect(panel.threads).toHaveLength(1)
    expect(panel.threads[0]).toMatchObject({ rootId: root.id, open: true, unseen: true, scope: { type: 'GOAL', label: 'เกษียณ', href: `/goals/${s.goal.id}#ask-ai` } })
    expect(panel.threads[0]!.items.map((i) => i.id)).toEqual([root.id, follow.id, second.id])
    expect(panel).toMatchObject({ hidden: 0, connection: 'TOKEN', runningSince: null })
    // another place has its own, empty panel
    expect((await getAskPanel(s.userId, { type: 'INSTRUMENT', id: s.nvda.id })).threads).toEqual([])
    expect((await listAllThreads(s.userId)).threads).toHaveLength(1)
  })

  it('AI-18: reading an answer clears its unread mark; a place shows its waiting / unread threads and the newest four', async () => {
    const s = await setup()
    const ids: string[] = []
    for (let i = 0; i < 6; i++) {
      const q = await askQuestion(s.userId, { scope: { type: 'TAX', id: null }, body: `ภาษีข้อ ${i}` })
      ids.push(q.id)
    }
    await post(s, answers('seen', ids.slice(0, 5).map((id) => ({ id, answer: 'ตอบ' }))))
    expect(await markAnswersSeen(s.userId, [...ids.slice(0, 5), 'junk'])).toBe(5)
    expect(await markAnswersSeen(s.userId, ids)).toBe(0)
    expect(await countQuestions(s.userId)).toEqual({ open: 1, unseen: 0 })
    const panel = await getAskPanel(s.userId, { type: 'TAX', id: null })
    expect(panel.threads).toHaveLength(4)
    expect(panel.threads[0]!.rootId).toBe(ids[5]) // the one still waiting
    expect(panel.hidden).toBe(2)
  })

  it(`AI-18: a question nobody answered in ${QUESTION_EXPIRE_DAYS} days expires, and can be asked again from its thread`, async () => {
    const s = await setup()
    const old = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'คำถามเก่า' })
    const fresh = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'คำถามใหม่' })
    await db.update(aiQuestions).set({ createdAt: new Date(Date.now() - (QUESTION_EXPIRE_DAYS + 2) * 86_400_000) }).where(eq(aiQuestions.id, old.id))
    expect(await expireQuestions(s.userId, today)).toBe(1)
    const rows = await db.select().from(aiQuestions).where(eq(aiQuestions.userId, s.userId))
    expect(rows.find((r) => r.id === old.id)!.status).toBe('EXPIRED')
    expect(rows.find((r) => r.id === fresh.id)!.status).toBe('OPEN')
    expect((await buildQuestionsForAi(s.userId)).questions.map((q) => q.id)).toEqual([fresh.id])
    const again = await askQuestion(s.userId, { scope: { type: 'GENERAL', id: null }, body: 'คำถามเก่า', parentId: old.id })
    expect(again).toMatchObject({ parentId: old.id, status: 'OPEN' })
  })

  it('AI-18: "เก็บเป็นโน้ต" turns the thread into one note linked to its instrument — once', async () => {
    const s = await setup()
    const q = await askQuestion(s.userId, { scope: { type: 'INSTRUMENT', id: s.nvda.id }, body: 'เทียบกับคู่แข่งแล้วแพงไหม' })
    await expect(saveAnswerAsNote(s.userId, q.id)).rejects.toMatchObject({ code: 'VALIDATION' })
    await post(s, answers('n1', [{ id: q.id, answer: '- สรุป: แพงกว่ากลุ่มเล็กน้อย', sources: ['https://x.test/peers'] }]))
    const { notePageId } = await saveAnswerAsNote(s.userId, q.id)
    const [page] = await db.select().from(notePages).where(eq(notePages.id, notePageId))
    expect(page).toMatchObject({ userId: s.userId, type: 'AI_RESEARCH', title: `${s.nvda.symbol}: เทียบกับคู่แข่งแล้วแพงไหม` })
    expect(JSON.stringify(page!.content)).toContain('แพงกว่ากลุ่มเล็กน้อย')
    const links = await db.select().from(noteLinks).where(eq(noteLinks.pageId, notePageId))
    expect(links).toEqual([expect.objectContaining({ entityType: 'INSTRUMENT', entityId: s.nvda.id })])
    expect((await saveAnswerAsNote(s.userId, q.id)).notePageId).toBe(notePageId)
    expect((await getAskPanel(s.userId, { type: 'INSTRUMENT', id: s.nvda.id })).threads[0]!.items[0]!.notePageId).toBe(notePageId)
  })
})
