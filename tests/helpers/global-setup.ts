/**
 * Integration-test bootstrap: builds one throw-away TEMPLATE database per vitest run by
 * pushing the current Drizzle schema, then every test file clones it (see ./db.ts).
 * Unique names per run → several agents / terminals can run tests at the same time.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import postgres from 'postgres'
import type { TestProject } from 'vitest/node'

const ADMIN_URL =
  process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://portracker:portracker@127.0.0.1:54331/postgres'

export default async function setup(project: TestProject) {
  const name = `pt_tpl_${randomBytes(5).toString('hex')}`
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} })
  await admin.unsafe(`CREATE DATABASE ${name}`)
  const url = ADMIN_URL.replace(/\/[^/]+$/, `/${name}`)
  execFileSync('npx', ['drizzle-kit', 'push', '--force'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  })
  project.provide('templateDb', name)
  project.provide('adminUrl', ADMIN_URL)

  return async () => {
    // drop the template and any clones a crashed test left behind
    const rows = await admin<{ datname: string }[]>`
      SELECT datname FROM pg_database WHERE datname = ${name} OR datname LIKE ${`pt_${name.slice(7)}_%`}`
    for (const r of rows) await admin.unsafe(`DROP DATABASE IF EXISTS ${r.datname} WITH (FORCE)`)
    await admin.end()
  }
}

declare module 'vitest' {
  export interface ProvidedContext {
    templateDb: string
    adminUrl: string
  }
}
