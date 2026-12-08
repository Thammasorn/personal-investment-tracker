/** Server-action results for the database data layer: `unwrap` turns a failure into a thrown ActionFailure. */
import type { ActionResult } from '@/lib/action-result'

export class ActionFailure extends Error {
  readonly code: string
  readonly details: unknown
  constructor(code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ActionFailure'
    this.code = code
    this.details = details
  }
}

export async function unwrap<T>(res: Promise<ActionResult<T>>): Promise<T> {
  const r = await res
  if (r.ok) return r.data
  throw new ActionFailure(r.code, r.error, r.details)
}

let counter = 0
/** 'tmp_<counter>_<hex>' — client ids of optimistic rows / columns / views / options until the server answers. */
export function tempId(): string {
  counter += 1
  const bytes = new Uint8Array(6)
  globalThis.crypto.getRandomValues(bytes)
  return `tmp_${counter}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

export const isTempId = (id: string): boolean => id.startsWith('tmp_')
