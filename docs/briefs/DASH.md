# DASH + ALERT (continuation)
User: busy 31-year-old, opens the iPhone app for 1–2 minutes a day. Requirements: DASH-01…06, 08, ALERT-01…06, §5 Flow A,
BR-05, §13 DASH-01, D-08, D-17. Owns: `src/modules/dashboard/**`, `src/server/dashboard/**`, `src/app/(app)/page.tsx`,
`src/app/(app)/inbox/**`, `src/server/alerts/**`, `src/modules/alerts/**`, `src/app/(app)/alerts/**`, `src/app/api/push/**`, `scripts/gen-vapid.mjs`.
State: dashboard, inbox, alerts server + most UI exist; the previous agent stopped at "notifications tab, the tabs container
and the page" (i.e. `/alerts` page assembly). Verify everything, then finish.
Scope: dashboard `/` (greeting + DataAsOf + stale chip; hero total with day-or-lastMove/MTD/YTD + chart; "สิ่งที่ต้องทำวันนี้"
with empty state "วันนี้ไม่มีอะไรต้องทำ ✅"; portfolio cards with StatusChip + reason; top movers; upcoming 14 days; allocation
donut asset class / market / currency; slot cards `@/modules/{tax,buckets,goals,ai,notes}/DashboardCard`; redirect to
/onboarding when `onboardingDone` is false; friendly empty state). Mount `InstallHint` from `@/modules/settings/InstallHint`
if it exists. Inbox `/inbox` (tabs, `?action=` deep-link detail drawer/sheet, payload rendering, รับ/ปฏิเสธ/เลื่อน + reason/mood,
AI items call `onAcceptAiAction` then point to pending drafts). Alerts: `dispatchNotification` (prefs, CRITICAL immediate,
digest, quiet hours, cap; never throws), web push (VAPID, subscribe API, payload `{title, body, href, tag}`, degrade without keys),
`runDigestIfDue` (once per day, push + optional SMTP email), `rules.ts` (price/daily change/drawdown/XD with re-arm),
`/alerts` tabs (notifications, rules CRUD + IPS_DEFAULT read-only toggles, channels & times + iPhone push instructions),
`NotificationBell`. Tests: dispatch decisions, digest idempotency, rules fire/re-arm, inbox decide flow, pure helpers.
Screenshot `/` and `/inbox` desktop, --mobile, --dark and privacy mode (`--click "[data-testid=privacy-toggle]"`).
