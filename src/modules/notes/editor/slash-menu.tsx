'use client'
/**
 * Slash menu (NOTE-02). BlockNote's default items (titles from the dictionary — Thai by default, English aliases
 * stay searchable), `/ตาราง` → 3×3, custom "หน้าย่อย" (create a child page, insert its card), "กล่องข้อความเด่น"
 * (callout-style quote) and "ฐานข้อมูล – ตาราง / บอร์ด / ปฏิทิน" (NOTE-17), ranked filter, word-start guard, stable
 * getItems.
 */
import { insertOrUpdateBlockForSlashMenu } from '@blocknote/core'
import { type DefaultReactSuggestionItem, getDefaultReactSlashMenuItems, SuggestionMenuController } from '@blocknote/react'
import { type JSX, useCallback } from 'react'
import type { DbViewType } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import { markDatabaseJustCreated, setDatabaseBlockPhase } from '../database/block-state'
import { dbMessages, type DbT } from '../database/messages'
import { ViewIcon } from '../database/ViewTabs'
import { rankSuggestionItems, slashShouldOpen } from '../lib/suggest'
import { notesMessages, type NotesT } from '../messages'
import type { AppEditor } from './schema'
import { Glyph } from '@/ui/Glyph'

export interface SlashCtx {
  /** Creates the child page and resolves its id, or null after a failure (already toasted). */
  createSubpage: () => Promise<string | null>
  /** depth < 9 (NOTE-01: at most 10 levels). */
  canCreateSubpage: boolean
  /** NOTE-17: creates a database on this page and resolves its id, or null after a failure (already toasted). */
  createDatabase: (view: DbViewType) => Promise<string | null>
  /** false inside a row body (no nested databases) */
  canCreateDatabase: boolean
}

const EMPTY_ROW = (): { cells: string[] } => ({ cells: ['', '', ''] })

type SlashT = NotesT['editor']['slash']

function subpageItem(editor: AppEditor, ctx: SlashCtx, s: SlashT['subpage']): DefaultReactSuggestionItem {
  return {
    title: s.title,
    subtext: s.subtext,
    aliases: [...s.aliases],
    group: s.group,
    icon: <Glyph icon="📄" />,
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

const DB_VIEWS: readonly DbViewType[] = ['TABLE', 'KANBAN', 'CALENDAR']

/** NOTE-17: "ฐานข้อมูล – ตาราง / บอร์ด / ปฏิทิน" — a placeholder block first, the id once the server created it. */
function databaseItems(editor: AppEditor, ctx: SlashCtx, d: DbT['slash']): DefaultReactSuggestionItem[] {
  return DB_VIEWS.map((view) => ({
    title: d[view].title,
    subtext: d[view].subtext,
    aliases: [...d[view].aliases],
    group: d.group,
    icon: <ViewIcon type={view} />,
    onItemClick: () => {
      const block = insertOrUpdateBlockForSlashMenu(editor, { type: 'database', props: { databaseId: '' } })
      setDatabaseBlockPhase(block.id, 'creating')
      void ctx
        .createDatabase(view)
        .catch(() => null)
        .then((id) => {
          setDatabaseBlockPhase(block.id, null)
          if (!editor.getBlock(block.id)) return
          if (id) {
            markDatabaseJustCreated(block.id)
            editor.updateBlock(block.id, { props: { databaseId: id } })
          } else editor.removeBlocks([block.id])
        })
    },
  }))
}

function calloutItem(editor: AppEditor, s: SlashT['callout']): DefaultReactSuggestionItem {
  return {
    title: s.title,
    subtext: s.subtext,
    aliases: [...s.aliases],
    group: s.group,
    icon: <Glyph icon="💡" />,
    onItemClick: () => {
      insertOrUpdateBlockForSlashMenu(editor, { type: 'quote', props: { backgroundColor: 'yellow' } })
    },
  }
}

export function getSlashMenuItems(editor: AppEditor, ctx: SlashCtx, s: SlashT, d?: DbT['slash']): DefaultReactSuggestionItem[] {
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
      if (ctx.canCreateDatabase && d) out.push(...databaseItems(editor, ctx, d))
      continue
    }
    out.push(item)
  }
  return out
}

export function SlashMenu({ editor, ctx }: { editor: AppEditor; ctx: SlashCtx }): JSX.Element {
  const s = useT(notesMessages).editor.slash
  const d = useT(dbMessages).slash
  const getItems = useCallback(
    (query: string): Promise<DefaultReactSuggestionItem[]> => {
      try {
        return Promise.resolve(rankSuggestionItems(getSlashMenuItems(editor, ctx, s, d), query))
      } catch {
        return Promise.resolve([]) // a rejection would leave the menu loading
      }
    },
    [editor, ctx, s, d],
  )
  return <SuggestionMenuController triggerCharacter="/" shouldOpen={slashShouldOpen} getItems={getItems} />
}
