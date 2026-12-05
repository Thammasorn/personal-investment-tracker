import { withUser } from '@/server/notes/http'
import { resolveRefs } from '@/server/notes/pages'

export const dynamic = 'force-dynamic'

const list = (v: string | null): string[] => (v ? v.split(',').filter(Boolean).slice(0, 200) : [])

/** Live titles / symbols for sub-page cards and mention chips (content stores ids only). */
export const GET = withUser(async (userId, req: Request) => {
  const p = new URL(req.url).searchParams
  return resolveRefs(userId, list(p.get('pages')), list(p.get('instruments')))
})
