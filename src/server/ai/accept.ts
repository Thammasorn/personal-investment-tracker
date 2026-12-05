/**
 * STUB — owned by the AI module (AI-05). Called by the inbox when the user ACCEPTS an action
 * item whose source is 'AI': drafts PENDING_CONFIRM transactions for the recommendation
 * (e.g. SWITCH_OUT + SWITCH_IN) via `@/server/core/ledger-write` and returns their ids.
 */
import type { ActionItem } from '@/server/core/inbox'

export async function onAcceptAiAction(_userId: string, _item: ActionItem): Promise<{ draftTransactionIds: string[] }> {
  return { draftTransactionIds: [] }
}
