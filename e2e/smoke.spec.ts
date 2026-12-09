/**
 * Smoke (NFR): every main route renders for the demo owner — HTTP < 400, no Next.js error page or
 * dev error overlay, no uncaught `pageerror`. Route list mirrors `scripts/dev/smoke.mjs`, plus one
 * detail page per entity discovered from the list pages. Read-only.
 */
import { expect, test, type Page } from '@playwright/test'
import { expectNoNextError } from './support/ui'

const PAGES = [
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
]

/** list page → pattern of the first detail link to follow */
const DETAILS: [string, RegExp][] = [
  ['/portfolios', /\/portfolios\/[0-9a-f-]{36}/],
  ['/goals', /\/strategy\/[0-9a-f-]{36}/],
  ['/goals', /\/goals\/[0-9a-f-]{36}/],
  ['/buckets', /\/buckets\/[0-9a-f-]{36}/],
  ['/ai', /\/ai\/[0-9a-f-]{36}/],
  ['/notes', /\/notes\/[0-9a-f-]{36}/],
]

async function visit(page: Page, path: string): Promise<void> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`${e.name}: ${e.message}`))
  const res = await page.goto(path, { waitUntil: 'load' })
  expect(res, `no response for ${path}`).not.toBeNull()
  expect(res!.status(), `HTTP status of ${path}`).toBeLessThan(400)
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  await expect(page).not.toHaveTitle(/^(404|500)\b/)
  await expect(page.locator('main, body').first()).toBeVisible()
  await expectNoNextError(page)
  expect(errors, `uncaught page errors on ${path}`).toEqual([])
}

for (const path of PAGES) {
  test(`smoke ${path}`, async ({ page }) => {
    await visit(page, path)
  })
}

test('smoke detail pages (one per entity)', async ({ page }) => {
  const found = new Set<string>()
  for (const [list, pattern] of DETAILS) {
    const html = await (await page.request.get(list)).text()
    const m = html.match(pattern)
    if (m) found.add(m[0])
  }
  const portfolio = [...found].find((p) => p.startsWith('/portfolios/'))
  if (portfolio) {
    const m = (await (await page.request.get(portfolio)).text()).match(/\/instruments\/[0-9a-f-]{36}/)
    if (m) found.add(m[0])
  }
  expect(found.size, 'detail links discovered').toBeGreaterThanOrEqual(6)
  for (const path of found) {
    await test.step(path, () => visit(page, path))
  }
})

test('smoke PWA assets', async ({ request }) => {
  for (const path of ['/manifest.webmanifest', '/sw.js']) {
    const res = await request.get(path)
    expect(res.status(), path).toBeLessThan(400)
  }
})
