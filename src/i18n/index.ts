/**
 * Tiny typed i18n (D-12). Each module keeps its own dictionary next to its code:
 *
 *   // src/modules/tax/messages.ts
 *   export const taxMessages = defineMessages({
 *     th: { title: 'ลดหย่อนภาษี', room: (n: string) => `ซื้อได้อีก ${n} บาท` },
 *     en: { title: 'Tax saving',  room: (n: string) => `${n} THB of room left` },
 *   })
 *
 *   client:  const t = useT(taxMessages)          (from '@/i18n/client')
 *   server:  const t = await getT(taxMessages)    (from '@/i18n/server')
 *
 * `en` must have exactly the same keys as `th` — enforced by the generic.
 */
import type { Locale } from '@/domain/enums'

export type Dict<T> = { th: T; en: T }

export function defineMessages<T extends Record<string, unknown>>(dict: { th: T; en: { [K in keyof T]: T[K] } }): Dict<T> {
  return dict as Dict<T>
}

export function pick<T>(dict: Dict<T>, locale: Locale): T {
  return dict[locale] ?? dict.th
}

export const LOCALE_COOKIE = 'pt-locale'
export const THEME_COOKIE = 'pt-theme'
export const DEFAULT_LOCALE: Locale = 'th'

export function parseLocale(v: string | undefined | null): Locale {
  return v === 'en' ? 'en' : 'th'
}
