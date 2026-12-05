/**
 * NOTES — public server contract of the NOTE module (NOTE-01…16).
 * STUB: the NOTE module replaces the bodies; keep exported names and signatures stable
 * because AI / WATCH / REV / other modules import them.
 */
import type { NoteProps } from '@/db/schema'
import type { NoteLinkEntity, NoteType } from '@/domain/enums'

export type NoteLinkInput = { entityType: NoteLinkEntity; entityId: string }

export type CreateNoteInput = {
  parentId?: string | null
  type?: NoteType
  title: string
  icon?: string | null
  /** body as Markdown (converted to BlockNote blocks) … */
  markdown?: string
  /** … or as BlockNote Block[] JSON */
  content?: unknown[]
  props?: NoteProps
  links?: NoteLinkInput[]
  aiReportId?: string
  lastEditedBy?: 'USER' | 'AI' | 'SYSTEM'
  /** apply a built-in template when no markdown/content is given */
  templateKey?: string
}

export type NoteSummary = {
  id: string
  title: string
  icon: string | null
  type: NoteType
  parentId: string | null
  updatedAt: Date
  isFavorite: boolean
  props: NoteProps
  /** first ~160 chars of the body */
  excerpt: string
}

export type NoteMarkdown = NoteSummary & { markdown: string; version: number; links: NoteLinkInput[] }

export async function createNotePage(_userId: string, _input: CreateNoteInput): Promise<{ id: string }> {
  throw new Error('notes module not implemented')
}

/** Appends Markdown to the end of a page (AI-11). */
export async function appendMarkdownToPage(
  _userId: string,
  _pageId: string,
  _markdown: string,
  _by: 'USER' | 'AI' | 'SYSTEM' = 'AI',
): Promise<{ version: number }> {
  throw new Error('notes module not implemented')
}

export async function getNotePageMarkdown(_userId: string, _pageId: string): Promise<NoteMarkdown> {
  throw new Error('notes module not implemented')
}

export async function searchNotes(
  _userId: string,
  _query: string,
  _opts: { type?: NoteType; limit?: number } = {},
): Promise<NoteSummary[]> {
  return []
}

/**
 * Finds or creates a system folder page identified by props.systemKey
 * (e.g. 'AI_ROOT', 'AI_MONTH:2026-12', 'JOURNAL_ROOT', 'REVIEW_ROOT').
 */
export async function ensureSystemFolder(
  _userId: string,
  _systemKey: string,
  _opts: { title: string; icon?: string; parentId?: string | null },
): Promise<string> {
  throw new Error('notes module not implemented')
}

/** Pages linked to an entity (NOTE-05), newest first. */
export async function listNotesForEntity(
  _userId: string,
  _entityType: NoteLinkEntity,
  _entityId: string,
): Promise<NoteSummary[]> {
  return []
}

export async function linkNoteToEntity(_userId: string, _pageId: string, _link: NoteLinkInput): Promise<void> {
  throw new Error('notes module not implemented')
}
