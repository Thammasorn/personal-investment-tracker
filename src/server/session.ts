import { count } from 'drizzle-orm'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { db } from '@/db'
import { user } from '@/db/schema'
import { routes } from '@/lib/routes'
import { auth } from './auth'

export type SessionUser = { id: string; name: string; email: string }

/** Current user or null — memoised per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const s = await auth.api.getSession({ headers: await headers() })
  if (!s) return null
  return { id: s.user.id, name: s.user.name, email: s.user.email }
})

/** For pages / layouts: redirects to /login (or /setup when no owner exists yet). */
export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser()
  if (u) return u
  redirect((await hasOwner()) ? routes.login() : routes.setup())
}

export async function hasOwner(): Promise<boolean> {
  const [row] = await db.select({ n: count() }).from(user)
  return (row?.n ?? 0) > 0
}
