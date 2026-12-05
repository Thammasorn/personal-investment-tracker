import { cookies } from 'next/headers'
import { cache } from 'react'
import type { Locale } from '@/domain/enums'
import { LOCALE_COOKIE, parseLocale, pick, type Dict } from './index'

export const getLocale = cache(async (): Promise<Locale> => {
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value)
})

export async function getT<T>(dict: Dict<T>): Promise<T> {
  return pick(dict, await getLocale())
}
