#!/usr/bin/env node
/**
 * Visual QA sweep: screenshots every main route as the demo user in three variants
 * (desktop light, phone light, phone dark) with one browser, and reports page errors,
 * console errors and failed requests per route. Also flags horizontal overflow on phones.
 *
 *   node scripts/dev/shots-all.mjs [--only /route,/other] [--variants desktop,mobile,mobile-dark]
 * Output: $SHOT_DIR or .shots/all/<variant>/<slug>.png + summary on stdout.
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const base = process.env.APP_URL ?? 'http://localhost:3210'
const argv = process.argv.slice(2)
const opt = (n) => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const outDir = process.env.SHOT_DIR ?? path.resolve('.shots/all')

const ROUTES = opt('only')?.split(',') ?? [
  '/', '/inbox', '/portfolios', '/transactions', '/transactions/import',
  '/watch', '/watch?tab=watchlist', '/goals', '/tax', '/buckets', '/ai', '/ai/prompts',
  '/notes', '/notes/ideas', '/review', '/review/journal', '/reports/performance', '/reports/dividends',
  '/alerts', '/settings', '/settings/tokens',
  '@portfolio', '@instrument', '@strategy', '@goal', '@bucket', '@ai', '@note',
]
const VARIANTS = (opt('variants') ?? 'desktop,mobile,mobile-dark').split(',')

const browser = await chromium.launch()

async function contextFor(variant) {
  const mobile = variant.startsWith('mobile')
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
  })
  await ctx.addCookies([
    { name: 'pt-theme', value: variant.endsWith('dark') ? 'dark' : 'light', url: base },
    { name: 'pt-locale', value: 'th', url: base },
  ])
  const res = await ctx.request.post(`${base}/api/auth/sign-in/email`, {
    headers: { origin: base },
    data: { email: 'demo@portracker.local', password: 'demo-portracker-2026' },
  })
  if (!res.ok()) throw new Error(`login failed ${res.status()}`)
  return ctx
}

/** resolve '@kind' placeholders to a real detail URL by scraping the list page */
async function resolve(ctx, route) {
  if (!route.startsWith('@')) return route
  const find = async (list, re) => {
    const html = await (await ctx.request.get(base + list)).text()
    return html.match(re)?.[0] ?? null
  }
  switch (route) {
    case '@portfolio': return find('/portfolios', /\/portfolios\/[0-9a-f-]{36}/)
    case '@strategy': return find('/goals', /\/strategy\/[0-9a-f-]{36}/)
    case '@goal': return find('/goals', /\/goals\/[0-9a-f-]{36}/)
    case '@bucket': return find('/buckets', /\/buckets\/[0-9a-f-]{36}/)
    case '@ai': return find('/ai', /\/ai\/[0-9a-f-]{36}/)
    case '@note': return find('/notes', /\/notes\/[0-9a-f-]{36}/)
    case '@instrument': {
      const pf = await find('/portfolios', /\/portfolios\/[0-9a-f-]{36}/)
      return pf ? find(pf, /\/instruments\/[0-9a-f-]{36}/) : null
    }
  }
  return null
}

let failures = 0
for (const variant of VARIANTS) {
  const ctx = await contextFor(variant)
  fs.mkdirSync(path.join(outDir, variant), { recursive: true })
  for (const r of ROUTES) {
    const route = await resolve(ctx, r)
    if (!route) {
      console.log(`[${variant}] SKIP ${r} (not found)`)
      continue
    }
    const page = await ctx.newPage()
    const problems = []
    page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 300)}`))
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 300)}`)
    })
    page.on('response', (res) => {
      if (res.status() >= 500) problems.push(`HTTP ${res.status()} ${res.url().replace(base, '')}`)
    })
    try {
      await page.goto(base + route, { waitUntil: 'networkidle', timeout: 60_000 })
      await page.waitForTimeout(500)
      if (variant.startsWith('mobile')) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        if (overflow > 2) problems.push(`horizontal overflow ${overflow}px`)
      }
      const slug = (r.startsWith('@') ? r.slice(1) : route).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'home'
      await page.screenshot({ path: path.join(outDir, variant, `${slug}.png`), fullPage: true })
    } catch (e) {
      problems.push(`navigation: ${String(e).slice(0, 200)}`)
    }
    const real = problems.filter((p) => !/Download the React DevTools|\[HMR\]|\[Fast Refresh\]/.test(p))
    if (real.length) failures++
    console.log(`[${variant}] ${real.length ? 'ISSUES' : 'ok    '} ${route}${real.length ? '\n    ' + real.join('\n    ') : ''}`)
    await page.close()
  }
  await ctx.close()
}
await browser.close()
console.log(failures ? `\n${failures} route/variant(s) with issues` : '\nno issues')
process.exit(failures ? 1 : 0)
