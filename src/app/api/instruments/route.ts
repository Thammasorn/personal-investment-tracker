import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ASSET_CLASSES, CURRENCIES, MARKETS } from '@/domain/enums'
import { ensureInstrument } from '@/server/market'
import { getSessionUser } from '@/server/session'

const candidate = z.object({
  id: z.string().uuid().optional(),
  symbol: z.string().min(1).max(40),
  market: z.enum(MARKETS),
  name: z.string().min(1).max(300),
  currency: z.enum(CURRENCIES),
  assetClass: z.enum(ASSET_CLASSES),
  sector: z.string().nullish(),
  amc: z.string().nullish(),
  category: z.string().nullish(),
  fundType: z.string().nullish(),
  taxEligible: z.boolean().optional(),
  riskLevel: z.number().int().nullish(),
  providerRef: z
    .object({
      yahoo: z.string().optional(),
      finnomenaId: z.string().optional(),
      finnomenaCode: z.string().optional(),
      secProjId: z.string().optional(),
      secClass: z.string().optional(),
    })
    .optional(),
  source: z.string().default('local'),
})

/** Resolves a search candidate to a stored instrument (creating + back-filling it if new). */
export async function POST(req: Request) {
  if (!(await getSessionUser())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const parsed = candidate.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'invalid instrument' }, { status: 422 })
  try {
    const row = await ensureInstrument(parsed.data)
    return NextResponse.json({
      instrument: {
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        market: row.market,
        currency: row.currency,
        assetClass: row.assetClass,
      },
    })
  } catch (err) {
    console.error('[instruments] ensure failed', err)
    return NextResponse.json({ error: 'cannot create instrument' }, { status: 502 })
  }
}
