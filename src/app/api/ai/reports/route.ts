import { parseAiReport } from '@/domain/ai-report'
import { reply, withApiToken } from '@/server/ai/http'
import { listReports } from '@/server/ai/reports'
import { ingestReportWithIdeas } from '@/server/ideas/ingest'

export const dynamic = 'force-dynamic'

/**
 * AI-02/03/12: ingest a §11 report (scope ai:write).
 * 201 created · 200 duplicate report_id (nothing created, BR-N4) · 422 invalid / missing report_id, type or summary.
 */
export const POST = withApiToken('ai:write', async (ctx) => {
  if (typeof ctx.body !== 'object' || ctx.body === null || Array.isArray(ctx.body)) {
    return reply(422, { ok: false, code: 'INVALID_REPORT', error: 'body ต้องเป็น JSON object ตาม schema ของรายงาน', missing: ['report_id', 'type', 'summary'], issues: [] })
  }
  const parsed = parseAiReport(ctx.body)
  if (!parsed.ok) {
    const error = parsed.missing.length
      ? `ขาดข้อมูลที่จำเป็น: ${parsed.missing.join(', ')}`
      : `ข้อมูลไม่ตรง schema: ${parsed.issues.map((i) => `${i.path} — ${i.message}`).slice(0, 3).join('; ')}`
    return reply(422, { ok: false, code: 'INVALID_REPORT', error, missing: parsed.missing, issues: parsed.issues })
  }
  const r = await ingestReportWithIdeas(ctx.userId, parsed.data, ctx.body as Record<string, unknown>)
  return reply(r.status === 'created' ? 201 : 200, {
    ok: true,
    status: r.status,
    id: r.id,
    report_id: r.reportId,
    recommendations: r.recommendations,
    action_items: r.actionItemIds.length,
    note_page_id: r.notePageId,
    url: r.url,
    ideas: r.ideas,
    watchlist_signals: { applied: r.watchlist.applied, ignored: r.watchlist.ignored },
    assets: { stored: r.assets.stored, changed: r.assets.changed, ignored: r.assets.ignored },
    follow_ups: { created: r.followUps.created, resolved: r.followUps.resolved, ignored: r.followUps.ignored },
    questions: { answered: r.questions.answered, ignored: r.questions.ignored },
  })
})

/** Recent reports (scope ai:read) — lets a scheduled task check what was already sent. */
export const GET = withApiToken('ai:read', async (ctx) => {
  const limit = Math.min(50, Math.max(1, Number(new URL(ctx.req.url).searchParams.get('limit')) || 10))
  const list = await listReports(ctx.userId, { limit })
  return {
    ok: true,
    reports: list.map((r) => ({ id: r.id, report_id: r.reportId, type: r.type, period: { start: r.periodStart, end: r.periodEnd }, received_at: r.receivedAt, summary: r.summary, recommendations: r.recCount })),
  }
})
