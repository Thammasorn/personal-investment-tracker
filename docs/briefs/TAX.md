# TAX — tax-saving planner (continuation)
Requirements: §0 instruction 5, ACC-04, TAX-01…08, BR-07, §13 TAX-02, D-11. Owns: `src/server/tax/**`, `src/modules/tax/**`,
`src/app/(app)/tax/**`, `src/domain/tax.ts`.
Build on: schema `tax_year_configs`, `tax_fund_rules` (HoldingRule), `tax_profiles` (plan), `fund_peers`; valuation holdings
with `lots[].originDate` + `fundType`; `src/server/market/stats.ts` (`getPerformanceStats`, `findPeerCandidates` — now implemented);
`src/server/core/defaults.ts` `seedTaxYear` (never read `src/domain/defaults.ts` at calculation time).
State: domain + server + module components largely exist; check `/tax/config` page exists (it may be missing) and everything works.
Scope: pure `tax.ts` (brackets, net income, room per type with % / baht / group caps incl. PVD-like other deductions, saving =
tax(now) − tax(after), marginal rate; lots LOCKED/SELLABLE for YEARS_FROM_PURCHASE and AGE_AND_YEARS (needs birthYear);
sell check incl. same-type switch allowed; checklist; rule-based switch signal) with ≥ 90 % unit coverage.
/tax?year=: unverified banner (D-11), BR-07 no-config warning + "create from previous / defaults", summary, room cards,
profile form (ACC-04 with Thai presets + group caps + birth year), annual plan (TAX-03, linked bucket balance), lots table,
fund monitor with peers + user-managed `fund_peers` (TAX-05), year-end checklist (TAX-07).
/tax/config?year= (TAX-01 full editor, add year by copying, "ตรวจสอบแล้ว" toggle; effective immediately).
Contract `src/server/tax/index.ts`: `checkSellWarning` (TAX-08), `getTaxSummary(userId, year)`; slot `@/modules/tax/DashboardCard`.
Rules: TAX_ROOM (Oct–Dec), TAX_CHECKLIST, SWITCH_FUND (TAX-06 with reasons, numbers and cautions).
Tests: unit (hand-computed bracket example, caps, group caps, lots, sell check); integration (TAX-02 acceptance, BR-07,
checkSellWarning, rules create/resolve).
