/**
 * Custom BlockNote pasteHandler (NOTE-02: paste Markdown, tables, images). Client module, ported from
 * planner-system `src/lib/editor/paste.ts`. Why: stock BlockNote drops Excel tables whose text/plain "looks like
 * markdown", turns TSV-only pastes into one paragraph and hot-links external images.
 */
import type { UploadLimits } from '../lib/upload-rules'
import type { AppEditor } from './schema'
import { gridToHtmlTable, parseTsvGrid } from './tsv'
import { insertFilesAtCursor, type Notify, type UploadMessages } from './upload'

type DefaultPasteHandler = (ctx?: { prioritizeMarkdownOverHTML?: boolean; plainTextAsMarkdown?: boolean }) => boolean | undefined

/** Same shape as BlockNoteEditorOptions['pasteHandler'], typed with our schema. */
export type PasteHandler = (ctx: { event: ClipboardEvent; editor: AppEditor; defaultPasteHandler: DefaultPasteHandler }) => boolean | undefined

const HAS_TABLE = /<table[\s>]/i
const HAS_IMG = /<img[\s>]/i
const EXTERNAL_SRC = /^(https?:)?\/\//i

/**
 * No hot-linked external images (BR-N2): every `<img>` whose src is http(s), protocol-relative or a data: URL
 * becomes a link (alt text or the fallback label); data: URLs keep the text only. Same-origin images stay.
 */
export function externalImagesToLinks(html: string, fallback: string, doc: Document = document): string {
  const tpl = doc.createElement('template')
  tpl.innerHTML = html
  for (const img of Array.from(tpl.content.querySelectorAll('img'))) {
    const src = (img.getAttribute('src') ?? '').trim()
    const isData = /^data:/i.test(src)
    if (EXTERNAL_SRC.test(src) || isData) {
      const a = doc.createElement('a')
      if (!isData) a.setAttribute('href', src)
      a.textContent = img.getAttribute('alt') || fallback
      img.replaceWith(a)
    }
  }
  return tpl.innerHTML
}

/** True when the HTML carries visible text. Word / PowerPoint put an extra PNG rendering into Files — their HTML
 *  must win over the picture. */
function htmlHasText(html: string, doc: Document = document): boolean {
  const tpl = doc.createElement('template')
  tpl.innerHTML = html
  tpl.content.querySelectorAll('style,script,meta,link,title').forEach((n) => n.remove())
  return (tpl.content.textContent ?? '').trim().length > 0
}

/**
 * Routing:
 *   1 `blocknote/html` (internal copy) → default (sub-page cards / mentions round-trip exactly);
 *   2 HTML with a `<table>` → pasteHTML, even when files are present (Excel puts a PNG next to it);
 *   3 files without meaningful HTML → upload at the cursor;
 *   4 TSV-only grid (≥ 2×2) → pasteHTML(table);
 *   5 other HTML with images → external images become links;
 *   6 everything else → default, preferring HTML; plain text is read as Markdown.
 */
export function makePasteHandler(o: { notify: Notify; limits: UploadLimits; messages: UploadMessages; externalImageLabel: string }): PasteHandler {
  return ({ event, editor, defaultPasteHandler }) => {
    const dt = event.clipboardData
    if (!dt) return defaultPasteHandler()
    const types = Array.from(dt.types)
    if (types.includes('blocknote/html')) return defaultPasteHandler()

    const html = types.includes('text/html') ? dt.getData('text/html') : ''
    const text = types.includes('text/plain') ? dt.getData('text/plain') : ''

    if (HAS_TABLE.test(html)) {
      editor.pasteHTML(HAS_IMG.test(html) ? externalImagesToLinks(html, o.externalImageLabel) : html)
      return true
    }
    const files = Array.from(dt.files)
    if (files.length > 0 && (html === '' || !htmlHasText(html))) {
      void insertFilesAtCursor(editor, files, o.notify, o.limits, o.messages)
      return true
    }
    if (html === '') {
      const grid = parseTsvGrid(text)
      if (grid) {
        editor.pasteHTML(gridToHtmlTable(grid))
        return true
      }
    }
    if (HAS_IMG.test(html)) {
      editor.pasteHTML(externalImagesToLinks(html, o.externalImageLabel))
      return true
    }
    return defaultPasteHandler({ prioritizeMarkdownOverHTML: false, plainTextAsMarkdown: true })
  }
}
