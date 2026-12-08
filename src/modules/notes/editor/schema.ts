/**
 * The BlockNote schema of note pages (NOTE-02). Blocks are picked explicitly (no audio / video: BR-N2 has no upload
 * types for them); heading H1–H3 without toggle headings; image accepts only the 4 raster types (SVG falls through
 * to the `file` attachment); `file` adds `size`; `subpage` card; `database` island (NOTE-17); `mention` inline
 * content (NOTE-15).
 * Client / server parity: Object.keys(schema.blockSpecs) must equal NOTE_BLOCK_TYPES (`@/domain/markdown`).
 */
import {
  BlockNoteSchema,
  createHeadingBlockSpec,
  createImageBlockSpec,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  defaultStyleSpecs,
} from '@blocknote/core'
import { IMAGE_MIME } from '../lib/upload-rules'
import { HEADING_LEVELS } from './block-configs'
import { createAttachmentBlock } from './blocks/attachment'
import { createDatabaseBlock } from './blocks/database'
import { createSubpageBlock } from './blocks/subpage'
import { Mention } from './inline/mention'

const { paragraph, bulletListItem, numberedListItem, checkListItem, toggleListItem, quote, codeBlock, divider, table } = defaultBlockSpecs

const baseImage = createImageBlockSpec()
const image = {
  ...baseImage,
  implementation: {
    ...baseImage.implementation,
    meta: { ...baseImage.implementation.meta, fileBlockAccept: [...IMAGE_MIME] },
  },
}

export const schema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph,
    bulletListItem,
    numberedListItem,
    checkListItem,
    toggleListItem,
    quote,
    codeBlock,
    divider,
    table,
    heading: createHeadingBlockSpec({ levels: [...HEADING_LEVELS], allowToggleHeadings: false }),
    image,
    file: createAttachmentBlock(), // replaces the default "file" (adds size) — keep the type name "file"
    subpage: createSubpageBlock(),
    database: createDatabaseBlock(), // NOTE-17
  },
  inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention },
  styleSpecs: defaultStyleSpecs, // bold italic underline strike code textColor backgroundColor
})

export type AppSchema = typeof schema
export type AppEditor = typeof schema.BlockNoteEditor
export type AppBlock = typeof schema.Block
export type AppPartialBlock = typeof schema.PartialBlock
