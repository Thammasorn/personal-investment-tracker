# SINK — sinking-fund optimizer "เงินพักรอจ่าย" (continuation)
Pain: 18,000 THB/month for year-end tax funds and 3,000 THB/month for insurance sit idle until paid; earn something without
risking a shortfall. Requirements: SINK-01…08, §5 Flow B, BR-06, §13 SINK-03/BR-06, D-09.
Owns: `src/server/buckets/**`, `src/modules/buckets/**`, `src/app/(app)/buckets/**`, `src/domain/sinking.ts`.
Build on: bucket = SINKING_FUND portfolio with trackCash (balance = its PortfolioView); `ledger-write` for DEPOSIT/WITHDRAW/BUY;
`VOLATILE_ASSET_CLASSES`, `DEFAULT_LADDER`; settings riskLevel; `dividend_events`.
State: domain, server and many components exist; `/buckets` and `/buckets/[id]` pages exist. Verify, then finish gaps.
Scope: pure `sinking.ts` (schedule expected vs actual + projection SINK-02; ladder rung + safe/volatile + cap SINK-03; yield
plan with expected return and worst case SINK-04; glide-down amount SINK-06; yearly summary vs baseline SINK-07; cycle
roll-over) ≥ 90 % covered. /buckets cards + create (auto-creates portfolio + ladder)/edit/archive. /buckets/[id]: timeline
chart, where the money is, placement plan, glide-down card, ladder editor, monthly-confirm flow (Flow B → DEPOSIT → suggestion),
"จ่ายแล้ว" flow (WITHDRAW + roll over), insurance policies + tax-year + goal links (SINK-08), dividend capture calendar
(SINK-05, informational), yearly summary, `RelatedNotes` (BUCKET). Exports `getBucketSummaries(userId)`; slot `@/modules/buckets/DashboardCard`.
Rules: BUCKET_CONTRIBUTION, BUCKET_SHORTFALL, GLIDE_DOWN (CRITICAL in last rung), BUCKET_DUE, BUCKET_PLACEMENT (never volatile
inside the minimum rung). Tests: domain unit; integration (creation, monthly confirm, §13 acceptance: no volatile suggestion at
2 months + glide-down raised then resolved after selling, roll-over). Demo: bucket "ลดหย่อนปลายปี" is due ~20 Dec with a stock → glide-down must fire.
