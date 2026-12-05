import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

export type Db = ReturnType<typeof createDb>['db']
/** A transaction handle or the root db — services accept either. */
export type DbOrTx = Db | Parameters<Parameters<Db['transaction']>[0]>[0]

export function createDb(url: string, opts: { max?: number } = {}) {
  const client = postgres(url, { max: opts.max ?? 10, onnotice: () => {} })
  const db = drizzle(client, { schema, casing: undefined })
  return { db, client }
}

const globalForDb = globalThis as unknown as { __portrackerDb?: ReturnType<typeof createDb> }

function getRoot() {
  if (!globalForDb.__portrackerDb) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL is not set')
    globalForDb.__portrackerDb = createDb(url)
  }
  return globalForDb.__portrackerDb
}

/**
 * Lazy singleton. Tests swap the connection with `setDbForTests` so every service that
 * imports `db` transparently talks to the per-file test database.
 */
export const db: Db = new Proxy({} as Db, {
  get(_t, prop, receiver) {
    return Reflect.get(getRoot().db as object, prop, receiver)
  },
})

export function setDbForTests(instance: ReturnType<typeof createDb> | undefined) {
  globalForDb.__portrackerDb = instance
}

export { schema }
