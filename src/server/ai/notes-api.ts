/**
 * AI-11 / NOTE-09 — Notes API for Claude: free research written straight into the notebook,
 * Markdown in and out. Thin validation layer over the NOTE module's contract (`@/server/notes`).
 */
import { inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { instruments } from '@/db/schema'
import { NOTE_LINK_ENTITIES, NOTE_TYPES, type NoteLinkEntity, type NoteType } from '@/domain/enums'
import { routes } from '@/lib/routes'
import { invalid } from '../errors'

const uuid = z.string().uuid('ต้องเป็น id (uuid)')

const createInput = z.object({
  title: z.string().trim().min(1, 'ต้องมี title').max(200),
  markdown: z.string().max(2 * 1024 * 1024).default(''),
  type: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(NOTE_TYPES)).optional(),
  parent_id: uuid.nullish(),
  icon: z.string().trim().max(16).nullish(),
  /** explicit links */
  links: z
    .array(z.object({ entity_type: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(NOTE_LINK_ENTITIES)), entity_id: uuid }))
    .max(50)
    .optional(),
  /** shortcut: instrument symbols to link (resolved by symbol) */
  symbols: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
})

const appendInput = z.object({ markdown: z.string().min(1, 'ต้องมี markdown').max(2 * 1024 * 1024) })

function parse<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const r = schema.safeParse(body ?? {})
  if (!r.success) {
    const i = r.error.issues[0]
    throw invalid(`${i?.path.join('.') || 'body'}: ${i?.message ?? 'ข้อมูลไม่ถูกต้อง'}`)
  }
  return r.data
}

async function notes() {
  return import('@/server/notes')
}

export async function createAiNote(userId: string, body: unknown): Promise<{ id: string; url: string }> {
  const input = parse(createInput, body)
  const n = await notes()
  const links: { entityType: NoteLinkEntity; entityId: string }[] = (input.links ?? []).map((l) => ({ entityType: l.entity_type, entityId: l.entity_id }))
  if (input.symbols?.length) {
    const syms = [...new Set(input.symbols.map((s) => s.toUpperCase()))]
    const rows = await db.select({ id: instruments.id }).from(instruments).where(inArray(sql`upper(${instruments.symbol})`, syms))
    for (const r of rows) links.push({ entityType: 'INSTRUMENT', entityId: r.id })
  }
  const parentId = input.parent_id ?? (await n.ensureSystemFolder(userId, 'AI_ROOT', { title: 'งานวิจัยจาก Claude', icon: '🤖' }))
  const type: NoteType = input.type ?? 'RESEARCH'
  const page = await n.createNotePage(userId, {
    parentId,
    type,
    title: input.title,
    icon: input.icon ?? '🔎',
    markdown: input.markdown,
    links,
    props: input.tags?.length ? { tags: input.tags } : undefined,
    lastEditedBy: 'AI',
  })
  return { id: page.id, url: routes.note(page.id) }
}

export async function appendAiNote(userId: string, id: string, body: unknown): Promise<{ id: string; version: number }> {
  if (!uuid.safeParse(id).success) throw invalid('id ไม่ถูกต้อง')
  const input = parse(appendInput, body)
  const out = await (await notes()).appendMarkdownToPage(userId, id, input.markdown, 'AI')
  return { id, version: out.version }
}

export async function readAiNote(userId: string, id: string) {
  if (!uuid.safeParse(id).success) throw invalid('id ไม่ถูกต้อง')
  const p = await (await notes()).getNotePageMarkdown(userId, id)
  return {
    id: p.id,
    title: p.title,
    type: p.type,
    parent_id: p.parentId,
    updated_at: p.updatedAt.toISOString(),
    version: p.version,
    links: p.links.map((l) => ({ entity_type: l.entityType, entity_id: l.entityId })),
    markdown: p.markdown,
    url: routes.note(p.id),
  }
}

/** `instrumentId` keeps only the pages linked to that instrument (MCP `search_notes` by symbol). */
export async function searchAiNotes(userId: string, q: { q: string; type?: string | null; limit?: string | null; instrumentId?: string }) {
  const type = q.type ? NOTE_TYPES.find((t) => t === q.type!.toUpperCase()) : undefined
  const limit = Math.min(50, Math.max(1, Number(q.limit) || 20))
  const entity = q.instrumentId ? { entityType: 'INSTRUMENT' as const, entityId: q.instrumentId } : {}
  const rows = await (await notes()).searchNotes(userId, q.q.slice(0, 200), { type, limit, ...entity })
  return rows.map((r) => ({ id: r.id, title: r.title, type: r.type, excerpt: r.excerpt, updated_at: r.updatedAt.toISOString(), url: routes.note(r.id) }))
}
