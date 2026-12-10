import type { NotificationView } from '@/server/alerts/service'

/** One row of the history: the newest notification of a repeated alert + every id it stands for. */
export type CollapsedNotification = { n: NotificationView; ids: string[]; repeats: number }

/**
 * Collapses repeats of the same alert (same kind + title) into one row — the newest one, shown
 * as unread while any of its copies is unread. Input must be newest first; order is kept.
 */
export function collapseRepeats(items: NotificationView[]): CollapsedNotification[] {
  const out: CollapsedNotification[] = []
  const byKey = new Map<string, CollapsedNotification>()
  for (const n of items) {
    const key = `${n.kind}\u0000${n.title}`
    const row = byKey.get(key)
    if (row) {
      row.ids.push(n.id)
      row.repeats++
      if (!n.read && row.n.read) row.n = { ...row.n, read: false }
      continue
    }
    const fresh = { n, ids: [n.id], repeats: 1 }
    byKey.set(key, fresh)
    out.push(fresh)
  }
  return out
}
