# REV + RPT — reviews, journal and reports (new module, wave 2)
This is a NEW module (no previous agent). Requirements: REV-01, 02, 04, RPT-01…03 (PDF via print stylesheet — §16),
NOTE-14, §5 Flow D, §15 D-16. Owns: `src/server/review/**`, `src/server/reports/**`, `src/modules/review/**`,
`src/modules/reports/**`, `src/app/(app)/review/**`, `src/app/(app)/reports/**`, `src/domain/returns.ts`.
Build on: `@/server/core/valuation`, `@/server/core/snapshots` (getSnapshotSeries) + `@/domain/snapshots`, `@/server/core/ledger`
(loadLedger — flows / dividends), `@/server/core/inbox`, `@/server/core/journal`, `@/server/core/prices` (benchmark series of
the portfolio `benchmarkSymbol` instrument), module summaries (`@/server/goals`, `@/server/watch`, `@/server/tax`,
`@/server/buckets`, `@/server/ai` if present), `@/server/notes` (createNotePage, ensureSystemFolder), schema `review_sessions`,
`journal_entries`.
Deliverables
1. `src/domain/returns.ts` (≥ 90 % unit coverage): TWR over a period from snapshot index, MWR / XIRR (Newton + bisection
   fallback) from dated flows + ending value, annualisation, benchmark-relative return, dividend aggregation by month / year /
   holding, yield on cost.
2. Reports hub `/reports` + `/reports/performance` (RPT-01: TWR and XIRR per portfolio and total for YTD / 1Y / since
   inception, chart vs benchmark rebased to 100), `/reports/dividends` (RPT-02: monthly bars, per holding table, withholding tax,
   yield on cost, year switcher), `/reports/tax?year=` (RPT-03: purchases per tax-fund type, estimated saving from
   `getTaxSummary`, lots — printable: `@media print` layout + "พิมพ์ / บันทึก PDF" button).
3. Review `/review` hub: status of this week's / month's review (done / due), streak-free history list, links.
   `/review/weekly` (REV-01, 5-minute wizard): week result → clear the Action Inbox inline (decide items) → AI weekly summary
   (latest report if any) → note → finish. `/review/monthly` (REV-02, 15-minute wizard): goal progress → drift / rebalance →
   hygiene (WATCH-03 flags, keep / add / trim decisions per flagged holding → journal) → tax funds (TAX-05 summary) → buckets plan →
   "ปรับ IPS?" link → finish. Progress saved in `review_sessions.state` (resume later); on finish create a REVIEW note page
   (NOTE-14) under a "ทบทวน" system folder with the summary and decisions, store `notePageId`.
4. Journal `/review/journal` (REV-04): timeline of journal entries with filters (kind, mood, instrument), add entry, delete,
   "ขยายเป็นโน้ต" → JOURNAL note page linked to the instrument / portfolio (store `journal_entries.notePageId`).
5. Rules `src/server/review/rules.ts`: REVIEW_DUE (weekly review not done by Sunday evening; monthly not done by the 3rd).
6. Slot-free; but export `getReviewStatus(userId)` from `src/server/review/index.ts` for the dashboard.
Tests: unit for returns maths (XIRR known answers, TWR with flows, edge cases); integration for wizard state save/resume,
finish → note page, journal → note, REVIEW_DUE rule.
