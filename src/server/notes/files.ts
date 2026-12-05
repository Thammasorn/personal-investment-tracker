/**
 * Uploads for note pages (BR-N2): ≤ 20 MB per file, type decided by magic bytes (never by the client's
 * Content-Type), images limited to png / jpeg / gif / webp, bytes stored under UPLOAD_DIR. Ported from
 * planner-system `server/files/classify-upload.ts` + `server/services/files.ts` (single owner: no project authz).
 */
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { and, eq } from 'drizzle-orm'
import { fileTypeFromBuffer } from 'file-type'
import { db } from '@/db'
import { files, notePages } from '@/db/schema'
import { isUuid } from '@/modules/notes/lib/page-content'
import type { UploadedFile } from '@/modules/notes/lib/types'
import { MAX_UPLOAD_BYTES, fileUrl } from '@/modules/notes/lib/upload-rules'
import { AppError, notFound } from '../errors'

export type UploadClass =
  | { ok: true; kind: 'IMAGE' | 'ATTACHMENT'; ext: string; mime: string }
  | { ok: false; code: 'UNSUPPORTED_TYPE' | 'TOO_LARGE' }

const IMAGE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const BINARY_ATTACHMENT: Record<string, string> = {
  pdf: 'application/pdf',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}
// file-type reports every OLE2/CFB container as { ext: 'cfb' } — trust the client extension only inside that family.
const LEGACY_OFFICE: Record<string, string> = { doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint' }
// No magic bytes: accept only as text. Served as attachment + nosniff (SVG is never an IMAGE).
const TEXT: Record<string, string> = { csv: 'text/csv', txt: 'text/plain', md: 'text/markdown', svg: 'image/svg+xml' }

function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i + 1).toLowerCase()
}

function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return true
  } catch {
    return false
  }
}

/** BR-N2: decide by content. Images: png / jpeg / gif / webp only; anything unknown is refused. */
export async function classifyUpload(bytes: Uint8Array, clientName: string, maxBytes = MAX_UPLOAD_BYTES): Promise<UploadClass> {
  if (bytes.length === 0) return { ok: false, code: 'UNSUPPORTED_TYPE' }
  if (bytes.length > maxBytes) return { ok: false, code: 'TOO_LARGE' }
  const claimed = extOf(clientName)
  const detected = await fileTypeFromBuffer(bytes) // full buffer: OOXML detection may need more than 4100 bytes
  if (detected) {
    const imageMime = IMAGE[detected.ext]
    if (imageMime) return { ok: true, kind: 'IMAGE', ext: detected.ext, mime: imageMime }
    if (detected.ext === 'zip' && ['docx', 'xlsx', 'pptx'].includes(claimed)) {
      return { ok: true, kind: 'ATTACHMENT', ext: claimed, mime: BINARY_ATTACHMENT[claimed] ?? 'application/zip' }
    }
    const binMime = BINARY_ATTACHMENT[detected.ext]
    if (binMime) return { ok: true, kind: 'ATTACHMENT', ext: detected.ext, mime: binMime }
    const legacy = LEGACY_OFFICE[claimed]
    if (detected.ext === 'cfb' && legacy) return { ok: true, kind: 'ATTACHMENT', ext: claimed, mime: legacy }
    if (detected.ext === 'xml' && claimed === 'svg' && isUtf8Text(bytes)) return { ok: true, kind: 'ATTACHMENT', ext: 'svg', mime: 'image/svg+xml' }
    return { ok: false, code: 'UNSUPPORTED_TYPE' }
  }
  const textMime = TEXT[claimed]
  // csv / txt / md: any encoding (Thai Excel exports Windows-874) as long as it looks like text; svg must be UTF-8.
  const looksText = claimed === 'svg' ? isUtf8Text(bytes) : !bytes.subarray(0, 65536).includes(0)
  if (textMime && looksText) {
    if (claimed === 'svg' && !new TextDecoder().decode(bytes.subarray(0, 2048)).includes('<svg')) return { ok: false, code: 'UNSUPPORTED_TYPE' }
    return { ok: true, kind: 'ATTACHMENT', ext: claimed, mime: textMime }
  }
  return { ok: false, code: 'UNSUPPORTED_TYPE' }
}

