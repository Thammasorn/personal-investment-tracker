'use server'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { LOCALE_COOKIE, THEME_COOKIE, parseLocale } from '@/i18n'
import { routes } from '@/lib/routes'
import { auth } from '@/server/auth'
import { updateSettings } from '@/server/core/settings'
import { getSessionUser } from '@/server/session'

const YEAR = 60 * 60 * 24 * 365

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() })
  redirect(routes.login())
}

export async function setLocaleAction(locale: string) {
  const value = parseLocale(locale)
  ;(await cookies()).set(LOCALE_COOKIE, value, { path: '/', maxAge: YEAR, sameSite: 'lax' })
  const user = await getSessionUser()
  if (user) await updateSettings(user.id, { locale: value })
}

export async function setThemeAction(mode: 'light' | 'dark' | 'system') {
  ;(await cookies()).set(THEME_COOKIE, mode, { path: '/', maxAge: YEAR, sameSite: 'lax' })
}
