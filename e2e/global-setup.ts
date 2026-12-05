/**
 * Signs the demo owner in once (Better Auth `POST /api/auth/sign-in/email`, with an `origin`
 * header for its CSRF check) and saves the session cookies as the suite's storageState.
 * Needs the shared dev server and `npm run seed:demo`.
 */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { request, type FullConfig } from '@playwright/test'
import { APP_URL, DEMO_EMAIL, DEMO_PASSWORD, STORAGE_STATE } from './support/env'

export default async function globalSetup(_config: FullConfig): Promise<void> {
  mkdirSync(dirname(STORAGE_STATE), { recursive: true })
  const ctx = await request.newContext({ baseURL: APP_URL })
  try {
    const res = await ctx.post('/api/auth/sign-in/email', {
      headers: { origin: APP_URL },
      data: { email: DEMO_EMAIL, password: DEMO_PASSWORD },
      timeout: 60_000,
    })
    if (!res.ok()) {
      throw new Error(`demo login failed (${res.status()}) at ${APP_URL} — is the dev server up and \`npm run seed:demo\` done?\n${await res.text()}`)
    }
    await ctx.storageState({ path: STORAGE_STATE })
  } finally {
    await ctx.dispose()
  }
}
