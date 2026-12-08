'use client'
/** What custom blocks need to know about the page they sit in (NOTE-17 database blocks). */
import { createContext, useContext } from 'react'

export interface PageEditorCtx {
  pageId: string
  /** the page may be edited (the database follows the page, not the editor's momentary editable flag) */
  canEdit: boolean
  /** 'row' = the body of a database row (no databases inside) */
  variant: 'page' | 'row'
}

export const PageEditorContext = createContext<PageEditorCtx | null>(null)

export function usePageEditor(): PageEditorCtx | null {
  return useContext(PageEditorContext)
}
