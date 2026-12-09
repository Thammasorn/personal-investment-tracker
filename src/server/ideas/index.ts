/**
 * STOCK IDEAS — public contract of the IDEAS module (IDEA-01…09, proposed; see docs/PLAN.md).
 *
 *   lens board      getIdeasBoard(userId) / getInstrumentLenses / getMarketRegimes — strategy
 *                   lenses and market regime, derived on read (facts only, never a verdict)
 *   Claude's ideas  listStockIdeas, followIdea, saveIdeaAsNote, dismissIdea, reopenIdea
 *   settings        saveIdeaSettings ("สไตล์ของฉัน")
 *   AI              buildIdeasContext (GET /api/ai/ideas-context), ingestReportWithIdeas
 *
 * Action dedupe key: `ideas:report:<aiReportId>` — one card per scout report with undecided ideas.
 * Fundamentals and regime indices are market data: `@/server/market/fundamentals`, `…/regime`.
 */
export * from './lenses'
export { listStockIdeas, followIdea, saveIdeaAsNote, dismissIdea, reopenIdea, saveIdeaSettings, syncIdeasInbox, type IdeaView } from './store'
export { buildIdeasContext, type IdeasContext } from './ai-contract'
export { ingestReportWithIdeas, type IngestWithIdeas } from './ingest'
