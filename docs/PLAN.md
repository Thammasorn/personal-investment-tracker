# Implementation plan — Portracker Release 1

Scope: `requirements.md` §16 (Phase 1–3 on Web/PWA + NOTE module). Conventions: `CLAUDE.md`.

## Architecture in one picture

```
 Browser / iPhone PWA ──► Next.js App Router (RSC pages + server actions)
                               │
     Claude scheduled task ──► /api/ai/*  (Bearer token, scopes, audit log)
     cron / node-cron ───────► jobs: prices → snapshots → rules → digest
                               │
            src/server/<module>  (services, rules, actions)
                               │
            src/server/core      valuation · ledger · snapshots · prices · inbox · notify · journal
                               │
            src/domain           pure Decimal engine (positions, snapshots, drift, tax, sinking, health, returns)
                               │
            PostgreSQL 17 (Drizzle)        providers: Yahoo chart · Finnomena · manual · mock
```

Key design choices
- **Ledger is the single source of truth.** Positions, cash, tax lots and snapshots are derived from
  `transactions`; nothing can drift out of sync.
- **Exception-based UX (G3).** Every module turns "something needs attention" into an Action Item via its
  rule evaluator; the dashboard and the daily digest only show exceptions.
- **Bucket = SINKING_FUND portfolio with cash tracking.** The sinking-fund optimizer reuses the same
  valuation engine; the ladder only decides what the money may be placed in.
- **AI reports are stored twice** (D-07): structured (`ai_reports` → action items) and as an editable note page.

## Waves

| Wave | Who | What |
|---|---|---|
| 0 | lead | scaffold, schema, pastel theme + shell + UI kit, auth, core engine/services, test infra, demo seed, contracts (stubs) |
| 1 | 8 agents in parallel | MKT · PORT · GOAL+WATCH · TAX · SINK · NOTE · DASH+ALERT · ACC+SET+PWA |
| 2 | 2 agents + lead | AI (snapshot / ingest / reports / prompts / notes API) · REV+RPT · lead: integration of rules, seed, cross-links |
| 3 | lead + reviewers | e2e (Playwright Flow A–D), acceptance tests §13, visual QA desktop/mobile/dark, fixes, migrations, README |

## Module ownership (paths you may create / edit)

Everyone may add `scripts/seed/<module>.ts` and tests next to their code. Shared files
(`src/ui`, `src/theme`, `src/shell`, `src/server/core`, `src/domain/{money,dates,enums,positions,snapshots,defaults}.ts`,
`src/db/schema`, `src/lib`, `src/i18n`, `src/jobs`, config files) belong to the lead — read them, and if you
need a change that is not additive, describe it in your report instead of editing.
Additive edits allowed without asking: new enum values in `src/domain/enums.ts`, new helpers in `src/lib/format.ts`,
new routes in `src/lib/routes.ts`, new schema columns (see CLAUDE.md).

| Module | Requirements | Owns |
|---|---|---|
| **MKT** market data | MKT-01…04, 06, 07; MKT-08 (proposed, added 2026-12): US economic backdrop from FRED (`macro_observations`, `/ideas` card, `us_macro` in snapshot / ideas context); FMP company events — earnings dates (MKT-05 part, `instruments.meta.earnings`), US dividend pay dates, backup index closes | `src/server/market/**`, `src/app/api/instruments/**` (exists), `src/app/(app)/settings/system/**` price-status bits if needed, `scripts/seed-demo.ts` `--live` path |
| **PORT** portfolios & transactions | PORT-01…08, RPT-04 (export), DASH-08 usage | `src/server/portfolio/**`, `src/modules/portfolio/**`, `src/app/(app)/portfolios/**`, `src/app/(app)/instruments/**`, `src/app/(app)/transactions/**`, `src/app/api/export/**`, `src/domain/csv.ts` |
| **GOAL+WATCH** | GOAL-01…06, WATCH-01…05, ALERT-05 (IPS default rules); GOAL-07 (proposed, added 2026-12): dated events in a goal's plan — month-by-month projection, yearly step-up, today's-money view, `GOAL_EVENT` reminders; GOAL-08 (proposed, added 2026-12): one portfolio serves several goals — a goal owns a share (%) of a portfolio (`goal_allocations`), split editor, money without a goal, `GOAL_SPLIT_REVIEW` reminder; GOAL-09 (proposed, added 2026-12): Monte Carlo chance of reaching a goal from the funding portfolios' risk groups (assumptions nudged by history), risk cap, mix what-if, `GOAL_LOW_CHANCE`; GOAL-10 (proposed, added 2026-12): "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า" — goal-context, `GOAL_PLAN_REVIEW`, the app re-simulates Claude's proposal | `src/server/goals/**`, `src/server/watch/**`, `src/modules/goals/**`, `src/modules/watch/**`, `src/app/(app)/goals/**`, `src/app/(app)/strategy/**`, `src/app/(app)/watch/**`, `src/domain/{drift,goals,goal-plan,goal-split,health,monte-carlo,risk-model}.ts` |
| **TAX** | TAX-01…08, ACC-04, RPT-03 data | `src/server/tax/**`, `src/modules/tax/**`, `src/app/(app)/tax/**`, `src/domain/tax.ts` |
| **SINK** | SINK-01…08 | `src/server/buckets/**`, `src/modules/buckets/**`, `src/app/(app)/buckets/**`, `src/domain/sinking.ts` |
| **NOTE** | NOTE-01…16 (AI-11 service side) | `src/server/notes/**`, `src/modules/notes/**`, `src/app/(app)/notes/**`, `src/app/api/notes/**`, `src/app/api/files/**`, `src/domain/markdown.ts` |
| **DASH+ALERT** | DASH-01…06, 08, ALERT-01…06 | `src/modules/dashboard/**`, `src/server/dashboard/**`, `src/app/(app)/page.tsx`, `src/app/(app)/inbox/**`, `src/server/alerts/**`, `src/modules/alerts/**`, `src/app/(app)/alerts/**`, `src/app/api/push/**`, `public/sw.js` (push part) |
| **ACC+SET+PWA** | ACC-01, 03, 05, SET-02…04, RPT-04 UI entry, NFR-02, NFR-05 | `src/server/settings/**`, `src/modules/settings/**`, `src/app/(app)/settings/**` (except `settings/tokens`), `src/app/(app)/onboarding/**`, `public/**` (manifest, icons, sw.js base), `src/app/manifest.ts`, `src/app/offline/**` |
| **AI** (wave 2) | AI-01…05, 07, 08, 10…13, SET-01, TAX-06 (AI-driven part), NOTE-08 wiring; AI-18 (proposed, added 2026-12): "ถาม AI เรื่องนี้" — questions left for the AI on every AI screen (`ai_questions`, `GET /api/ai/questions`, `question_answers`, `QUESTION_ANSWERS`), slot `@/modules/ai/AskAiCard` `{ scope, scopeId? }` used by PORT, GOAL, TAX, SINK, IDEAS and (client `AskAiLazy`) the inbox | `src/server/ai/**`, `src/modules/ai/**`, `src/app/(app)/ai/**`, `src/app/api/ai/**`, `src/app/(app)/settings/tokens/**`, `scripts/claude-research.sh`, `docs/AI-INTEGRATION.md` |
| **IDEAS** (added 2026-12, proposed IDEA-01…09) | strategy lenses, market regime, fundamentals, Claude's stock ideas | `src/server/ideas/**`, `src/modules/ideas/**`, `src/app/(app)/ideas/**`, `src/app/api/ai/ideas-context/**`, `src/domain/{lenses,fundamentals,stock-ideas}.ts`, `src/db/schema/ideas.ts`, `src/server/market/{fundamentals,regime}.ts`, `src/server/market/providers/yahoo-fundamentals.ts`, `docs/research/stock-selection.md` |
| **REV+RPT** (wave 2) | REV-01, 02, 04, RPT-01…03, DASH-06 helpers, NOTE-14 | `src/server/review/**`, `src/server/reports/**`, `src/modules/review/**`, `src/modules/reports/**`, `src/app/(app)/review/**`, `src/app/(app)/reports/**`, `src/domain/returns.ts` |

