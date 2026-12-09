/**
 * Questions left for the AI — pure part (AI-18 proposed; extends AI-02/07/13/17).
 *
 * The owner leaves a question, an opinion or a request on any AI screen; a later Claude run reads
 * it together with the facts of the place it was asked from, and answers in `question_answers`.
 *
 *  - limits                 how long, how many at once, how many per run, when one gives up
 *  - `questionAnswerSchema` the `question_answers[]` block of a report (any report type)
 *  - `pickForRun`           which open questions one run gets (urgent first, oldest first)
 *  - `wakesRunner`          does this question still start an on-demand run
 *  - `buildThreads`         root question + its follow-ups ("ถามต่อ"), newest activity first
 *  - `answerLead`, `answerNoteMarkdown`   notification line / "เก็บเป็นโน้ต" page body
 *
 * No IO here.
 */
import { z } from 'zod'
import type { AiQuestionScope, AiQuestionStatus, AiQuestionUrgency } from './enums'

export const QUESTION_MIN_CHARS = 3
export const QUESTION_MAX_CHARS = 1000
/** Questions waiting at the same time — more than this is a backlog nobody reads. */
export const MAX_OPEN_QUESTIONS = 20
/** One run answers at most this many, so a run stays short and the answers stay careful. */
export const MAX_QUESTIONS_PER_RUN = 8
/** An unanswered question expires after this many days. */
export const QUESTION_EXPIRE_DAYS = 14
/**
 * A NOW question handed to this many runs without an answer stops waking the on-demand runner
 * (it still rides along with every later run) — a question Claude cannot answer must not start
 * a run every ten minutes.
 */
export const MAX_URGENT_SERVES = 2
/** Earlier turns of a thread sent along with a follow-up question. */
export const THREAD_TURNS_FOR_AI = 4

/** Scopes that point at one record (the rest are a whole screen). */
export const SCOPES_WITH_ID: readonly AiQuestionScope[] = ['INSTRUMENT', 'PORTFOLIO', 'GOAL', 'BUCKET', 'REPORT', 'ACTION']
export const scopeNeedsId = (scope: AiQuestionScope): boolean => SCOPES_WITH_ID.includes(scope)

/* ───────────────────────────── report block ───────────────────────────── */

const sourceList = z.array(z.string().trim().max(2000)).max(30).optional().catch(undefined)

/**
 * One answer. Lenient the way the other report blocks are: `question_id` works as `id`, a list of
 * lines works as `answer`; only the id and a non-empty answer are required.
 */
export const questionAnswerSchema = z.preprocess(
  (v) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v
    const o = { ...(v as Record<string, unknown>) }
    if (o.id === undefined && typeof o.question_id === 'string') o.id = o.question_id
    if (Array.isArray(o.answer)) o.answer = o.answer.filter((x) => typeof x === 'string').join('\n')
    if (o.detail_markdown === null) delete o.detail_markdown
    return o
  },
  z.looseObject({
    /** the question `id` from GET /api/ai/questions */
    id: z.string().trim().min(1, 'ต้องมี id ของคำถาม').max(120),
    /** plain text, one short point per line ("- สรุป: …"), the direct answer first */
    answer: z.string().trim().min(1, 'ต้องมี answer').max(8000),
    /** optional longer part: comparison table, calculation, method (Markdown) */
    detail_markdown: z.string().max(100_000).optional(),
    sources: sourceList,
  }),
)
export type QuestionAnswerInput = z.output<typeof questionAnswerSchema>

/* ───────────────────────────── queue ───────────────────────────── */

type Queued = { urgency: AiQuestionUrgency; createdAt: string | Date }

const time = (v: string | Date) => (typeof v === 'string' ? Date.parse(v) : v.getTime())

/** The open questions one run should answer: urgent ones first, then oldest first, capped. */
export function pickForRun<T extends Queued>(open: readonly T[], limit = MAX_QUESTIONS_PER_RUN): T[] {
  return [...open]
    .sort((a, b) => Number(b.urgency === 'NOW') - Number(a.urgency === 'NOW') || time(a.createdAt) - time(b.createdAt))
    .slice(0, Math.max(0, limit))
}

