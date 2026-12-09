# Portracker — engineering guide

Personal investment planner & tracker (Thai-first, single owner). Product spec: `requirements.md`
(v2.0 — sections 15–16 are the final PO decisions). Plan and module ownership: `docs/PLAN.md`.

## Stack (pinned — do not upgrade)

Next.js 16.4 (App Router, Turbopack) · React 19 · TypeScript 6 (strict, `noUncheckedIndexedAccess`) ·
**MUI 9** + MUI X Charts / Date Pickers · Drizzle ORM 0.45 + postgres.js · PostgreSQL 17 (Docker, port 54331) ·
Better Auth 1.7 · zod 4 · decimal.js · BlockNote 0.55 (notes) · Vitest 4 · Playwright 1.63 · Node 20.

Next 16 differs from older versions: `params` / `searchParams` / `cookies()` / `headers()` are **async**;
docs for this exact version are in `node_modules/next/dist/docs/`. MUI 9: use `slotProps` (no `InputProps`,
`inputProps`, `PaperProps`…), `<Grid size={{ xs: 12, md: 6 }}>` (no `item` / `xs=` props), `Button loading`.

## Commands

```bash
npm run db:up            # start Postgres (already running in dev)
npm run db:push          # sync schema → dev DB (after editing src/db/schema/*)
npm run seed:demo        # demo owner + data  (demo@portracker.local / demo-portracker-2026)
npm run dev              # http://localhost:3210  (ONE shared dev server — see "Working in parallel")
npx tsc --noEmit         # typecheck
npx eslint <paths> --max-warnings 0
npx vitest run --project unit [file]          # pure domain tests
npx vitest run --project integration [file]   # *.int.test.ts against a throw-away Postgres DB
node scripts/dev/shot.mjs /route [--mobile] [--dark] [--full] [--click "sel"]   # screenshot as demo user
npx tsx --env-file=.env scripts/dev/valuation.ts   # print the demo valuation
```

## Layout

```
src/domain/         pure calculation engine — Decimal math, no IO, ≥90% unit coverage (NFR-07)
src/db/schema/      Drizzle tables (auth, core, planning, notes). Enum unions live in src/domain/enums.ts
src/server/core/    shared services: valuation, ledger, snapshots, prices (read), inbox, notify, journal, settings, rules
src/server/<mod>/   module services + `rules.ts` (rule evaluator) + server actions (`actions.ts`, 'use server')
src/modules/<mod>/  module React components + `messages.ts` (i18n dictionary)
src/app/(app)/…     authenticated pages (thin: load data → render module components)
src/app/api/…       route handlers (AI API, cron, files, search)
src/ui/             shared UI kit — use it, do not re-invent (PageHeader, SectionCard, StatCard, Money, Pct,
                    DeltaChip, PastelChip, StatusChip, SeverityChip, EmptyState, KeyValue, FormDialog,
                    useConfirm, NumberField, InstrumentPicker, AiDisclaimer, DataAsOf, PastelIcon, Glyph)
src/theme/          theme + tokens (SOLID, ACCENT, pastel.*, CHART_COLORS, GAIN/LOSS, pastelFor)
src/shell/          app chrome (sidebar, top bar, bottom nav) + nav definition
src/i18n/           tiny typed i18n (defineMessages / useT / getT)
src/lib/            routes.ts (ALL in-app URLs), format.ts (money / % / date formatting)
src/jobs/           daily pipeline + scheduler
tests/helpers/      useTestDb(), factories
scripts/            seed-demo.ts (+ scripts/seed/<module>.ts), dev tools
```

## Rules that matter

1. **Money is Decimal** (`@/domain/money`: `D`, `sum`, `pctOf`, `toDb`, `toNum`). Never do money arithmetic on
   JS floats. DB `numeric` columns arrive as strings → `D(row.amount)`. View DTOs may carry rounded numbers
   for display only. Dates are `'YYYY-MM-DD'` strings in Asia/Bangkok (`@/domain/dates`: `todayBkk`, `addDays`,
   `addMonths`, `diffDays`…). Never `new Date()` for business dates.
2. **Positions are derived, never stored.** Ask `@/server/core/valuation` (`getValuation(userId)` in pages —
   request-memoised; `computeValuation` in jobs/tests). Only `CONFIRMED` transactions count (BR-08). After ANY
   **All ledger writes go through `@/server/core/ledger-write`** (`createTransaction(s)`, `updateTransaction`,
   `deleteTransactions`, `confirmTransaction`, `cancelTransaction`) — it validates, blocks overselling, fills
   USD/THB, writes the journal note and rebuilds snapshots. Never insert into `transactions` directly outside
   tests/seeds. Transaction currency must equal the portfolio currency. Portfolio traffic light (BR-05):
   `getPortfolioStatuses` in `@/server/core/status`.
3. **No hard-coded tax / product rules** — read `tax_year_configs` / `tax_fund_rules` / settings thresholds
   (`getSettings(userId).resolvedThresholds`). Defaults live in `src/domain/defaults.ts` and are only seeds.
4. **The app never places orders** (BR-08). "Accept" on a recommendation creates `PENDING_CONFIRM` draft
   transactions that the user confirms after acting at the broker.
5. **Action Inbox**: anything that needs the user's attention is an action item — `upsertAction` /
   `resolveActions` from `@/server/core/inbox`, called from your module's `src/server/<mod>/rules.ts`
   `evaluate(ctx)`. Idempotent `dedupeKey` (e.g. `drift:<portfolioId>`), Thai title/body written for a busy
   non-expert: say what happened, why it matters, what to do. Set `ref.href` to the page that resolves it.
