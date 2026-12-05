'use client'
import { createContext, useContext, type ReactNode } from 'react'
import type { Locale } from '@/domain/enums'
import { pick, type Dict } from './index'

const LocaleContext = createContext<Locale>('th')

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
}

export function useLocale(): Locale {
  return useContext(LocaleContext)
}

export function useT<T>(dict: Dict<T>): T {
  return pick(dict, useContext(LocaleContext))
}
