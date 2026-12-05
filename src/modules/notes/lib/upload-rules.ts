/**
 * Isomorphic upload rules (BR-N2). The client pre-check gives instant feedback; the server (POST /api/files,
 * magic bytes via file-type) is the authority. Ported from planner-system `src/lib/files/upload-rules.ts`.
 */
import { FILE_URL_RE } from '@/domain/markdown'

export { FILE_URL_RE }

export const IMAGE_MIME = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const
export const ATTACHMENT_EXT = [
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'csv',
  'txt',
  'zip',
  'svg',
] as const

export interface UploadLimits {
  imageBytes: number
  attachmentBytes: number
}

/** BR-N2: ≤ 20 MB per file. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const DEFAULT_UPLOAD_LIMITS: UploadLimits = { imageBytes: MAX_UPLOAD_BYTES, attachmentBytes: MAX_UPLOAD_BYTES }

export const fileUrl = (id: string): string => `/api/files/${id}`

export type ClientFileClass =
  { kind: 'IMAGE' | 'ATTACHMENT' } | { error: 'tooLargeImage' | 'tooLargeFile' | 'typeNotAllowed' }

/** Lower-cased extension after the last dot ('' when none). */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** Client pre-check: raster image MIME → IMAGE; allowed extension → ATTACHMENT (SVG is never an IMAGE). */
export function precheckFile(
  f: { name: string; type: string; size: number },
  limits: UploadLimits,
): ClientFileClass {
  if ((IMAGE_MIME as readonly string[]).includes(f.type)) {
    return f.size <= limits.imageBytes ? { kind: 'IMAGE' } : { error: 'tooLargeImage' }
  }
  if ((ATTACHMENT_EXT as readonly string[]).includes(fileExtension(f.name))) {
    return f.size <= limits.attachmentBytes ? { kind: 'ATTACHMENT' } : { error: 'tooLargeFile' }
  }
  return { error: 'typeNotAllowed' }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
