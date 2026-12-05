/**
 * Per-file test database. Usage in an `*.int.test.ts`:
 *
 *   import { useTestDb } from '../../tests/helpers/db'   // or a relative path that fits
 *   const t = useTestDb()
 *   it('…', async () => { const user = await t.user(); … })
 *
 * `useTestDb` clones the run's template DB in beforeAll, points the app-wide `db` singleton
 * at it (so services imported normally just work), and drops it in afterAll.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, inject } from 'vitest'
import { createDb, db, setDbForTests, schema } from '@/db'

export function useTestDb() {
  let handle: ReturnType<typeof createDb> | undefined
  let name = ''
  const adminUrl = inject('adminUrl')
  const template = inject('templateDb')

  beforeAll(async () => {
    name = `pt_${template.slice(7)}_${randomBytes(4).toString('hex')}`
    const admin = postgres(adminUrl, { max: 1, onnotice: () => {} })
    await admin.unsafe(`CREATE DATABASE ${name} TEMPLATE ${template}`)
    await admin.end()
    const url = adminUrl.replace(/\/[^/]+$/, `/${name}`)
    process.env.DATABASE_URL = url
    handle = createDb(url, { max: 4 })
    setDbForTests(handle)
  })

  afterAll(async () => {
    await handle?.client.end()
    setDbForTests(undefined)
    const admin = postgres(adminUrl, { max: 1, onnotice: () => {} })
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
    await admin.end()
  })

  return {
    get db() {
      return db
    },
    /** Inserts a user (+ default settings row) and returns its id. */
    async user(overrides: Partial<typeof schema.user.$inferInsert> = {}) {
      const id = overrides.id ?? `u_${randomUUID()}`
      await db.insert(schema.user).values({
        id,
        name: 'Test User',
        email: `${id}@example.com`,
        ...overrides,
      })
      await db.insert(schema.userSettings).values({ userId: id })
      return id
    },
  }
}
