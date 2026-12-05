/**
 * Better Auth — email + password, single owner (D-03): sign-up only works while the user
 * table is empty. No 'server-only' here: tsx scripts and tests import this module.
 */
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError } from 'better-auth/api'
import { nextCookies } from 'better-auth/next-js'
import { count } from 'drizzle-orm'
import { db } from '@/db'
import { account, session, user, verification } from '@/db/schema'
import { seedUserDefaults } from './core/defaults'

const appUrl = process.env.BETTER_AUTH_URL ?? 'http://localhost:3210'

export const auth = betterAuth({
  appName: 'Portracker',
  baseURL: appUrl,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [appUrl, ...(process.env.TRUSTED_ORIGINS?.split(',').map((s) => s.trim()) ?? [])].filter(Boolean),
  database: drizzleAdapter(db, { provider: 'pg', schema: { user, session, account, verification } }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // D-17: 30 days
    updateAge: 60 * 60 * 24,
  },
  databaseHooks: {
    user: {
      create: {
        before: async () => {
          const [row] = await db.select({ n: count() }).from(user)
          if ((row?.n ?? 0) > 0) {
            throw new APIError('FORBIDDEN', { message: 'ระบบนี้มีเจ้าของแล้ว — ปิดรับสมัครผู้ใช้ใหม่' })
          }
        },
        after: async (created) => {
          await seedUserDefaults(created.id)
        },
      },
    },
  },
  plugins: [nextCookies()], // must stay last
})
