/** Shared constants of the e2e suite (also read by `playwright.config.ts`). */
export const APP_URL = (process.env.APP_URL ?? 'http://localhost:3210').replace(/\/$/, '')
export const DEMO_EMAIL = process.env.DEMO_EMAIL ?? 'demo@portracker.local'
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-portracker-2026'
/** signed-in demo session written by the global setup (under the gitignored `.shots/`) */
export const STORAGE_STATE = '.shots/e2e/auth.json'