/** Does this question (still) start an on-demand run by itself? */
export function wakesRunner(q: { status: AiQuestionStatus; urgency: AiQuestionUrgency; servedCount: number }): boolean {
  return q.status === 'OPEN' && q.urgency === 'NOW' && q.servedCount < MAX_URGENT_SERVES
}

/* ───────────────────────────── threads ───────────────────────────── */

type Threadable = { id: string; parentId: string | null; status: AiQuestionStatus; createdAt: string; answeredAt: string | null; seen: boolean }

export type Thread<T> = {
  rootId: string
  /** oldest first: the first question, then every follow-up */
  items: T[]
  /** at least one turn still waits for the AI */
  open: boolean
  /** an answer the owner has not seen yet */
  unseen: boolean
  lastActivityAt: string
}

/**
 * Groups questions into threads (a follow-up points at the first question of its thread).
 * Threads with something waiting or unread come first, then the most recently active.
 */
export function buildThreads<T extends Threadable>(rows: readonly T[]): Thread<T>[] {
  const by = new Map<string, T[]>()
  for (const r of rows) {
    const root = r.parentId ?? r.id
    by.set(root, [...(by.get(root) ?? []), r])
  }
  const threads = [...by.entries()].map(([rootId, list]) => {
    const items = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    const lastActivityAt = items.reduce((m, q) => [q.createdAt, q.answeredAt ?? ''].reduce((x, y) => (y > x ? y : x), m), '')
    return {
      rootId,
      items,
      open: items.some((q) => q.status === 'OPEN'),
      unseen: items.some((q) => q.status === 'ANSWERED' && !q.seen),
      lastActivityAt,
    }
  })
  const rank = (t: Thread<T>) => (t.unseen ? 0 : t.open ? 1 : 2)
  return threads.sort((a, b) => rank(a) - rank(b) || b.lastActivityAt.localeCompare(a.lastActivityAt))
}

/* ───────────────────────────── texts ───────────────────────────── */

/** First point of an answer without its bullet — the line shown in a notification. */
export function answerLead(answer: string | null | undefined, max = 200): string {
  const line = (answer ?? '').split(/\n+/).map((l) => l.trim()).find((l) => l !== '') ?? ''
  const text = line.replace(/^[-•*·▪◦–]\s+/, '').replace(/^(?:\(\d{1,2}\)|\d{1,2}[.)])\s+/, '')
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** A short title for a question: its first line, cut at a word-ish boundary. */
export function questionTitle(body: string, max = 80): string {
  const line = body.split(/\n+/).map((l) => l.trim()).find((l) => l !== '') ?? ''
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

/** The note page made by "เก็บเป็นโน้ต": every turn of the thread, with sources. */
export function answerNoteMarkdown(
  turns: readonly { body: string; answer: string | null; detailMarkdown: string | null; sources: readonly string[]; createdAt: string; answeredAt: string | null }[],
  opts: { scopeLabel: string | null; disclaimer: string },
): string {
  const out: string[] = []
  if (opts.scopeLabel) out.push(`เรื่อง: ${opts.scopeLabel}`, '')
  for (const t of turns) {
    out.push(`## คำถาม (${t.createdAt.slice(0, 10)})`, '', t.body.trim(), '')
    if (!t.answer) continue
    out.push(`## คำตอบจาก AI${t.answeredAt ? ` (${t.answeredAt.slice(0, 10)})` : ''}`, '', t.answer.trim(), '')
    if (t.detailMarkdown?.trim()) out.push('### รายละเอียด', '', t.detailMarkdown.trim(), '')
    if (t.sources.length) out.push('### แหล่งอ้างอิง', '', ...t.sources.map((s) => `- ${s}`), '')
  }
  out.push('---', '', opts.disclaimer)
  return out.join('\n')
}
