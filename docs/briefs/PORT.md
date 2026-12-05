# PORT — portfolios & transactions (continuation)
Requirements: PORT-01…08, RPT-04 (export), §5 flows, BR-01/02/08, D-09, D-13, D-14. Owns: `src/server/portfolio/**`,
`src/modules/portfolio/**`, `src/app/(app)/portfolios/**`, `src/app/(app)/instruments/**`, `src/app/(app)/transactions/**`,
`src/app/api/export/**`, `src/domain/csv.ts`.
Build on: `src/server/core/valuation.ts` (`getValuation`), `src/server/core/ledger-write.ts` (ALL writes),
`src/server/core/status.ts`, `src/server/core/snapshots.ts`, `src/server/market` (`searchInstruments`, `ensureInstrument`,
`quoteOn`), `src/server/tax` `checkSellWarning`, `src/ui/*` (InstrumentPicker, FormDialog, Money, LinkButton…).
Scope (check what exists, finish the rest):
1. /portfolios list: cards (type chip, institution, value, unrealized, latest move/MTD/YTD, StatusChip, sparkline), totals,
   create/edit/archive dialog (last-4 only — SET-02, trackCash default per D-09, goal link, benchmark). Empty state.
2. /portfolios/[id]: stats, value chart with range toggle, allocation donut, holdings table (PORT-04/05 incl. USD+THB and
   price vs FX effect), cash line, tabs Holdings/Transactions/Dividends, snapshot-update dialog (PORT-08 → ADJUSTMENT
   rows, source SNAPSHOT), link to strategy, slots `@/modules/goals/PolicySummaryCard` and `@/modules/notes/RelatedNotes` (PORTFOLIO).
3. /instruments/[id]: price chart with buy/sell markers, positions across portfolios, open lots, dividends, yield on cost,
   manual price entry when `manualPrice`; slots `@/modules/watch/ThesisCard`, `RelatedNotes` (INSTRUMENT).
4. /transactions: filters, add/edit/delete form adapting to all 13 types with price/FX prefill, journal reason+mood,
   "รอยืนยัน" section with Confirm (editable) / Cancel (BR-08), fund switch → linked SWITCH_OUT+SWITCH_IN, TAX-08 warning step.
5. /transactions/import (PORT-06): template download, upload, column mapping with auto-detect + saved mappings per broker,
   per-row validation preview, batch import with `import_batches`, undo import. Pure parsing in `src/domain/csv.ts` (unit tests).
6. `QuickAddDialog` (PORT-07, ≤ 3 taps on phone). 7. `GET /api/export?format=json|csv` (CSV round-trips through import).
8. `src/server/portfolio/rules.ts`: PENDING_TRANSACTION (> 3 days), DATA_STALE. 9. Tests (csv unit; import incl. round-trip
   and row errors; snapshot adjustments; export shape).
The previous agent stopped at "chart components and portfolio list / form"; `/portfolios/[id]` exists, `/instruments/[id]`
and `/transactions/import` did not yet.
