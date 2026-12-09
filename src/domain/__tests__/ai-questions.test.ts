import { describe, expect, it } from 'vitest'
import {
  MAX_QUESTIONS_PER_RUN,
  MAX_URGENT_SERVES,
  answerLead,
  answerNoteMarkdown,
  buildThreads,
  pickForRun,
  questionAnswerSchema,
  questionTitle,
  scopeNeedsId,
  wakesRunner,
} from '../ai-questions'
import { collectSources, parseAiReport } from '../ai-report'

describe('question_answers block (AI-18)', () => {
  it('AI-18: needs an id and an answer; accepts question_id and a list of lines; a broken source list does not reject the answer', () => {
    expect(questionAnswerSchema.parse({ id: ' q1 ', answer: ' - สรุป: ถือต่อ ' })).toMatchObject({ id: 'q1', answer: '- สรุป: ถือต่อ' })
    const a = questionAnswerSchema.parse({ question_id: 'q2', answer: ['- สรุป: ได้', '- เหตุผล: ค่าธรรมเนียมต่ำกว่า'], detail_markdown: null, sources: 'https://x.test' })
    expect(a).toMatchObject({ id: 'q2', answer: '- สรุป: ได้\n- เหตุผล: ค่าธรรมเนียมต่ำกว่า' })
    expect(a.detail_markdown).toBeUndefined()
    expect(a.sources).toBeUndefined()
    expect(questionAnswerSchema.safeParse({ id: 'q3', answer: '   ' }).success).toBe(false)
    expect(questionAnswerSchema.safeParse({ answer: 'ไม่มี id' }).success).toBe(false)
  })

  it('AI-18: every report type may carry question_answers, and their links count as sources of the report', () => {
    const r = parseAiReport({
      report_id: '2026-12-09-answers-1430',
      type: 'question_answers',
      summary: ['ตอบคำถาม 1 ข้อ'],
      question_answers: [{ id: 'q1', answer: '- สรุป: ได้', sources: ['https://www.rd.go.th/x', 'ftp://nope'] }],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.type).toBe('QUESTION_ANSWERS')
    expect(collectSources(r.data)).toEqual(['https://www.rd.go.th/x'])
    expect(parseAiReport({ report_id: 'w', type: 'WEEKLY_PORTFOLIO_REVIEW', summary: ['s'], question_answers: [{ id: 'q1', answer: 'ok' }] }).ok).toBe(true)
  })
})

describe('question queue (AI-18)', () => {
  const q = (id: string, urgency: 'NOW' | 'NEXT_RUN', createdAt: string) => ({ id, urgency, createdAt })

  it('AI-18: one run gets the urgent questions first, then the oldest, at most MAX_QUESTIONS_PER_RUN', () => {
    const open = [q('later-old', 'NEXT_RUN', '2026-12-01T00:00:00Z'), q('now-new', 'NOW', '2026-12-09T10:00:00Z'), q('now-old', 'NOW', '2026-12-09T09:00:00Z')]
    expect(pickForRun(open).map((x) => x.id)).toEqual(['now-old', 'now-new', 'later-old'])
    expect(pickForRun(open, 1).map((x) => x.id)).toEqual(['now-old'])
    const many = Array.from({ length: 12 }, (_, i) => q(`q${i}`, 'NEXT_RUN', new Date(Date.UTC(2026, 11, 1, i)).toISOString()))
    expect(pickForRun(many)).toHaveLength(MAX_QUESTIONS_PER_RUN)
    expect(pickForRun(many.map((m) => ({ ...m, createdAt: new Date(m.createdAt) })))[0]!.id).toBe('q0')
  })

  it('AI-18: only an open NOW question starts a run, and it stops doing so after MAX_URGENT_SERVES runs without an answer', () => {
    expect(wakesRunner({ status: 'OPEN', urgency: 'NOW', servedCount: 0 })).toBe(true)
    expect(wakesRunner({ status: 'OPEN', urgency: 'NOW', servedCount: MAX_URGENT_SERVES })).toBe(false)
    expect(wakesRunner({ status: 'OPEN', urgency: 'NEXT_RUN', servedCount: 0 })).toBe(false)
    expect(wakesRunner({ status: 'ANSWERED', urgency: 'NOW', servedCount: 0 })).toBe(false)
  })

  it('AI-18: scopes that name one record need its id', () => {
    expect(scopeNeedsId('GOAL')).toBe(true)
    expect(scopeNeedsId('INSTRUMENT')).toBe(true)
    expect(scopeNeedsId('TAX')).toBe(false)
    expect(scopeNeedsId('GENERAL')).toBe(false)
  })
})

describe('threads (AI-18)', () => {
  const row = (id: string, parentId: string | null, status: 'OPEN' | 'ANSWERED' | 'EXPIRED', createdAt: string, answeredAt: string | null = null, seen = false) => ({ id, parentId, status, createdAt, answeredAt, seen })

  it('AI-18: a follow-up joins the thread of the first question; unread threads come first, then waiting, then the most recent', () => {
    const threads = buildThreads([
      row('old', null, 'ANSWERED', '2026-12-01T00:00:00Z', '2026-12-01T01:00:00Z', true),
      row('root', null, 'ANSWERED', '2026-12-05T00:00:00Z', '2026-12-05T01:00:00Z', true),
      row('follow', 'root', 'OPEN', '2026-12-06T00:00:00Z'),
      row('unread', null, 'ANSWERED', '2026-12-02T00:00:00Z', '2026-12-02T01:00:00Z', false),
      row('recent', null, 'ANSWERED', '2026-12-08T00:00:00Z', '2026-12-08T01:00:00Z', true),
    ])
    expect(threads.map((t) => t.rootId)).toEqual(['unread', 'root', 'recent', 'old'])
    const root = threads[1]!
    expect(root.items.map((i) => i.id)).toEqual(['root', 'follow'])
    expect(root).toMatchObject({ open: true, unseen: false, lastActivityAt: '2026-12-06T00:00:00Z' })
    expect(threads[0]).toMatchObject({ open: false, unseen: true })
  })
})

describe('texts (AI-18)', () => {
  it('AI-18: the notification line is the first point of the answer without its bullet', () => {
    expect(answerLead('\n- สรุป: ถือต่อ ยังไม่ซื้อเพิ่ม\n- เหตุผล: แพงกว่ากลุ่ม')).toBe('สรุป: ถือต่อ ยังไม่ซื้อเพิ่ม')
    expect(answerLead('1) ได้ แต่ต้องดูค่าธรรมเนียม')).toBe('ได้ แต่ต้องดูค่าธรรมเนียม')
    expect(answerLead('ก'.repeat(300), 50)).toHaveLength(50)
    expect(answerLead(null)).toBe('')
    expect(questionTitle('  ควรซื้อเพิ่มไหม\nเพราะราคาลงมาเยอะ')).toBe('ควรซื้อเพิ่มไหม')
    expect(questionTitle('ข'.repeat(200), 20)).toMatch(/…$/)
  })

  it('AI-18: a thread saved as a note keeps every turn, the detail and the sources, and ends with the disclaimer', () => {
    const md = answerNoteMarkdown(
      [
        { body: 'กองไหนค่าธรรมเนียมถูกกว่า', answer: '- สรุป: กอง B', detailMarkdown: '| กอง | ค่าธรรมเนียม |\n| --- | --- |\n| B | 0.5% |', sources: ['https://b.test'], createdAt: '2026-12-09', answeredAt: '2026-12-09' },
        { body: 'ถ้าถือ 10 ปีต่างกันเท่าไร', answer: null, detailMarkdown: null, sources: [], createdAt: '2026-12-10', answeredAt: null },
      ],
      { scopeLabel: 'เกษียณ', disclaimer: 'ไม่ใช่คำแนะนำการลงทุน' },
    )
    expect(md).toContain('เรื่อง: เกษียณ')
    expect(md).toContain('## คำถาม (2026-12-09)\n\nกองไหนค่าธรรมเนียมถูกกว่า')
    expect(md).toContain('## คำตอบจาก AI (2026-12-09)\n\n- สรุป: กอง B')
    expect(md).toContain('### รายละเอียด')
    expect(md).toContain('- https://b.test')
    expect(md).toContain('## คำถาม (2026-12-10)\n\nถ้าถือ 10 ปีต่างกันเท่าไร')
    expect(md.trim().endsWith('ไม่ใช่คำแนะนำการลงทุน')).toBe(true)
  })
})
