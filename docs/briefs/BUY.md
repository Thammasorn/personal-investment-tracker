# BUY — conditional buy plans "แผนซื้อ" (new feature on the WATCH module)
Requirements: `requirements.md` §4.6.1 WATCH-07…16 + BR-W1…W4, AI-14, D-18; existing WATCH-05, BR-06, BR-08.
Owns: `src/domain/buy-conditions.ts` (+ tests), `src/server/watch/{watchlist.ts,buy-plans.ts,ai-contract.ts,rules.ts (watch-list part)}`,
`src/modules/watch/{WatchlistTab.tsx,BuyPlan*.tsx,AddToBuyPlanButton.tsx,BuyPlanCard.tsx,DashboardCard.tsx}`, watch `messages.ts`
(additive keys), `scripts/seed/watch.ts`; you may mount `@/modules/watch/DashboardCard` in `src/app/(app)/page.tsx` (DASH is finished,
small additive edit only). The GOAL+WATCH agent finished the rest of /watch — do not restyle other tabs.
Schema is DONE by the lead (do not change it): `watchlist_items` (status, matchMode, portfolioId, plannedAmount/Units, expiresAt,
cooldownDays, tranches, notePageId, readyAt, boughtAt, lastEvaluatedAt; legacy `targetBuyPrice`) and `watchlist_conditions`
(type in `BUY_CONDITION_TYPES`, params, state, currentValue, distancePct, note, sources, aiReportId) in `src/db/schema/core.ts`.
Contracts already referenced by others (keep signatures, implement bodies): `src/server/watch/ai-contract.ts`
(`getWatchlistForAi`, `applyAiWatchlistSignals` — the AI agent calls them), `@/modules/watch/BuyPlanCard` {instrumentId}
(PORT renders it on the instrument page), `@/modules/watch/AddToBuyPlanButton` {instrumentId?, notePageId?, size?} (NOTE renders it
on IDEA pages; also use it on the watch-list tab).

Deliverables
1. Pure `src/domain/buy-conditions.ts` (≥ 90 % unit coverage): SMA, Wilder RSI(14), 52-week high / since-added high, change over N
   days, trailing-12-month dividend yield (BR-W3), XD within N days, date condition; `evaluateCondition` → {state, currentValue,
   distancePct}; `evaluatePlan` (ALL / ANY with BR-W1 UNKNOWN handling, tranche readiness, "ใกล้ถึง" when every computable
   condition is within 3 %); plain-language sentence for each condition in Thai and English (WATCH-08).
2. Services: CRUD for plans + conditions (zod), templates (WATCH-16), MANUAL tick, legacy migration (a row with `targetBuyPrice`
   and no conditions behaves as PRICE_AT_OR_BELOW and is converted on first edit), daily evaluation storing condition state.
3. Rules (WATCH-13/14) in `src/server/watch/rules.ts` (replace the old single-price WATCHLIST_HIT logic): READY → action item
   WATCHLIST_HIT (NORMAL) with payload {conditions met, est. units at last price, amount, portfolio, warnings: IPS maxHoldings
   reached, sector / single-name weight over the concentration threshold, insufficient cash in a trackCash portfolio, bucket
   portfolio inside a no-volatile rung (BR-06)}; `ref.href` → the watch-list tab with the plan open; respect cooldown; condition gone
   → `resolveActions` + back to WATCHING; expired → EXPIRED (BR-W4); a CONFIRMED BUY of the instrument in the target portfolio after
   `readyAt` → BOUGHT (or mark the tranche bought). Accepting the action must create a PENDING_CONFIRM BUY draft (BR-08): the inbox
   only calls `onAcceptAiAction` for source 'AI', so add a small generic hook — export `onAcceptRuleAction(userId, item)` from
   `src/server/watch/buy-plans.ts` and tell the lead in the report exactly where the inbox should call it (do not edit the inbox).
4. UI: the Watchlist tab becomes "แผนซื้อ": cards (symbol, price + DataAsOf, status chip, READY / ใกล้ถึง highlight, condition
   checklist ✓/✗/? with current value and a distance bar, planned amount + portfolio, tranches progress, expiry, link to the IDEA
   note); editor dialog (FormDialog) with instrument picker, reason, portfolio, amount or units, ALL/ANY, condition builder (type
   select → params form, live sentence preview, template chips with one-line explanations of RSI / SMA / yield in plain Thai),
   tranches editor, expiry, cooldown; "สร้างโน้ตไอเดีย" (createNotePage type IDEA, linked to the instrument, stores notePageId);
   MANUAL tick. Implement `BuyPlanCard`, `AddToBuyPlanButton`, and a compact `@/modules/watch/DashboardCard` {userId}
   (READY count + top "ใกล้ถึง" plans; null when no plans) mounted on the dashboard.
5. `ai-contract.ts`: real implementations (AI_CHECK results older than 10 days → UNKNOWN).
6. Seed `scripts/seed/watch.ts`: plans for AVGO (ALL: drop ≥ 10 % from 52W high + RSI < 40 + AI_CHECK "P/E ต่ำกว่า 35"),
   BDMS (ANY: dividend yield ≥ 3 % / price ≤ some level; tranches 50/50) and one READY plan so the inbox shows a WATCHLIST_HIT
   (pick thresholds from the current stored prices so it is READY today). Idempotent; the base seed already inserts AVGO / BDMS
   watch-list rows.
Tests: unit for indicators and evaluation (known RSI / SMA values, ALL/ANY/UNKNOWN, tranches, near-trigger); integration for
plan CRUD, rule READY → action → condition gone → expired, BOUGHT detection, accept → PENDING_CONFIRM draft, AI signal
application + staleness.
