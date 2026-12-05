/**
 * End-to-end tests against the ONE shared dev server (no webServer here — never start another).
 *
 *   npm run test:e2e                                   both projects (desktop + mobile)
 *   npx playwright test --project desktop e2e/smoke.spec.ts
 *   APP_URL=http://host:3210 npm run test:e2e
 *
 * Needs `npm run seed:demo`. Specs mutate the shared demo data and undo what they did, so they
 * run serially (one worker). Output and the HTML report go to the gitignored `.shots/e2e/`.
 */
import { defineConfig, devices } from '@playwright/test'
import { APP_URL, STORAGE_STATE } from './e2e/support/env'

export default defineConfig({
  testDir: 'e2e',
  outputDir: '.shots/e2e/test-results',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  // the dev server compiles routes on first hit — be patient
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { outputFolder: '.shots/e2e/report', open: 'never' }]],
  use: {
    baseURL: APP_URL,
    storageState: STORAGE_STATE,
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
    actionTimeout: 20_000,
    navigationTimeout: 90_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } },
    },
    {
      name: 'mobile',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
})
