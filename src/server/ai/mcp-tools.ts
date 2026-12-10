/**
 * AI-16 (proposed) — the tools Portracker offers Claude over MCP (`/api/mcp`, ./mcp). Each tool needs one token
 * scope; `tools/list` only shows the tools the token may call. Reads reuse the anonymised AI-01 snapshot, writes go
 * through the same services as the REST API (notes → `./notes-api`, reports → `./ingest`), so nothing new can
 * bypass validation, the inbox or BR-08 (the app never places orders).
 */
import { and, eq, ilike, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { parseAiReport, type AiSnapshot } from '@/domain/ai-report'
import { AI_REPORT_TYPES, MARKETS, NOTE_LINK_ENTITIES, NOTE_TYPES, type ApiScope } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { AppError, invalid, notFound } from '../errors'
import { appendAiNote, createAiNote, readAiNote, searchAiNotes } from './notes-api'
import { questionAnswerSchema } from '@/domain/ai-questions'
import { applyQuestionAnswers, buildQuestionsForAi, notifyAnswers } from './questions'
import { listReports } from './reports'
import { getInstrumentAnalysis } from './research'
import { buildSnapshot } from './snapshot'
import { buildGoalContext } from '../goals/ai-contract'
import { buildIdeasContext } from '../ideas/ai-contract'
import { ingestReportWithIdeas } from '../ideas/ingest'

export type McpToolCtx = { userId: string; scopes: ApiScope[] }

export type McpTool = {
  name: string
  title: string
  description: string
  scope: ApiScope
  input: z.ZodObject
  readOnly: boolean
  run: (ctx: McpToolCtx, args: never) => Promise<unknown>
}

const tool = <S extends z.ZodObject>(t: Omit<McpTool, 'input' | 'run'> & { input: S; run: (ctx: McpToolCtx, args: z.output<S>) => Promise<unknown> }): McpTool =>
  t as unknown as McpTool

const SECTIONS = ['totals', 'portfolios', 'tax', 'buckets', 'goals', 'open_actions', 'recent_reports', 'watchlist', 'follow_ups', 'exposures', 'allocation_framework', 'us_macro'] as const
const symbolArg = z.string().trim().min(1).max(64)
const noteId = z.string().uuid()

/* ───────────────────────────── instrument lookup ───────────────────────────── */

type InstrumentRow = typeof instruments.$inferSelect

/** By symbol (case-insensitive), optionally narrowed by market; a symbol listed in several markets prefers the one held. */
async function resolveInstrument(symbol: string, market: string | undefined, snap?: AiSnapshot): Promise<InstrumentRow> {
  const rows = await db
    .select()
    .from(instruments)
    .where(and(eq(sql`upper(${instruments.symbol})`, symbol.toUpperCase()), market ? eq(instruments.market, market as (typeof MARKETS)[number]) : undefined))
  if (rows.length === 0) {
    const like = `%${symbol.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const near = await db
      .select({ symbol: instruments.symbol, market: instruments.market, name: instruments.name })
      .from(instruments)
      .where(or(ilike(instruments.symbol, like), ilike(instruments.name, like)))
      .limit(10)
    const hint = near.length ? ` ใกล้เคียง: ${near.map((n) => `${n.symbol} (${n.market}, ${n.name})`).join(', ')}` : ''
    throw notFound(`ไม่พบหลักทรัพย์ ${symbol}${market ? ` ในตลาด ${market}` : ''} ในแอป.${hint}`)
  }
  if (!snap) return rows[0]!
  const held = new Set(snap.portfolios.flatMap((p) => p.holdings.map((h) => `${h.symbol}|${h.market}`)))
  const watched = new Set(snap.watchlist.map((w) => `${w.symbol}|${w.market}`))
  const score = (r: InstrumentRow) => (held.has(`${r.symbol}|${r.market}`) ? 2 : watched.has(`${r.symbol}|${r.market}`) ? 1 : 0)
  return rows.sort((a, b) => score(b) - score(a))[0]!
}

/** Also served over REST as GET /api/ai/instrument (AI-18), for runs that only have curl. */
export async function instrumentDetail(ctx: McpToolCtx, symbol: string, market: string | undefined) {
  const snap = await buildSnapshot(ctx.userId)
  const ins = await resolveInstrument(symbol, market, snap)
  const notes = ctx.scopes.includes('notes:read') ? await import('@/server/notes') : null
  const [page, analysis, linked] = await Promise.all([
    import('@/server/portfolio/instrument').then((m) => m.getInstrumentPageData(ctx.userId, ins.id)),
    getInstrumentAnalysis(ctx.userId, ins.id),
    notes ? notes.listNotesForEntity(ctx.userId, 'INSTRUMENT', ins.id) : null,
  ])
  const same = (h: { symbol: string; market: string }) => h.symbol === ins.symbol && h.market === ins.market
  return {
    instrument: {
      id: ins.id,
      symbol: ins.symbol,
      market: ins.market,
      name: ins.name,
      currency: ins.currency,
      asset_class: ins.assetClass,
      sector: ins.sector,
      fund_type: ins.fundType,
      tax_eligible: ins.taxEligible,
      risk_level: ins.riskLevel,
      amc: ins.amc,
      category: ins.category,
    },
    app_path: routes.instrument(ins.id),
    price: page ? { close: page.price, date: page.priceDate, day_change_pct: page.dayChangePct, stale: page.stale } : null,
    positions: snap.portfolios.flatMap((p) => p.holdings.filter(same).map((h) => ({ portfolio_ref: p.ref, portfolio_type: p.type, ...h }))),
    totals: page?.totals
      ? {
          quantity: page.totals.quantity,
          value_thb: page.totals.valueThb,
          cost_thb: page.totals.costThb,
          unrealized_thb: page.totals.unrealizedThb,
          unrealized_pct: page.totals.unrealizedPct,
          realized_thb: page.totals.realizedThb,
          dividends_net_thb: page.totals.dividendsNetThb,
          yield_on_cost_pct: page.totals.yieldOnCostPct,
        }
      : null,
    trades: (page?.markers ?? []).slice(-50),
    dividends: (page?.dividends ?? []).slice(-12).map((d) => ({ date: d.date, amount: d.amount, tax: d.tax, net_thb: d.netThb })),
    buy_plan: snap.watchlist.find(same) ?? null,
    ai_analysis: {
      latest: analysis.latest,
      last_full: analysis.lastFull && analysis.lastFull.id !== analysis.latest?.id ? analysis.lastFull : null,
      history_30d: analysis.history,
      follow_ups: analysis.followUps.map((f) => ({ id: f.id, due_date: f.dueDate, task: f.task, status: f.status, result: f.result })),
      user_instruction: analysis.instruction,
    },
    notes: linked?.map((n) => ({ id: n.id, title: n.title, type: n.type, updated_at: n.updatedAt.toISOString(), excerpt: n.excerpt })) ?? 'needs notes:read',
  }
}

/* ───────────────────────────── tools ───────────────────────────── */

export const MCP_TOOLS: McpTool[] = [
  tool({
    name: 'get_portfolio_snapshot',
    title: 'Portfolio snapshot',
    description:
      'The whole investment picture as anonymised JSON (amounts in THB unless a field says otherwise): totals, every portfolio with ' +
      'its holdings / IPS targets / drift / rule flags, tax-saving funds and lots, sinking-fund buckets, goals, open inbox items, buy plans ' +
      '(watchlist), open follow-ups, look-through exposures and the US economic backdrop (FRED: 10-year yield, yield curve, Fed rate, ' +
      'inflation, unemployment with the Sahm rule, high-yield spread). Pass `sections` to keep the answer small and `portfolio` (a `ref` like ' +
      '"us-stock-1" or an id) to keep one portfolio.',
    scope: 'ai:read',
    readOnly: true,
    input: z.object({
      sections: z.array(z.enum(SECTIONS)).optional().describe('only these sections (default: all)'),
      portfolio: z.string().trim().min(1).optional().describe('snapshot portfolio `ref` or `id`'),
    }),
    run: async (ctx, a) => {
      const snap = await buildSnapshot(ctx.userId)
      const portfolios = a.portfolio ? snap.portfolios.filter((p) => p.ref === a.portfolio || p.id === a.portfolio) : snap.portfolios
      if (a.portfolio && portfolios.length === 0) throw notFound(`ไม่พบพอร์ต ${a.portfolio} — ใช้ ref หรือ id จาก snapshot (${snap.portfolios.map((p) => p.ref).join(', ')})`)
      const full: Record<string, unknown> = { ...snap, portfolios }
      if (!a.sections?.length) return full
      const keep = new Set<string>(['version', 'as_of', 'generated_at', 'base_currency', 'usd_thb', 'risk_level', 'notes', ...a.sections])
      return Object.fromEntries(Object.entries(full).filter(([k]) => keep.has(k)))
    },
  }),
  tool({
    name: 'get_instrument',
    title: 'One stock / ETF / fund',
    description:
      'Everything the app knows about one instrument: facts, latest price, the position in each portfolio (weight, cost, gain, thesis), ' +
      'trades, dividends, buy plan, the latest AI analysis with its 30-day history and follow-ups, and the notes linked to it (with notes:read). ' +
      'Use it before researching a holding.',
    scope: 'ai:read',
    readOnly: true,
    input: z.object({
      symbol: symbolArg.describe('ticker / fund code as shown in the app, e.g. NVDA, PTT, K-USA-A(A)'),
      market: z.enum(MARKETS).optional().describe('only when the symbol exists in several markets'),
    }),
    run: (ctx, a) => instrumentDetail(ctx, a.symbol, a.market),
  }),
  tool({
    name: 'list_ai_reports',
    title: 'Recent AI reports',
    description: 'Reports Claude already sent to the app (newest first): report_id, type, period, summary lines and recommendation count.',
    scope: 'ai:read',
    readOnly: true,
    input: z.object({ limit: z.number().int().min(1).max(50).optional() }),
    run: async (ctx, a) =>
      (await listReports(ctx.userId, { limit: a.limit ?? 10 })).map((r) => ({
        id: r.id,
        report_id: r.reportId,
        type: r.type,
        period: { start: r.periodStart, end: r.periodEnd },
        received_at: r.receivedAt,
        summary: r.summary,
        recommendations: r.recCount,
        app_path: routes.aiReport(r.id),
      })),
  }),
  tool({
    name: 'get_stock_ideas_context',
    title: 'Stock-ideas context',
    description:
      'Facts for proposing stock ideas or researching a name (IDEA-08): the owner\'s preferred styles (MOMENTUM / GROWTH / GARP / VALUE / QUALITY / ' +
      'FSCORE / DIVIDEND / LOW_VOL / CANSLIM) and note, the lens thresholds, the market regime for the US and Thailand, every lens check (PASS / FAIL / UNKNOWN with the measured ' +
      'value) of the names already held or followed, and `exclude` — names not to propose. Send new ideas as `ideas[]` in a report of type ' +
      'STOCK_IDEAS via submit_report. Lens checks are facts from prices and statements, not recommendations.',
    scope: 'ai:read',
    readOnly: true,
    input: z.object({}),
    run: (ctx) => buildIdeasContext(ctx.userId),
  }),
  tool({
    name: 'get_goal_context',
    title: 'Goal plan context',
    description:
      'Everything needed to propose how a goal can be reached without too much risk (GOAL-10): the goal and its plan (target, date, monthly ' +
      'contribution, planned events), the portfolios funding it (share %, holdings, IPS targets, other goals sharing them), the risk model ' +
      '(mix per risk group, expected return / volatility per group, risk_cap_vol_pct = the most volatility that suits this goal), the Monte Carlo ' +
      'of the current plan and the chance with 20/40/60/80 % growth assets. Without `goal_id`: the goals the user asked about. Answer with a ' +
      'GOAL_PLAN_REVIEW report (`goal_reviews[]` with goal_ref = goal.id, plus recommendations with target.goal_ref) via submit_report.',
    scope: 'ai:read',
    readOnly: true,
    input: z.object({ goal_id: z.string().uuid().optional() }),
    run: (ctx, args) => buildGoalContext(ctx.userId, args.goal_id ?? null),
  }),
  tool({
    name: 'get_open_questions',
    title: 'Questions the owner left for you',
    description:
      'AI-18: questions, opinions and requests the owner left in the app that still wait for an answer (at most 8, urgent first). Each has ' +
      '`scope` (where it was asked: an instrument, a portfolio, all portfolios, a goal, tax planning, a sinking-fund bucket, stock ideas, one ' +
      'of your reports, an inbox item, or general), `thread` (earlier turns of the same conversation), `context` (the facts of that place — start ' +
      'there) and `read_more` (API paths with more detail; the matching tools here are get_instrument / get_goal_context / ' +
      'get_stock_ideas_context / get_portfolio_snapshot). Answer every one with answer_questions. Call it whenever the owner asks you to ' +
      'answer what they left in the app, and before finishing any research session.',
    scope: 'ai:read',
    readOnly: true,
    input: z.object({}),
    run: (ctx) => buildQuestionsForAi(ctx.userId, { count: true }),
  }),
  tool({
    name: 'answer_questions',
    title: 'Answer the owner\'s questions',
    description:
      'AI-18: store your answers to questions from get_open_questions; the owner is notified and reads each answer where they asked. ' +
      '`answer` is plain Thai text for a non-expert, one short point per line starting with "- " and a short lead ("- สรุป: …\\n- เหตุผล: …"), ' +
      'the direct answer first, at most 6 points, numbers with units and dates; no Markdown there. Put a comparison table or a calculation in ' +
      '`detail_markdown` only when it is needed, and links in `sources`. Say what is missing instead of guessing. An opinion gets where you ' +
      'agree or disagree with evidence; a request gets done and summarised. If the answer leads to something to do (buy, sell, switch), also ' +
      'send it with submit_report so it reaches the inbox — the app never trades.',
    scope: 'ai:write',
    readOnly: false,
    input: z.object({ answers: z.array(questionAnswerSchema).min(1).max(20) }),
    run: async (ctx, a) => {
      const r = await applyQuestionAnswers(ctx.userId, null, a.answers)
      await notifyAnswers(ctx.userId, r.answered)
      return { ok: true, answered: r.answered.length, ignored: r.ignored }
    },
  }),
  tool({
    name: 'search_notes',
    title: 'Search notes',
    description:
      'Search the notebook by words in the title or body (Thai works). `symbol` keeps only notes linked to that instrument (the ones shown on ' +
      'its page). An empty query lists the newest pages.',
    scope: 'notes:read',
    readOnly: true,
    input: z.object({
      query: z.string().max(200).optional(),
      symbol: symbolArg.optional(),
      type: z.enum(NOTE_TYPES).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
    run: async (ctx, a) => {
      const instrumentId = a.symbol ? (await resolveInstrument(a.symbol, undefined)).id : undefined
      return searchAiNotes(ctx.userId, { q: a.query ?? '', type: a.type, limit: String(a.limit ?? 20), instrumentId })
    },
  }),
  tool({
    name: 'read_note',
    title: 'Read a note',
    description: 'A note page as Markdown, with its links (instruments, portfolios …) and version.',
    scope: 'notes:read',
    readOnly: true,
    input: z.object({ note_id: noteId }),
    run: (ctx, a) => readAiNote(ctx.userId, a.note_id),
  }),
  tool({
    name: 'create_note',
    title: 'Write a research note',
    description:
      'Save research into the notebook as a new page (Markdown). Every instrument in `symbols` gets the note on its page ("notes" card). ' +
      'Without `parent_id` the page goes into the folder "งานวิจัยจาก Claude". Write for the owner in Thai, plain language; keep tickers and ' +
      'terms like ETF / RMF / DCA; date the findings and put sources as links.',
    scope: 'notes:write',
    readOnly: false,
    input: z.object({
      title: z.string().trim().min(1).max(200),
      markdown: z.string().max(2 * 1024 * 1024),
      symbols: z.array(symbolArg).max(50).optional().describe('instruments to link — the note shows on their pages'),
      links: z
        .array(z.object({ entity_type: z.enum(NOTE_LINK_ENTITIES), entity_id: z.string().uuid() }))
        .max(50)
        .optional()
        .describe('other links, e.g. a PORTFOLIO by its snapshot id'),
      type: z.enum(NOTE_TYPES).optional().describe('default RESEARCH'),
      parent_id: noteId.optional(),
      icon: z.string().max(16).optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    }),
    run: async (ctx, a) => {
      const out = await createAiNote(ctx.userId, a)
      return { ok: true, id: out.id, app_path: out.url }
    },
  }),
  tool({
    name: 'append_to_note',
    title: 'Add to a note',
    description: 'Append Markdown to the end of an existing note (e.g. a dated "## อัปเดต 2026-12-08" section). Find the note with search_notes first.',
    scope: 'notes:write',
    readOnly: false,
    input: z.object({ note_id: noteId, markdown: z.string().min(1).max(2 * 1024 * 1024) }),
    run: async (ctx, a) => {
      const out = await appendAiNote(ctx.userId, a.note_id, { markdown: a.markdown })
      return { ok: true, ...out, app_path: routes.note(out.id) }
    },
  }),
  tool({
    name: 'submit_report',
    title: 'Send a report with recommendations',
    description:
      'Send a structured report — the same JSON as POST /api/ai/reports (docs/AI-INTEGRATION.md). Use type AD_HOC for one-off research. ' +
      'Required: report_id (unique, e.g. "2026-12-08-adhoc-nvda"), type, summary (string[]). Each item in `recommendations` ' +
      '({kind: SWITCH_FUND|REBALANCE|TRIM|ADD|HOLD|REVIEW_THESIS|MOVE_BUCKET_TO_SAFE, target, rationale, risks, confidence, sources}) becomes an ' +
      'Action Inbox item; `asset_analyses` ({symbol, action, headline, …}) update the "AI analysis" card on the instrument page; `follow_ups` ' +
      'schedule a later check; `question_answers` ({id, answer, detail_markdown, sources}) answer questions from get_open_questions; in a STOCK_IDEAS report, `ideas` ({symbol, market, headline, why, risks, what_to_check, entry_note, conviction, lenses, sources}) ' +
      'become cards on the ideas page the owner can follow, keep as a note or dismiss. The report also becomes a note page. Re-sending the same report_id creates nothing. The app never trades: ' +
      'accepted items become draft transactions the owner confirms. Write `rationale`, `risks`, `thesis_check` and `finding` as plain text, one ' +
      'short point per line starting with "- " and a short lead (e.g. "- สรุป: …\\n- เหตุผล: …"), at most 5 points — never one long paragraph.',
    scope: 'ai:write',
    readOnly: false,
    input: z.object({
      report: z
        .object({ report_id: z.string().min(1).max(200), type: z.enum(AI_REPORT_TYPES), summary: z.union([z.array(z.string()), z.string()]) })
        .loose()
        .describe('the report JSON'),
    }),
    run: async (ctx, a) => {
      const parsed = parseAiReport(a.report)
      if (!parsed.ok) {
        const issues = parsed.issues.map((i) => `${i.path} — ${i.message}`).slice(0, 5)
        throw invalid(parsed.missing.length ? `ขาดข้อมูลที่จำเป็น: ${parsed.missing.join(', ')}` : `ข้อมูลไม่ตรง schema: ${issues.join('; ')}`)
      }
      const r = await ingestReportWithIdeas(ctx.userId, parsed.data, a.report as Record<string, unknown>)
      return {
        ok: true,
        status: r.status,
        id: r.id,
        report_id: r.reportId,
        recommendations: r.recommendations,
        action_items: r.actionItemIds.length,
        note_page_id: r.notePageId,
        app_path: r.url,
        watchlist_signals: r.watchlist,
        assets: r.assets,
        follow_ups: r.followUps,
        questions: r.questions,
        ideas: r.ideas,
      }
    },
  }),
]

export function toolsFor(scopes: ApiScope[]): McpTool[] {
  return MCP_TOOLS.filter((t) => scopes.includes(t.scope))
}

export function toolInputSchema(t: McpTool): Record<string, unknown> {
  const { $schema: _drop, ...schema } = z.toJSONSchema(t.input, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>
  return schema
}

/** Runs one tool; validation and expected failures come back as AppError (the caller turns them into `isError`). */
export async function runTool(ctx: McpToolCtx, t: McpTool, rawArgs: unknown): Promise<unknown> {
  if (!ctx.scopes.includes(t.scope)) throw new AppError('FORBIDDEN', `token นี้ไม่มีสิทธิ์ ${t.scope} — สร้าง token ใหม่ที่หน้า API token`)
  const r = t.input.safeParse(rawArgs ?? {})
  if (!r.success) {
    const i = r.error.issues[0]
    throw invalid(`${i?.path.join('.') || 'arguments'}: ${i?.message ?? 'ข้อมูลไม่ถูกต้อง'}`)
  }
  return t.run(ctx, r.data as never)
}
