# AI — Claude research integration (new module, wave 2)
This is a NEW module (no previous agent). Requirements: AI-01…05, 07, 08, 10…13, SET-01, TAX-06 (AI-driven part),
NOTE-08, BR-08, BR-N3/N4, NFR-03/04, §5 Flow C, §11 report schema, §13 AI-02 / AI-05 acceptance, §14 prompt, D-07.
Owns: `src/server/ai/**`, `src/modules/ai/**`, `src/app/(app)/ai/**`, `src/app/api/ai/**`, `src/app/(app)/settings/tokens/**`,
`scripts/claude-research.sh`, `docs/AI-INTEGRATION.md`, `src/domain/ai-report.ts` (zod schema + pure mapping).
Build on: schema `api_tokens`, `ai_audit_logs`, `ai_reports`, `ai_recommendations` (planning.ts); `@/server/core/inbox`
(upsertAction with source 'AI'), `@/server/core/ledger-write` (PENDING_CONFIRM drafts), `@/server/core/valuation`, module
summaries `@/server/tax` getTaxSummary, `@/server/buckets` getBucketSummaries, `@/server/goals` getGoalSummaries / getDriftReports,
`@/server/watch` getHealthReport (use what exists; degrade gracefully), `@/server/notes` (createNotePage, appendMarkdownToPage,
getNotePageMarkdown, searchNotes, ensureSystemFolder, linkNoteToEntity), settings `aiSchedule`, `riskLevel`.
Deliverables
1. Tokens (SET-01, NFR-03): `/settings/tokens` — create (name, scopes `ai:read` `ai:write` `notes:read` `notes:write`, expiry),
   show the full token ONCE (prefix `ptk_`), list with prefix / scopes / last used / expiry, revoke. Store SHA-256 only.
   Shared bearer-auth helper for route handlers: scope check, expiry/revocation, `lastUsedAt`, rate limit (simple in-memory),
   audit row for every call (NFR-04: method, path, status, payload bytes).
2. `GET /api/ai/snapshot` (AI-01, scope ai:read): anonymised JSON — no names/emails/account digits; portfolios (type,
   currency, value, weights, IPS, drift), holdings (symbol, market, qty, avg cost, price + date, weight, unrealized %, drawdown,
   thesis), tax room / lots / held tax funds with performance, buckets with due dates and ladder, goals, risk level,
   open action titles, `as_of`. Stable documented shape (version field).
3. `POST /api/ai/reports` (AI-02/03/12, scope ai:write): validate §11 schema with zod (+ optional `body_markdown`), 422 when
   `report_id` / `type` / `summary` missing, idempotent 200 for a repeated `report_id` (no duplicates, BR-N4); store raw + parsed;
   each recommendation → `ai_recommendations` + action item (source AI, kind AI_RECOMMENDATION or SWITCH_FUND, severity mapped,
   payload with target / rationale / risks / confidence / sources, `ref.href` to the report), resolve instrument by symbol,
   `priceAtRec`; create the NOTE-08 note page under "งานวิจัยจาก Claude / <YYYY-MM>" (ensureSystemFolder) with summary,
   findings, recommendations, sources and body Markdown, linked to mentioned instruments / portfolios and the report;
   notify "รายงานใหม่พร้อมแล้ว: N เรื่องควรพิจารณา".
4. Notes API (AI-11, scopes notes:*): `POST /api/ai/notes`, `POST /api/ai/notes/{id}/append`, `GET /api/ai/notes/{id}`,
   `GET /api/ai/notes/search?q=` — Markdown in/out.
5. Accept flow (AI-05, BR-08): implement `src/server/ai/accept.ts` `onAcceptAiAction` — SWITCH_FUND → linked SWITCH_OUT +
   SWITCH_IN PENDING_CONFIRM drafts (units from amount and latest NAV), TRIM / ADD / REBALANCE → SELL / BUY drafts,
   MOVE_BUCKET_TO_SAFE → SELL drafts in the bucket; HOLD / REVIEW_THESIS → no drafts. Never touches holdings until confirmed.
6. UI: `/ai` report list (date, type chip, 3-line summary, rec count, unread), `/ai/[id]` report detail (summary, market
   context, portfolio + holding findings, recommendations with confidence bars and their action status, sources, body
   Markdown rendered, link to the note page), `<AiDisclaimer />` on every AI screen (AI-08); `/ai/prompts` Prompt Library
   (AI-07): one prompt per report type in Thai, built from §14, with {APP_URL} and token placeholders filled, copy button,
   recommended schedule (weekly Sat 07:00, monthly 1st, tax monthly + weekly Oct–Dec), a curl example, and the setup guide
   for (a) Claude scheduled tasks / routines (cloud — needs a public URL, e.g. a tunnel) and (b) `scripts/claude-research.sh`
   (AI-13: headless `claude -p` from cron on this machine, curl to localhost). Expected-schedule settings stored in `aiSchedule`.
   Slot `@/modules/ai/DashboardCard` (latest report summary + open AI actions).
7. Rules `src/server/ai/rules.ts`: AI_STALE (AI-10: no report of an enabled type within its period + grace days).
8. Seed `scripts/seed/ai.ts`: post one realistic weekly report through the same ingest service (includes a SWITCH_FUND
   recommendation for the slumping ThaiESG fund, a REVIEW_THESIS for TSLA, a MOVE_BUCKET_TO_SAFE for the tax bucket).
9. `docs/AI-INTEGRATION.md`: API reference with examples.
Tests: unit for schema validation/mapping; integration for §13 AI-02 (1 report + N action items; repeat → no duplicates),
AI-05 (accept SWITCH_FUND → PENDING_CONFIRM pair, holdings unchanged until confirm), token scopes / revoked / expired → 401/403,
snapshot contains no PII, notes API.
