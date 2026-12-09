/** Debug: `npx tsx --env-file=.env scripts/dev/seed-goal-review.ts` posts the GOAL-10 demo review for the demo user only (no full re-seed). */
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { portfolios, user } from '@/db/schema'
import { todayBkk } from '@/domain/dates'
import { seedGoalReview } from '../seed/ai-goal-review'

async function main() {
  const [u] = await db.select().from(user).where(eq(user.email, process.argv[2] ?? 'demo@portracker.local'))
  if (!u) throw new Error('user not found')
  const [us] = await db.select({ id: portfolios.id }).from(portfolios).where(and(eq(portfolios.userId, u.id), eq(portfolios.type, 'US_STOCK')))
  await seedGoalReview({
    userId: u.id,
    today: todayBkk(),
    portfolioId: () => us?.id ?? '',
    instrumentId: () => '',
    price: () => 0,
    fx: () => 0,
  })
  console.log('done')
  process.exit(0)
}
main()
