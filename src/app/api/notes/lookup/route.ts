import { withUser } from '@/server/notes/http'
import { lookup, type LookupKind } from '@/server/notes/pages'

export const dynamic = 'force-dynamic'

const KINDS: readonly LookupKind[] = ['page', 'instrument', 'portfolio', 'goal', 'bucket']

/** Type-ahead for the `@` mention menu, the Ctrl/⌘+K switcher and the link picker (NOTE-05 / 10 / 15). */
export const GET = withUser(async (userId, req: Request) => {
  const url = new URL(req.url)
  const asked = (url.searchParams.get('kinds') ?? 'page').split(',')
  const kinds = KINDS.filter((k) => asked.includes(k))
  return { items: await lookup(userId, url.searchParams.get('q') ?? '', kinds, 8) }
})
