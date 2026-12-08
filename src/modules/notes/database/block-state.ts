/**
 * Client-only state of `database` blocks that must not live in the document (NOTE-17). Keyed by the BlockNote block
 * id / database id:
 * - phase: 'creating' (slash insert → createDatabase in flight) or 'copying' (paste → copyDatabase in flight); the
 *   block renders a placeholder meanwhile;
 * - just created: the block was inserted by this tab's slash menu → the block focuses its title once;
 * - titles: the last known title per database id — clipboard text for other apps.
 */
import { useSyncExternalStore } from 'react'

export type DatabaseBlockPhase = 'creating' | 'copying'

const phases = new Map<string, DatabaseBlockPhase>()
const listeners = new Set<() => void>()

function emit(): void {
  for (const l of listeners) l()
}

export function setDatabaseBlockPhase(blockId: string, phase: DatabaseBlockPhase | null): void {
  if (phase === null) {
    if (!phases.delete(blockId)) return
  } else {
    if (phases.get(blockId) === phase) return
    phases.set(blockId, phase)
  }
  emit()
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** The block's in-flight phase (re-renders when it changes). */
export function useDatabaseBlockPhase(blockId: string): DatabaseBlockPhase | null {
  return useSyncExternalStore(
    subscribe,
    () => phases.get(blockId) ?? null,
    () => null,
  )
}

const justCreated = new Set<string>()

export function markDatabaseJustCreated(blockId: string): void {
  justCreated.add(blockId)
}

/** True once for a block this tab's slash menu just created. */
export function consumeDatabaseJustCreated(blockId: string): boolean {
  return justCreated.delete(blockId)
}

const titles = new Map<string, string>()

export function rememberDatabaseTitle(databaseId: string, title: string): void {
  if (databaseId !== '') titles.set(databaseId, title)
}

/** The last known title of a database in this tab, or undefined. */
export function databaseTitleOf(databaseId: string): string | undefined {
  return titles.get(databaseId)
}
