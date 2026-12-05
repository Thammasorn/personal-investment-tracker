# MKT — market data (finishing run)
Requirements: MKT-01…04, 06, 07; D-05. Owns: `src/server/market/**`, `src/app/api/instruments/**`,
`src/app/(app)/settings/system/**`, `src/domain/performance.ts`, the `--live` branch of `scripts/seed-demo.ts`.
The previous agent reported the module nearly complete: providers (Yahoo chart, Finnomena, mock), contract functions in
`src/server/market/index.ts` + `stats.ts`, the Settings → System page with a working "ดึงราคาตอนนี้" button. It was about
to verify what the refresh runs recorded and to rework `scripts/seed-demo.ts --live` so real history is fetched first and
transactions use real trade-date prices (without `--live` the seed must stay fully offline/deterministic).
Finish: verify job runs/price freshness are correct; complete the `--live` seed rework and run `npm run seed:demo -- --live`,
confirm with `npx tsx --env-file=.env scripts/dev/valuation.ts`; make sure tests exist and pass with NO network access
(fixtures + mock provider: parsers, fund-type/asset-class derivation, performance maths, refreshPrices survives a failing
instrument, ensureInstrument idempotent); screenshots of /settings/system (desktop, --mobile, --dark); lint/typecheck; report.
