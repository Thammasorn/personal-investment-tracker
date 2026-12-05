# GOAL + WATCH (continuation)
Requirements: GOAL-01…06, WATCH-01…05, ALERT-05, §5 Flow D, BR-03/04/05, §13 GOAL-05, D-10, D-15, NOTE-07.
Owns: `src/server/goals/**`, `src/server/watch/**`, `src/modules/goals/**`, `src/modules/watch/**`, `src/app/(app)/goals/**`,
`src/app/(app)/strategy/**`, `src/app/(app)/watch/**`, `src/domain/{drift,goals,health}.ts`.
State: domain files and server services largely exist (the agent stopped at "adding my routes, then the drift service");
`src/modules/watch/` is still only a stub; `/strategy/[portfolioId]` and `/goals/[id]` pages are missing; `/goals`, `/watch` exist.
Scope: pure domain with ≥ 90 % unit coverage (drift + rebalance plan with dcaFirst — §13: target 30 % ±5 %, actual 36 % →
plan back to 30 %; goal progress/projection/required monthly; D-15 health score with itemised deductions + WATCH-03 hygiene).
Pages: /goals + /goals/[id] (progress ring, projection chart, link/unlink portfolios & buckets, CRUD, assumptions);
/strategy/[portfolioId] (IPS form, templates GOAL-04, version history with reason GOAL-06, live drift table + rebalance plan);
/watch tabs: health (WATCH-02), hygiene (WATCH-03), thesis (WATCH-01 incl. "ทบทวนแล้ว"), watchlist (WATCH-05), concentration (WATCH-04 light).
Slots (keep default export + props): `@/modules/watch/ThesisCard` {instrumentId} (incl. "เขียน thesis ฉบับเต็ม" → THESIS note
via `@/server/notes` createNotePage + `theses.notePageId`), `@/modules/goals/PolicySummaryCard` {portfolioId},
`@/modules/goals/DashboardCard` {userId}. Exports: `@/server/goals` getGoalSummaries, getDriftReports; `@/server/watch` getHealthReport.
Rules: REBALANCE, DRAWDOWN (CRITICAL), DCA_DUE, HYGIENE (monthly), THESIS_REVIEW, WATCHLIST_HIT — idempotent + resolveActions.
ALERT-05: saving an IPS syncs `alert_rules` with origin IPS_DEFAULT (DRIFT_BAND, DRAWDOWN_PCT).
Tests: domain unit tests; integration for rules (GOAL-05 acceptance appears + disappears), IPS versioning, ALERT-05 sync.
