'use client'
/**
 * Mobile quick-add FAB visibility. The FAB is hidden on pages whose own controls live at the
 * bottom of the screen (settings, onboarding, risk quiz, alert channels, CSV import) and while any
 * page renders `<HideFab />` (e.g. a sticky save bar):
 *
 *   import { HideFab } from '@/shell'
 *   {dirty && <HideFab />}
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

type FabCtx = { hide: () => () => void }
const Ctx = createContext<FabCtx | null>(null)

export function FabProvider({ children, onHiddenChange }: { children: ReactNode; onHiddenChange: (hidden: boolean) => void }) {
  const [value] = useState<FabCtx>(() => {
    let n = 0
    return {
      hide: () => {
        n += 1
        onHiddenChange(true)
        return () => {
          n = Math.max(0, n - 1)
          if (n === 0) onHiddenChange(false)
        }
      },
    }
  })
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Hides the mobile quick-add FAB while mounted. Renders nothing. */
export function HideFab() {
  const ctx = useContext(Ctx)
  useEffect(() => (ctx ? ctx.hide() : undefined), [ctx])
  return null
}

const NO_FAB_PREFIXES = ['/settings', '/onboarding', '/transactions/import']

/** Routes where the FAB would sit on top of the page's own bottom controls. */
export function fabHiddenOn(pathname: string, search: URLSearchParams | null): boolean {
  if (NO_FAB_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true
  if (pathname === '/alerts' && search?.get('tab') === 'channels') return true
  return false
}
