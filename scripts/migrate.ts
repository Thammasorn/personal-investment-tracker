/**
 * `npm run db:migrate` — applies the SQL migrations in ./drizzle (production / docker `migrate` service).
 * Waits up to 60 s for the database. Development keeps using `npm run db:push`.
 * After changing src/db/schema/*: `npm run db:generate` to add a migration, then commit it.
 */
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set')
  const client = postgres(url, { max: 1, onnotice: () => {} })
  for (let i = 0; ; i++) {
    try {
      await client`select 1`
      break
    } catch (err) {
      if (i >= 30) throw err
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
  await migrate(drizzle(client), { migrationsFolder: './drizzle' })
  await client.end()
  console.log('migrations applied')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
