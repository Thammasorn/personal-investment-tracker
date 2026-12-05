import { NextResponse } from 'next/server'
import { todayBkk } from '@/domain/dates'
import { buildExportBundle, buildTransactionsCsv } from '@/server/portfolio/export'
import { getSessionUser } from '@/server/session'

export const dynamic = 'force-dynamic'

/**
 * RPT-04 — `GET /api/export?format=json` (everything the user owns, one bundle) or
 * `format=csv` (the transaction ledger in the import template format). Session auth only.
 */
export async function GET(req: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const format = new URL(req.url).searchParams.get('format') ?? 'json'
  const stamp = todayBkk()
  const headers = { 'cache-control': 'no-store' }

  if (format === 'csv') {
    // BOM so Excel opens Thai text correctly
    const csv = `﻿${await buildTransactionsCsv(user.id)}\n`
    return new NextResponse(csv, {
      headers: {
        ...headers,
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="portracker-transactions-${stamp}.csv"`,
      },
    })
  }
  if (format === 'json') {
    const bundle = await buildExportBundle(user.id)
    return new NextResponse(JSON.stringify(bundle, null, 2), {
      headers: {
        ...headers,
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="portracker-export-${stamp}.json"`,
      },
    })
  }
  return NextResponse.json({ error: 'format must be json or csv' }, { status: 400 })
}
