import type { Metadata, Viewport } from 'next'
import { IBM_Plex_Sans_Thai, Noto_Emoji } from 'next/font/google'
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

/**
 * Monochrome outline emoji: any emoji that is still plain text (a note title, AI-written text, a custom
 * icon) is drawn flat in the text colour instead of the platform's colour emoji. Loaded per unicode
 * range on demand, so nothing is fetched until a page actually shows one.
 */
const notoEmoji = Noto_Emoji({
  subsets: ['emoji'],
  variable: '--font-emoji',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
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
    { media: '(prefers-color-scheme: light)', color: '#F1F1F4' },
    { media: '(prefers-color-scheme: dark)', color: '#0F1113' },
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
      className={`${plexThai.variable} ${notoEmoji.variable} ${mode === 'dark' ? 'dark' : 'light'}${privacy ? ' pt-privacy' : ''}`}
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
