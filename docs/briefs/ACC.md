# ACC + SET + PWA (finishing run)
Requirements: ACC-01, 03, 05; SET-02…04; RPT-04 UI entry; NFR-02, NFR-05; D-02, D-03, D-12, D-13, D-17.
Owns: `src/server/settings/**`, `src/modules/settings/**`, `src/app/(app)/settings/**` except `settings/tokens` and
`settings/system`, `src/app/(app)/onboarding/**`, `src/app/manifest.ts`, `src/app/offline/**`, `public/**`, `scripts/dev/make-icons.mjs`.
Expected scope (check each exists and works): settings hub with link cards (incl. tokens, system, tax config, alerts);
/settings/profile (name, language, theme, display currency fixed THB, WAVG/FIFO → `rebuildSnapshots`, birth year);
/settings/risk (~10-question Thai quiz, pure scoring fn with unit test, history, retake); /settings/thresholds;
/settings/security (change password, sign out everywhere, what we never store); /settings/data (export links to
`/api/export?format=json|csv`, delete account with typed-email confirmation removing all rows + uploads);
/settings/about (install on iPhone, disclaimer §8); /onboarding (skippable steps, sets `onboardingDone`);
PWA: manifest, icons (192/512/maskable/apple-touch/favicon), `public/sw.js` (offline read cache, `/offline` page, never cache
auth/non-GET, versioned caches, clear on sign-out; push payload `{title, body, href, tag}` → showNotification, click opens href),
`ServiceWorkerRegister` (prod only, or dev when `localStorage.ptSw==='1'`; offline banner), `InstallHint` component.
The previous agent had just fixed a hydration issue and was about to take screenshots. Finish: screenshots
(desktop, --mobile, --dark) and fix what looks wrong; remaining tests (risk scoring unit; settings updates + account deletion
integration; manifest/sw served check); lint/typecheck; report (say where `InstallHint` should be mounted).
