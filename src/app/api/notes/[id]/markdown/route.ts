import { getNotePageMarkdown } from '@/server/notes'
import { contentDisposition, sanitizeFileName } from '@/server/notes/files'
import { withUser } from '@/server/notes/http'

export const dynamic = 'force-dynamic'

/** NOTE-13: the page as Markdown — `# title` + body. `?download=1` → a `.md` attachment. */
export const GET = withUser(async (userId, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params
  const page = await getNotePageMarkdown(userId, id)
  const title = page.title || 'ไม่มีชื่อ'
  const text = `# ${title}\n\n${page.markdown}\n`
  const headers = new Headers({ 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
  if (new URL(req.url).searchParams.get('download')) headers.set('Content-Disposition', contentDisposition('attachment', `${sanitizeFileName(title)}.md`))
  return new Response(text, { headers })
})
