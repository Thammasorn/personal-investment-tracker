'use server'
/** Server actions of the notes UI. Thin: validate → service (`./pages`) → typed result. */
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { IDEA_STATUSES, NOTE_LINK_ENTITIES, NOTE_TYPES } from '@/domain/enums'
import { parseMarkdown, splitTitle } from '@/domain/markdown'
import { routes } from '@/lib/routes'
import type { LinkChip, PageMeta } from '@/modules/notes/lib/types'
import { action, actionNoInput } from '../action'
import { invalid } from '../errors'
import { removeStored } from './files'
import {
  addLink,
  applyTemplate,
  createPage,
  duplicatePage,
  listLinks,
  movePage,
  purgeBatch,
  removeLink,
  restoreBatch,
  saveContent,
  setFolder,
  softDelete,
  updateMeta,
} from './pages'

const id = z.string().uuid()
const link = z.object({ entityType: z.enum(NOTE_LINK_ENTITIES), entityId: id })
const props = z
  .object({
    status: z.enum(IDEA_STATUSES),
    conviction: z.number().int().min(1).max(5),
    symbols: z.array(z.string().max(40)).max(20),
    tags: z.array(z.string().max(40)).max(20),
  })
  .partial()

const refresh = (): void => revalidatePath(routes.notes(), 'layout')

export const createNoteAction = action(
  z.object({
    parentId: id.nullish(),
    afterId: id.nullish(),
    type: z.enum(NOTE_TYPES).optional(),
    title: z.string().max(400).optional(),
    templateKey: z.string().max(20).optional(),
    props: props.optional(),
    links: z.array(link).max(20).optional(),
    /** NOTE-18 */
    folder: z.boolean().optional(),
  }),
  async (input, { userId }): Promise<{ id: string }> => {
    const row = await createPage(userId, {
      folder: input.folder,
      parentId: input.parentId ?? null,
      afterId: input.afterId === null ? null : (input.afterId ?? undefined),
      type: input.type,
      title: input.title,
      templateKey: input.templateKey ?? input.type,
      props: input.props,
      links: input.links,
    })
    refresh()
    return { id: row.id }
  },
)

export const updateNoteMetaAction = action(
  z.object({
    pageId: id,
    title: z.string().max(400).optional(),
    icon: z.string().max(16).nullable().optional(),
    type: z.enum(NOTE_TYPES).optional(),
    props: props.optional(),
    isFavorite: z.boolean().optional(),
    fullWidth: z.boolean().optional(),
  }),
  async ({ pageId, ...patch }, { userId }): Promise<PageMeta> => updateMeta(userId, pageId, patch),
)

/** NOTE-18: blank page ⇄ folder. */
export const setNoteFolderAction = action(z.object({ pageId: id, folder: z.boolean() }), async (input, { userId }): Promise<PageMeta> => {
  const meta = await setFolder(userId, input.pageId, input.folder)
  refresh()
  return meta
})

/** NOTE-03 autosave. No revalidation: the editor owns its state; a stale `baseVersion` → VERSION_CONFLICT. */
export const saveNoteContentAction = action(
  z.object({ pageId: id, baseVersion: z.number().int().min(1), content: z.array(z.unknown()) }),
  async (input, { userId }) => saveContent(userId, input.pageId, input.baseVersion, input.content, 'USER'),
)

export const applyNoteTemplateAction = action(z.object({ pageId: id, templateKey: z.string().max(20) }), async (input, { userId }) =>
  applyTemplate(userId, input.pageId, input.templateKey),
)

export const moveNoteAction = action(z.object({ pageId: id, parentId: id.nullable(), afterId: id.nullable() }), async (input, { userId }) => {
  await movePage(userId, input)
  return { moved: true }
})

export const duplicateNoteAction = action(z.object({ pageId: id, suffix: z.string().max(40) }), async (input, { userId }) => {
  const r = await duplicatePage(userId, input.pageId, (title) => `${title} ${input.suffix}`.trim())
  refresh()
  return r
})

export const deleteNoteAction = action(z.object({ pageId: id }), async (input, { userId }) => {
  const r = await softDelete(userId, input.pageId)
  refresh()
  return r
})

export const restoreNoteAction = action(z.object({ batch: id }), async (input, { userId }) => {
  const r = await restoreBatch(userId, input.batch)
  refresh()
  return r
})

export const purgeNoteAction = action(z.object({ batch: id }), async (input, { userId }) => {
  const r = await purgeBatch(userId, input.batch)
  await removeStored(r.storageKeys)
  refresh()
  return { count: r.count }
})

export const emptyNoteTrashAction = actionNoInput(async ({ userId }) => {
  const r = await purgeBatch(userId, 'ALL')
  await removeStored(r.storageKeys)
  refresh()
  return { count: r.count }
})

export const addNoteLinkAction = action(z.object({ pageId: id, link }), async (input, { userId }): Promise<LinkChip[]> => {
  await addLink(userId, input.pageId, input.link, { strict: true })
  return listLinks(userId, input.pageId)
})

export const removeNoteLinkAction = action(z.object({ pageId: id, link }), async (input, { userId }): Promise<LinkChip[]> => {
  await removeLink(userId, input.pageId, input.link)
  return listLinks(userId, input.pageId)
})

/** NOTE-13: a `.md` file / pasted Markdown becomes a new page (title = its first `# heading`, else the file name). */
export const importMarkdownAction = action(
  z.object({ markdown: z.string().max(2 * 1024 * 1024), fileName: z.string().max(300).optional(), parentId: id.nullish() }),
  async (input, { userId }): Promise<{ id: string }> => {
    const { title, body } = splitTitle(parseMarkdown(input.markdown))
    if (title === '' && body.length === 0) throw invalid('ไฟล์นี้ไม่มีเนื้อหาให้นำเข้า')
    const fallback = (input.fileName ?? '').replace(/\.(md|markdown|txt)$/i, '').trim()
    const row = await createPage(userId, { parentId: input.parentId ?? null, title: title || fallback, content: body })
    refresh()
    return { id: row.id }
  },
)