const NAME_MAX = 200
// Path separators, Windows-reserved characters, C0/C1 controls (and DEL).
const UNSAFE_NAME_CHARS = /[/\\:*?"<>|\u0000-\u001f\u007f-\u009f]/g

/** No path separators / control characters, ≤ 200 chars keeping the extension, empty → 'file'. */
export function sanitizeFileName(name: string): string {
  const clean = name.normalize('NFC').replace(UNSAFE_NAME_CHARS, '').replace(/\s+/g, ' ').trim()
  if (clean === '' || /^\.+$/.test(clean)) return 'file'
  const chars = [...clean]
  if (chars.length <= NAME_MAX) return clean
  const dot = clean.lastIndexOf('.')
  const ext = dot > 0 ? [...clean.slice(dot)] : []
  if (ext.length === 0 || ext.length > 16) return chars.slice(0, NAME_MAX).join('')
  return [...clean.slice(0, dot)].slice(0, NAME_MAX - ext.length).join('') + ext.join('')
}

/** RFC 5987 value: encodeURIComponent plus the characters it leaves that attr-char forbids. */
const rfc5987 = (s: string): string => encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/** RFC 6266/5987 header (ASCII fallback + filename*=UTF-8''…). */
export function contentDisposition(kind: 'inline' | 'attachment', name: string): string {
  const fallback = name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'file'
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${rfc5987(name)}`
}

export function uploadDir(): string {
  return path.resolve(process.env.UPLOAD_DIR ?? './uploads')
}

/** Storage keys are generated here only (`yyyy/mm/<uuid>.<ext>`), so a key can never escape UPLOAD_DIR. */
function pathOfKey(key: string): string {
  if (!/^\d{4}\/\d{2}\/[0-9a-f-]{36}\.[a-z0-9]{1,8}$/.test(key)) throw notFound('ไม่พบไฟล์')
  return path.join(uploadDir(), key)
}

/** Classify by magic bytes, write the bytes (temp + rename) before the insert, remove them when the insert fails. */
export async function storeUpload(userId: string, input: { name: string; bytes: Uint8Array; pageId?: string | null }): Promise<UploadedFile> {
  const cls = await classifyUpload(input.bytes, input.name)
  if (!cls.ok) {
    throw cls.code === 'TOO_LARGE'
      ? new AppError('VALIDATION', 'ไฟล์ต้องไม่เกิน 20 MB', undefined, { status: 413 })
      : new AppError('VALIDATION', 'ไม่รองรับไฟล์ชนิดนี้', undefined, { status: 415 })
  }
  let pageId: string | null = null
  if (input.pageId && isUuid(input.pageId)) {
    const [page] = await db.select({ id: notePages.id }).from(notePages).where(and(eq(notePages.id, input.pageId), eq(notePages.userId, userId)))
    if (!page) throw notFound('ไม่พบหน้าโน้ตนี้')
    pageId = page.id
  }
  const now = new Date()
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${cls.ext}`
  const target = pathOfKey(key)
  await mkdir(path.dirname(target), { recursive: true })
  const tmp = `${target}.${randomUUID()}.tmp`
  await writeFile(tmp, input.bytes, { mode: 0o600 })
  await rename(tmp, target)
  try {
    const [row] = await db
      .insert(files)
      .values({ userId, pageId, storageKey: key, originalName: sanitizeFileName(input.name), mime: cls.mime, sizeBytes: input.bytes.length, kind: cls.kind })
      .returning()
    return { id: row!.id, url: fileUrl(row!.id), name: row!.originalName, size: row!.sizeBytes, kind: row!.kind, mime: row!.mime }
  } catch (err) {
    await removeStored([key])
    throw err
  }
}

/** Unlinks stored keys best-effort (purge of trashed pages, failed inserts). */
export async function removeStored(keys: readonly string[]): Promise<void> {
  for (const key of keys) {
    try {
      await unlink(pathOfKey(key))
    } catch {
      console.warn('[notes/files] could not remove stored file', { key })
    }
  }
}

/** Owner-only download: streamed, with nosniff, a sandbox CSP and Content-Disposition (inline only for images). */
export async function openDownload(userId: string, fileId: string): Promise<Response> {
  if (!isUuid(fileId)) throw notFound('ไม่พบไฟล์')
  const [file] = await db.select().from(files).where(and(eq(files.id, fileId), eq(files.userId, userId)))
  if (!file) throw notFound('ไม่พบไฟล์')
  const full = pathOfKey(file.storageKey)
  const info = await stat(full).catch(() => null)
  if (!info?.isFile()) throw notFound('ไม่พบไฟล์')
  const headers = new Headers({
    'Content-Type': file.mime,
    'Content-Length': String(info.size),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  })
  if (file.kind === 'IMAGE') {
    headers.set('Content-Disposition', contentDisposition('inline', file.originalName))
    headers.set('Cache-Control', 'private, max-age=3600')
  } else {
    headers.set('Content-Disposition', contentDisposition('attachment', file.originalName))
    headers.set('Cache-Control', 'private, no-store')
  }
  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, { status: 200, headers })
}
