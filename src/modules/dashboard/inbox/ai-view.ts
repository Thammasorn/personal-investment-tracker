import type { ActionView } from '@/server/dashboard/inbox'

/** The AI's view attached to a rule card (src/server/ai/dedupe). */
export function aiViewOf(item: ActionView): { title: string; summary: string | null; href: string; reportId: string } | null {
  const v = item.payload.aiView as Record<string, unknown> | undefined
  if (!v || typeof v !== 'object' || typeof v.title !== 'string') return null
  return {
    title: v.title,
    summary: typeof v.summary === 'string' ? v.summary : null,
    href: typeof v.href === 'string' && v.href.startsWith('/') ? v.href : '',
    reportId: typeof v.reportId === 'string' ? v.reportId : '',
  }
}
