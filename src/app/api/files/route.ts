import { AppError, invalid } from '@/server/errors'
import { storeUpload } from '@/server/notes/files'
import { withUser } from '@/server/notes/http'
import { MAX_UPLOAD_BYTES } from '@/modules/notes/lib/upload-rules'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * BR-N2: multipart upload (`file`, optional `pageId`). ≤ 20 MB; the type is sniffed from the bytes — the client's
 * Content-Type and extension are never trusted for images. 413 too large · 415 unsupported type.
 */
export const POST = withUser(async (userId, req: Request) => {
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > MAX_UPLOAD_BYTES + 1024 * 1024) throw new AppError('VALIDATION', 'ไฟล์ต้องไม่เกิน 20 MB', undefined, { status: 413 })
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw invalid('ไม่พบไฟล์ที่อัปโหลด')
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError('VALIDATION', 'ไฟล์ต้องไม่เกิน 20 MB', undefined, { status: 413 })
  const pageId = form?.get('pageId')
  const bytes = new Uint8Array(await file.arrayBuffer())
  return storeUpload(userId, { name: file.name, bytes, pageId: typeof pageId === 'string' ? pageId : null })
})
