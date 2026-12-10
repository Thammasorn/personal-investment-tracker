/**
 * AI — public server contract (AI-01…05, 07, 10…13, SET-01, NOTE-08 wiring).
 *
 *   buildSnapshot(userId)                 AI-01 anonymised JSON (versioned shape, see `@/domain/ai-report` AiSnapshot)
 *   ingestReport(userId, report, raw)     AI-02 store a validated §11 report → recommendations, action items, note page
 *   onAcceptAiAction(userId, item)        AI-05 PENDING_CONFIRM drafts for an accepted AI action (called by the inbox)
 *   listReports / getReportDetail / markReportRead / getAiOverview   read models (AI-04, dashboard)
 *   getAiSchedule / saveAiSchedule        expected cadence (settings.aiSchedule)
 *   createApiToken / listApiTokens / revokeApiToken / listAuditLog   SET-01, NFR-03/04
 *   withApiToken(scope, handler)          bearer-auth wrapper for /api/ai/* route handlers
 *   buildResearchQueue / listAssetRows / getInstrumentAnalysis / getLatestActions / getLatestCompositions
 *                                         AI-15 daily asset research (./research), follow-ups (./followups)
 *   getAiViewsFor(userId, items)          newest AI action per instrument for rule-flag pages (./views)
 *
 * Action items raised: `ai:rec:<subject>` (one card per subject, see ./subject; HOLD / info advice makes none) (AI_RECOMMENDATION | SWITCH_FUND, source AI),
 * `ai:stale:<type>:<last report date|none>` (AI_STALE, from ./rules).
 */
export { buildSnapshot } from './snapshot'
export { ingestReport, reportTitle, type IngestResult } from './ingest'
export { onAcceptAiAction } from './accept'
export { listReports, getReportDetail, markReportRead, getAiOverview, type ReportListItem, type ReportDetail, type RecommendationView, type AiOverview } from './reports'
export { getAiSchedule, saveAiSchedule } from './schedule'
export {
  buildResearchQueue,
  getResearchSettings,
  saveResearchSettings,
  listAssetRows,
  getInstrumentAnalysis,
  getLatestActions,
  getLatestCompositions,
  type ResearchQueue,
  type AssetRow,
  type AnalysisView,
  type InstrumentAnalysis,
} from './research'
export { listFollowUps, listPendingRequests, requestResearchNow, type FollowUpView } from './followups'
export { getAiStatus, listAiRuns, type AiRunView, type AiStage, type AiStatus } from './status'
export { getAiViewsFor, type AiView } from './views'
export { createApiToken, listApiTokens, revokeApiToken, listAuditLog, hashToken, TOKEN_PREFIX, type TokenView, type AuditView } from './tokens'
export { withApiToken, reply, type ApiCtx } from './http'
