#!/usr/bin/env node
/**
 * Smoke test: signs in as the demo user and GETs every app route (plus one detail page per
 * entity, discovered from the list pages). Prints status per route; exit 1 when any route
 * answers ≥ 400 or renders a Next.js error page.
 *   node scripts/dev/smoke.mjs            (needs the dev server and `npm run seed:demo`)
 */
const base = process.env.APP_URL ?? 'http://localhost:3210'

const login = await fetch(`${base}/api/auth/sign-in/email`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: base },
  body: JSON.stringify({ email: 'demo@portracker.local', password: 'demo-portracker-2026' }),
})
if (!login.ok) {
  console.error(`login failed: ${login.status}`)
  process.exit(1)
}
const cookie = login.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ')

const get = (path) => fetch(base + path, { headers: { cookie }, redirect: 'manual' })

const STATIC = [
  '/', '/inbox', '/portfolios', '/transactions', '/transactions/import',
  '/watch', '/watch?tab=watchlist', '/watch?tab=hygiene', '/watch?tab=thesis', '/watch?tab=concentration',
  '/ideas', '/ideas?lens=dividend',
  '/goals', '/tax', '/tax/config', '/buckets', '/ai', '/ai/prompts',
  '/notes', '/notes/ideas', '/notes/search?q=NVDA', '/notes/trash',
  '/review', '/review/weekly', '/review/monthly', '/review/journal',
  '/reports', '/reports/performance', '/reports/dividends', '/reports/tax',
  '/alerts', '/alerts?tab=rules', '/alerts?tab=channels',
  '/settings', '/settings/profile', '/settings/risk', '/settings/thresholds', '/settings/security',
  '/settings/data', '/settings/about', '/settings/tokens', '/settings/system', '/onboarding', '/offline',
  '/manifest.webmanifest', '/sw.js',
]

/** first href matching `pattern` found in the HTML of `listPath` */
async function discover(listPath, pattern) {
  const html = await (await get(listPath)).text()
  const m = html.match(pattern)
  return m ? m[0] : null
}

const dynamic = (
  await Promise.all([
    discover('/portfolios', /\/portfolios\/[0-9a-f-]{36}/),
    discover('/portfolios', /\/strategy\/[0-9a-f-]{36}/).then((x) => x ?? discover('/goals', /\/strategy\/[0-9a-f-]{36}/)),
    discover('/goals', /\/goals\/[0-9a-f-]{36}/),
    discover('/buckets', /\/buckets\/[0-9a-f-]{36}/),
    discover('/ai', /\/ai\/[0-9a-f-]{36}/),
    discover('/notes', /\/notes\/[0-9a-f-]{36}/),
  ])
).filter(Boolean)
const firstPortfolio = dynamic.find((d) => d.startsWith('/portfolios/'))
if (firstPortfolio) {
  const inst = await discover(firstPortfolio, /\/instruments\/[0-9a-f-]{36}/)
  if (inst) dynamic.push(inst)
}

let bad = 0
for (const path of [...STATIC, ...new Set(dynamic)]) {
  const t0 = Date.now()
  const res = await get(path)
  const body = res.status < 300 ? await res.text() : ''
  // only the rendered document counts: the RSC payload of every page embeds the not-found fallback
  const title = body.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''
  const errorPage = /<html[^>]*id="__next_error__"/.test(body) || /^(404|500)\b/.test(title)
  const ok = res.status < 400 && !errorPage
  if (!ok) bad++
  console.log(`${ok ? 'ok ' : 'BAD'} ${String(res.status).padEnd(3)} ${String(Date.now() - t0).padStart(5)}ms  ${path}${errorPage ? '  (error page)' : ''}`)
}
console.log(bad ? `\n${bad} route(s) failed` : '\nall routes ok')
process.exit(bad ? 1 : 0)
