/** The ProseMirror-relevant half of the custom blocks / inline content (type, content kind, prop schema, meta). Pure. */
import { defaultProps } from '@blocknote/core'

/** `file` replaces BlockNote's default file block (adds `size`); `meta.fileBlockAccept` keeps the file toolbar. */
export const attachmentConfig = {
  type: 'file',
  propSchema: {
    backgroundColor: defaultProps.backgroundColor,
    name: { default: '' },
    url: { default: '' },
    caption: { default: '' },
    size: { default: 0 },
  },
  content: 'none',
} as const
export const attachmentMeta = { fileBlockAccept: ['*/*'] }

export const subpageConfig = {
  type: 'subpage',
  propSchema: { pageId: { default: '' } },
  content: 'none',
} as const

/** NOTE-15: `@` mention of another note page or an instrument. The document stores ids only. */
export const mentionConfig = {
  type: 'mention',
  propSchema: {
    kind: { default: 'page', values: ['page', 'instrument'] as const },
    id: { default: '' },
  },
  content: 'none',
} as const

export const HEADING_LEVELS = [1, 2, 3] as const

/** NOTE-17: a database inside the page. The block holds only the id; the data lives in the database tables. */
export const databaseConfig = {
  type: 'database',
  propSchema: { databaseId: { default: '' } },
  content: 'none',
} as const
/** A non-text island: ProseMirror never sees events from inside (keys, paste, drag stay in the database view). */
export const islandMeta = { selectable: false } as const
