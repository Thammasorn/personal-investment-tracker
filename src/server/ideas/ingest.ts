/**
 * Report ingest with ideas (IDEA-06 proposed). A `STOCK_IDEAS` report goes through the normal
 * AI ingest (stored once, note page, follow-ups, findings) and then its `ideas[]` are stored and
 * announced with ONE inbox card and ONE notification — never a card per idea. Every other report
 * type passes straight through. The REST route and the MCP `submit_report` tool both call this.
 */
import { parseStockIdeas } from '@/domain/stock-ideas'
import type { AiReportInput } from '@/domain/ai-report'
import { routes } from '@/lib/routes'
import { ingestReport, type IngestResult } from '@/server/ai/ingest'
import { notify } from '@/server/core/notify'
import { applyStockIdeas, syncIdeasInbox } from './store'

export type IdeasIngest = { stored: number; ignored: { symbol: string; reason: string }[] }
export type IngestWithIdeas = IngestResult & { ideas: IdeasIngest }

export async function ingestReportWithIdeas(userId: string, report: AiReportInput, raw: Record<string, unknown>): Promise<IngestWithIdeas> {
  if (report.type !== 'STOCK_IDEAS') return { ...(await ingestReport(userId, report, raw)), ideas: { stored: 0, ignored: [] } }

  const result = await ingestReport(userId, report, raw, { notify: false })
  // a re-sent report_id created nothing (BR-N4) — the ideas of the first delivery stand
  if (result.status !== 'created') return { ...result, ideas: { stored: 0, ignored: [] } }

  const parsed = parseStockIdeas(raw)
  const applied = await applyStockIdeas(userId, result.id, parsed.ideas)
  const ideas: IdeasIngest = { stored: applied.stored, ignored: [...parsed.ignored, ...applied.ignored] }
  await syncIdeasInbox(userId)
  await notify(userId, {
    kind: 'AI_REPORT_NEW',
    severity: 'NORMAL',
    title: ideas.stored > 0 ? `Claude เสนอ ${ideas.stored} ไอเดียหุ้นใหม่` : 'รอบนี้ Claude ยังไม่มีไอเดียหุ้นใหม่ที่ผ่านเกณฑ์',
    body: (report.summary[0] ?? '').slice(0, 300),
    href: ideas.stored > 0 ? routes.ideas() : routes.aiReport(result.id),
  })
  return { ...result, ideas }
}
