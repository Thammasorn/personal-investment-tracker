#!/usr/bin/env node
/**
 * Screenshot a page of the running dev server as the demo user — lets you LOOK at your UI.
 *
 *   node scripts/dev/shot.mjs /portfolios                      desktop 1360×900 light
 *   node scripts/dev/shot.mjs /portfolios --mobile             iPhone-size 390×844
 *   node scripts/dev/shot.mjs /portfolios --dark --full        dark mode, full page
 *   node scripts/dev/shot.mjs /tax --out /tmp/x/tax.png        choose the output file
 *   node scripts/dev/shot.mjs /notes --click "text=สร้างหน้า" --wait 800   click something first
 *   node scripts/dev/shot.mjs / --en                           English UI
 *
 * Prints the PNG path (default: $SHOT_DIR or ./.shots/<slug>-<variant>.png — git-ignored)
 * plus any console errors / failed requests seen while loading. Exit code 2 = page error.
 * Needs the dev server on $APP_URL (default http://localhost:3210) and `npm run seed:demo`.
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const argv = process.argv.slice(2)
const route = argv.find((a) => a.startsWith('/')) ?? '/'
const flag = (n) => argv.includes(`--${n}`)
const opt = (n) => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const base = process.env.APP_URL ?? 'http://localhost:3210'
const mobile = flag('mobile')
const dark = flag('dark')
const variant = `${mobile ? 'mobile' : 'desktop'}${dark ? '-dark' : ''}${flag('en') ? '-en' : ''}`
const slug = route.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'home'
const outDir = process.env.SHOT_DIR ?? path.resolve('.shots')
const out = opt('out') ?? path.join(outDir, `${slug}-${variant}.png`)
fs.mkdirSync(path.dirname(out), { recursive: true })

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 },
  deviceScaleFactor: mobile ? 2 : 1,
  isMobile: mobile,
  hasTouch: mobile,
  locale: 'th-TH',
  timezoneId: 'Asia/Bangkok',
})
await context.addCookies([
  { name: 'pt-theme', value: dark ? 'dark' : 'light', url: base },
  { name: 'pt-locale', value: flag('en') ? 'en' : 'th', url: base },
])
const page = await context.newPage()
const problems = []
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`console.error: ${m.text().slice(0, 400)}`)
})
page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`))
page.on('response', (r) => {
  if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`)
})

const login = await context.request.post(`${base}/api/auth/sign-in/email`, {
  headers: { origin: base },
  data: { email: process.env.DEMO_EMAIL ?? 'demo@portracker.local', password: process.env.DEMO_PASSWORD ?? 'demo-portracker-2026' },
})
if (!login.ok()) {
  console.error(`login failed (${login.status()}) — is the dev server up and \`npm run seed:demo\` done?`)
  await browser.close()
  process.exit(1)
}

const res = await page.goto(base + route, { waitUntil: 'networkidle', timeout: 60_000 }).catch((e) => {
  problems.push(`navigation: ${String(e).slice(0, 300)}`)
  return null
})
const click = opt('click')
if (click) {
  for (const sel of click.split(';;')) await page.locator(sel).first().click({ timeout: 10_000 }).catch((e) => problems.push(`click ${sel}: ${String(e).slice(0, 200)}`))
}
await page.waitForTimeout(Number(opt('wait') ?? 600))
await page.screenshot({ path: out, fullPage: flag('full') })
console.log(out)
console.log(`status ${res?.status() ?? 'n/a'} · final url ${page.url()}`)
if (problems.length) console.log(problems.join('\n'))
await browser.close()
process.exit(problems.some((p) => p.startsWith('pageerror') || p.startsWith('HTTP 5') || p.startsWith('navigation')) ? 2 : 0)
