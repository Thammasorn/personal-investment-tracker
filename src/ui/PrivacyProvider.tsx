'use client'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

const PRIVACY_COOKIE = 'pt-privacy'
const Ctx = createContext<{ hidden: boolean; toggle: () => void }>({ hidden: false, toggle: () => {} })

/** DASH-08 privacy mode. Money renders •••• and anything with `data-private` is blurred. */
export function PrivacyProvider({ initial, children }: { initial: boolean; children: ReactNode }) {
  const [hidden, setHidden] = useState(initial)
  useEffect(() => {
    document.documentElement.classList.toggle('pt-privacy', hidden)
  }, [hidden])
  const toggle = useCallback(() => {
    setHidden((h) => {
      const next = !h
      document.cookie = `${PRIVACY_COOKIE}=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`
      return next
    })
  }, [])
  return <Ctx.Provider value={{ hidden, toggle }}>{children}</Ctx.Provider>
}

export function usePrivacy() {
  return useContext(Ctx)
}