## Cross-module contracts

| Contract | Owner | Consumers |
|---|---|---|
| `@/server/core/valuation` `getValuation(userId)` → `Valuation` (portfolios, holdings, lots, period changes) | lead | all |
| `@/server/core/inbox` `upsertAction / resolveActions / listActions / decideAction` | lead | all |
| `@/server/core/rules` `RuleContext` + `src/server/<mod>/rules.ts` `evaluate(ctx)` | lead / each module | jobs |
| `@/server/core/notify` `notify(userId, {...})` → in-app + `@/server/alerts/dispatch` | lead / ALERT | all |
| `@/server/core/journal` `addJournalEntry` | lead | PORT, AI, REV |
| `@/server/market` `searchInstruments / ensureInstrument / createManualInstrument / refreshPrices / refreshFx / refreshDividends / quoteOn` | MKT | PORT, UI picker, jobs |
| `@/server/notes` `createNotePage / appendMarkdownToPage / getNotePageMarkdown / searchNotes / ensureSystemFolder / listNotesForEntity / linkNoteToEntity` | NOTE | AI, WATCH, REV, PORT |
| Slot components (server components unless noted; stubs return null until the owner fills them): | | |
| `@/modules/notes/RelatedNotes` `{ entityType, entityId, title? }` | NOTE | PORT, SINK, GOAL, AI |
| `@/modules/watch/ThesisCard` `{ instrumentId }` | GOAL+WATCH | PORT (instrument page) |
| `@/modules/goals/PolicySummaryCard` `{ portfolioId }` | GOAL+WATCH | PORT (portfolio page) |
| `@/modules/portfolio/QuickAddDialog` (client) `{ open, onClose }` | PORT | shell |
| `@/modules/alerts/NotificationBell` (client) | DASH+ALERT | shell |
| `@/modules/<mod>/DashboardCard` for mod ∈ tax, buckets, goals, ai, notes — a compact summary card | each module | DASH |
| Module summaries for the AI snapshot: `@/server/tax` `getTaxSummary(userId, year)`, `@/server/buckets` `getBucketSummaries(userId)`, `@/server/goals` `getGoalSummaries(userId)` + `getDriftReports(userId)`, `@/server/watch` `getHealthReport(userId)` | each module | AI, DASH, REV |

## Definition of done — per module

- Requirements listed for the module work end-to-end in the UI (Thai + English strings), on desktop and on a
  390 px phone, light and dark — verified with `scripts/dev/shot.mjs` screenshots you actually looked at.
- Pure logic in `src/domain/*` with unit tests (≥ 90 % lines); services with integration tests; every
  acceptance criterion from `requirements.md` §13 that touches the module has a test named with its FR id.
- `npx tsc --noEmit` clean for your files, `npx eslint <your paths> --max-warnings 0` clean.
- Rule evaluator implemented (if the module raises action items) and demo seed added.
- Final report: what was built per FR id, anything skipped and why, schema changes, contract changes,
  follow-ups for the lead.