6. **Server actions** use `action(schema, handler)` from `@/server/action` and return
   `ActionResult<T>` (`{ok:true,data}|{ok:false,error}`); throw `AppError` for expected failures; call
   `revalidatePath` for affected routes. Always scope queries by `userId` from the session
   (`requireUser()` in pages, `ctx.userId` in actions).
7. **i18n**: every user-visible string goes through a module dictionary (`defineMessages({ th, en })`,
   `useT` on the client, `await getT` on the server). Thai is the default and the primary voice: plain,
   friendly, no jargon without a short explanation. Keep tickers/English terms users know (ETF, RMF, DCA).
8. **Links**: only through `routes.*` in `@/lib/routes`.
9. **Privacy mode** (DASH-08): render amounts with `<Money>` (auto-masks); add `data-private` to charts or
   any other element that reveals amounts. Percentages are not private.
10. **AI output** screens must show `<AiDisclaimer />` (AI-08). Price-dependent screens show `<DataAsOf />` (MKT-07).
11. **Tests cite requirement IDs** in their names (`it('GOAL-05: …')`). Domain logic → unit tests in
    `src/domain/__tests__/*.test.ts`; services → `*.int.test.ts` using `useTestDb()` + `tests/helpers/factories`.
12. Do not edit `requirements.md`. Do not add dependencies without a strong reason (say so in your report).

## UI style — "ink + lime": neutral canvas, borderless rounded cards, pill controls

- Page = `<PageHeader>` + a responsive `<Grid container spacing={2}>` of `<SectionCard>` / `<StatCard>`.
  Generous whitespace, one idea per card, a clear headline number, short helper text under it.
- Cards are borderless blocks (24 px radius) on the grey canvas; a card inside another surface turns into a
  tinted inset automatically (theme) — do not add borders or shadows to cards. At most one
  `<SectionCard inverted>` (dark feature card) per page, for the thing that needs attention.
- Action colour: `SOLID` (`--pt-solid`: ink on light, lime on dark) for primary buttons, selected tabs /
  segments / nav; `ACCENT` (lime fill) for the one highlight of a screen (quick-add, FAB, logo). The default
  tone of the kit is `accent`; `pastel.accent.fg` is the accent as readable text.
- Colours come from the theme / tokens — never raw hex in components. `pastel.*` (lavender, mint, peach,
  butter, pink, sky, coral, lilac, grey) is for categories and status only, not for "selected" or brand.
  Gains green (`GAIN`), losses red (`LOSS`) — use `<Money colored>` / `<Pct>` / `<DeltaChip>`. Status:
  `<StatusChip>` (GREEN/YELLOW/RED), `<SeverityChip>`.
- Controls are pills: `<Tabs>` render as pill rows (no underline — do not add a `borderBottom`), buttons and
  chips are fully rounded, icon tiles are circles (`<PastelIcon>`).
- Icons are flat outlined Material icons (`@mui/icons-material/*Outlined`) — never filled / rounded variants
  and never emoji in the UI. Icon values kept as data (kind maps, templates, the `icon` column of goals /
  buckets / note pages) stay emoji **keys** and are drawn by `<Glyph icon={key} />` from `@/ui/Glyph` (add new
  keys to its table); `<PastelIcon>`, `<EmptyState icon>`, `<StatCard icon>`, `<PastelChip>` and card / page
  titles resolve keys by themselves, `iconize(text)` does it for a string. No decorative emoji in messages.
- Numbers: tabular (`className="tnum"`), always with a unit/label, right-aligned in tables.
- Charts: `@mui/x-charts` with `CHART_COLORS` (slot 0 is the accent — use it for the main series), height
  220–300, minimal axes, area fills at ~15 % opacity, wrapped in `data-private` when they show amounts.
- **Mobile first (390 px) and desktop (≥1200 px) must both look right**: tables become stacked cards or
  scroll horizontally inside their card; dialogs use `<FormDialog>` (full-screen on phones); primary actions
  reachable with a thumb. Check both with `scripts/dev/shot.mjs` (`--mobile`) and also `--dark`.
- Empty states use `<EmptyState>` with an emoji, one sentence, and a call-to-action button.
- Feedback: `toast.success / toast.error` from `sonner`; destructive actions go through `useConfirm()`.

## Working in parallel (multi-agent)

- You own only the paths listed for your module in `docs/PLAN.md`. Cross-module access goes through the
  exported contracts (`@/server/<mod>` index files, slot components). Files marked `STUB` belong to their
  module owner, who replaces the body but keeps the exported names/signatures.
- **Schema**: prefer the existing tables/`jsonb` columns. If you truly need a new column/table, add it to
  the schema file, run `npm run db:push`, and list the change in your final report. Never rename/drop.
- **Do not run `next build` and do not start your own `next dev`** — one shared dev server runs on :3210
  with HMR. If it is down, run `scripts/dev/ensure-dev.sh` (lock-protected). Other agents' in-progress work
  may break unrelated routes; only fix errors in your own files. Never kill the server.
- zod 4 gotcha: a key whose schema ends in `.transform()` becomes required — put `.optional()` last or
  normalise after parsing.
- `npx tsc --noEmit` may show errors in files you do not own — ignore those, fix yours.
- Do not `git commit`, `git stash`, `git checkout` or reset — the lead commits.
- Seed data for your module: `scripts/seed/<module>.ts` exporting `seed(ctx: SeedContext)` (see
  `scripts/seed-demo.ts`); it is picked up automatically. Keep it idempotent.
