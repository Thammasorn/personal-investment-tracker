'use client'
import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}

/**
 * False while rendering on the server and during hydration, true afterwards. Use it to draw
 * something only in the browser when the server cannot produce the exact same markup — e.g.
 * chart geometry, where trigonometry can differ in the last decimal between Node and the browser.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
}
