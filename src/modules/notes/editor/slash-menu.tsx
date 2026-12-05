'use client'
/**
 * Slash menu (NOTE-02). BlockNote's default items (titles from the dictionary — Thai by default, English aliases
 * stay searchable), `/ตาราง` → 3×3, custom "หน้าย่อย" (create a child page, insert its card) and "กล่องข้อความเด่น"
 * (callout-style quote), ranked filter, word-start guard, stable getItems.
 */
import { insertOrUpdateBlockForSlashMenu } from '@blocknote/core'
import { type DefaultReactSuggestionItem, getDefaultReactSlashMenuItems, SuggestionMenuController } from '@blocknote/react'
import { type JSX, useCallback } from 'react'
import { useT } from '@/i18n/client'
import { rankSuggestionItems, slashShouldOpen } from '../lib/suggest'
import { notesMessages, type NotesT } from '../messages'
import type { AppEditor } from './schema'

export interface SlashCtx {
  /** Creates the child page and resolves its id, or null after a failure (already toasted). */
  createSubpage: () => Promise<string | null>
  /** depth < 9 (NOTE-01: at most 10 levels). */
  canCreateSubpage: boolean
}

const EMPTY_ROW = (): { cells: string[] } => ({ cells: ['', '', ''] })

type SlashT = NotesT['editor']['slash']

function subpageItem(editor: AppEditor, ctx: SlashCtx, s: SlashT['subpage']): DefaultReactSuggestionItem {
  return {
    title: s.title,
    subtext: s.subtext,
    aliases: [...s.aliases],
    group: s.group,
    icon: <span aria-hidden>📄</span>,
    onItemClick: () => {
      // Placeholder card first ("กำลังสร้างหน้า…") so the cursor stays put during the async call.
      const block = insertOrUpdateBlockForSlashMenu(editor, { type: 'subpage', props: { pageId: '' } })
      void ctx
        .createSubpage()
        .catch(() => null)
        .then((id) => {
          if (!editor.getBlock(block.id)) return
          if (id) editor.updateBlock(block.id, { props: { pageId: id } })
          else editor.removeBlocks([block.id])
        })
    },
  }
}

function calloutItem(editor: AppEditor, s: SlashT['callout']): DefaultReactSuggestionItem {
  return {
    title: s.title,
    subtext: s.subtext,
    aliases: [...s.aliases],
    group: s.group,
    icon: <span aria-hidden>💡</span>,
    onItemClick: () => {
      insertOrUpdateBlockForSlashMenu(editor, { type: 'quote', props: { backgroundColor: 'yellow' } })
    },
  }
}

export function getSlashMenuItems(editor: AppEditor, ctx: SlashCtx, s: SlashT): DefaultReactSuggestionItem[] {
  const out: DefaultReactSuggestionItem[] = []
  for (const item of getDefaultReactSlashMenuItems(editor)) {
    // The runtime items still carry `key` although the React type omits it.
    const key = 'key' in item ? item.key : undefined
    if (key === 'quote') {
      out.push(item, calloutItem(editor, s.callout))
      continue
    }
    if (key === 'table') {
      out.push({
        ...item,
        onItemClick: () => {
          insertOrUpdateBlockForSlashMenu(editor, { type: 'table', content: { type: 'tableContent', rows: [EMPTY_ROW(), EMPTY_ROW(), EMPTY_ROW()] } })
        },
      })
      if (ctx.canCreateSubpage) out.push(subpageItem(editor, ctx, s.subpage)) // right after the table: same group
      continue
    }
    out.push(item)
  }
  return out
}

export function SlashMenu({ editor, ctx }: { editor: AppEditor; ctx: SlashCtx }): JSX.Element {
  const s = useT(notesMessages).editor.slash
  const getItems = useCallback(
    (query: string): Promise<DefaultReactSuggestionItem[]> => {
      try {
        return Promise.resolve(rankSuggestionItems(getSlashMenuItems(editor, ctx, s), query))
      } catch {
        return Promise.resolve([]) // a rejection would leave the menu loading
      }
    },
    [editor, ctx, s],
  )
  return <SuggestionMenuController triggerCharacter="/" shouldOpen={slashShouldOpen} getItems={getItems} />
}
