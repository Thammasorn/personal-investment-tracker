import { NextResponse } from 'next/server'
import { MARKETS, type Market } from '@/domain/enums'
import { searchInstruments } from '@/server/market'
import { getSessionUser } from '@/server/session'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  if (!(await getSessionUser())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const url = new URL(req.url)
  const q = (url.searchParams.get('q') ?? '').trim()
  const m = url.searchParams.get('market')
  const market = MARKETS.includes(m as Market) ? (m as Market) : undefined
  if (!q) return NextResponse.json({ results: [] })
  const results = await searchInstruments(q, { market, limit: 20 })
  return NextResponse.json({ results })
}
