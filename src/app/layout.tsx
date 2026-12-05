import type { Metadata, Viewport } from 'next'
import { IBM_Plex_Sans_Thai } from 'next/font/google'
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import { LOCALE_COOKIE, THEME_COOKIE, parseLocale } from '@/i18n'
import { Providers, type ThemeMode } from '@/shell/Providers'
import './globals.css'

const plexThai = IBM_Plex_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex-thai',
  display: 'swap',
})

export const metadata: Metadata = {
  title: { default: 'Portracker', template: '%s · Portracker' },
  description: 'วางแผน ติดตาม และทบทวนการลงทุนส่วนตัวในที่เดียว',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Portracker', statusBarStyle: 'default' },
  icons: { icon: '/icons/icon.svg', apple: '/icons/apple-touch-icon.png' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F7FB' },
    { media: '(prefers-color-scheme: dark)', color: '#15161C' },
  ],
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const jar = await cookies()
  const locale = parseLocale(jar.get(LOCALE_COOKIE)?.value)
  const themeCookie = jar.get(THEME_COOKIE)?.value
  const mode: ThemeMode = themeCookie === 'dark' || themeCookie === 'light' ? themeCookie : 'system'
  const privacy = jar.get('pt-privacy')?.value === '1'
  return (
    <html
      lang={locale}
      className={`${plexThai.variable} ${mode === 'dark' ? 'dark' : 'light'}${privacy ? ' pt-privacy' : ''}`}
      suppressHydrationWarning
    >
      <body>
        <Providers locale={locale} mode={mode} privacy={privacy}>
          {children}
        </Providers>
      </body>
    </html>
  )
}
