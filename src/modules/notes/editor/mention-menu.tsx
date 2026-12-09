'use client'
/**
 * `@` mention menu (NOTE-15): note pages (title + content search) and instruments from the local table.
 * Opens only at word start ("a@b.co" never opens it). getItems never rejects.
 */
import { type DefaultReactSuggestionItem, SuggestionMenuController } from '@blocknote/react'
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { type JSX, useCallback } from 'react'
import { useT } from '@/i18n/client'
import { DEFAULT_PAGE_ICON } from '../lib/icons'
import { atWordStart } from '../lib/suggest'
import type { LookupItem } from '../lib/types'
import { notesMessages, type NotesT } from '../messages'
import type { AppEditor } from './schema'
import { Glyph } from '@/ui/Glyph'

export const MENTION_MAX_ITEMS = 12

function insertMention(editor: AppEditor, kind: 'page' | 'instrument', id: string): void {
  editor.insertInlineContent([{ type: 'mention', props: { kind, id } }, ' '])
}

export async function fetchLookup(qc: QueryClient, q: string, kinds: string): Promise<LookupItem[]> {
  const res = await qc.fetchQuery({
    queryKey: ['notes-lookup', kinds, q],
    queryFn: async ({ signal }) => {
      const r = await fetch(`/api/notes/lookup?kinds=${kinds}&q=${encodeURIComponent(q)}`, { signal })
      if (!r.ok) throw new Error(String(r.status))
      return (await r.json()) as { items: LookupItem[] }
    },
    staleTime: 15_000,
  })
  return res.items
}

export async function getMentionItems(editor: AppEditor, qc: QueryClient, query: string, selfId: string, m: NotesT): Promise<DefaultReactSuggestionItem[]> {
  const q = query.trim()
  if (q.length > 100) return []
  const items = await fetchLookup(qc, q, 'page,instrument').catch((): LookupItem[] => [])
  const out: DefaultReactSuggestionItem[] = []
  // instruments first when the query looks like a ticker hit, pages otherwise — keep groups contiguous
  for (const it of items) {
    if (it.kind !== 'instrument') continue
    out.push({ title: it.title, subtext: it.sublabel, group: m.editor.mention.groupInstruments, icon: <Glyph icon="📈" />, onItemClick: () => insertMention(editor, 'instrument', it.id) })
  }
  for (const it of items) {
    if (it.kind !== 'page' || it.id === selfId) continue
    out.push({ title: it.title || m.untitled, subtext: m.typesShort[it.type], group: m.editor.mention.groupPages, icon: <Glyph icon={it.icon ?? DEFAULT_PAGE_ICON} />, onItemClick: () => insertMention(editor, 'page', it.id) })
  }
  return out.slice(0, MENTION_MAX_ITEMS)
}

export function MentionMenu({ editor, pageId }: { editor: AppEditor; pageId: string }): JSX.Element {
  const qc = useQueryClient()
  const m = useT(notesMessages)
  const getItems = useCallback((q: string) => getMentionItems(editor, qc, q, pageId, m), [editor, qc, pageId, m])
  return <SuggestionMenuController triggerCharacter="@" shouldOpen={atWordStart} getItems={getItems} />
}
