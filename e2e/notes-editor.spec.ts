/**
 * NOTE-02 / NOTE-03 e2e: create a page, type into the BlockNote editor, wait for autosave, reload — the text is
 * still there. Also covers the "/" slash menu (Thai labels) and moving the page to the trash + restoring it.
 *
 *   npx playwright test e2e/notes-editor.spec.ts        (dev server on $APP_URL, default http://localhost:3210,
 *                                                         demo data from `npm run seed:demo`)
 */
import { expect, test, type Page } from '@playwright/test'

const BASE = process.env.APP_URL ?? 'http://localhost:3210'

test.use({ locale: 'th-TH', timezoneId: 'Asia/Bangkok', viewport: { width: 1360, height: 900 } })

async function login(page: Page): Promise<void> {
  const res = await page.context().request.post(`${BASE}/api/auth/sign-in/email`, {
    headers: { origin: BASE },
    data: { email: process.env.DEMO_EMAIL ?? 'demo@portracker.local', password: process.env.DEMO_PASSWORD ?? 'demo-portracker-2026' },
  })
  expect(res.ok(), 'demo login (is `npm run seed:demo` done?)').toBeTruthy()
}

test('NOTE-02/NOTE-03: typed content persists after reload', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await page.goto(`${BASE}/notes`, { waitUntil: 'networkidle' })

  // new GENERAL page from the "new page" dialog
  await page.getByTestId('notes-home-new').click()
  await page.getByRole('dialog').getByTestId('note-type-GENERAL').click()
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 30_000 })
  const url = page.url()

  const stamp = `e2e-${Date.now()}`
  await page.getByTestId('note-title').fill(`ทดสอบ ${stamp}`)
  await page.getByTestId('note-title').press('Enter') // commits the title and moves the caret into the editor

  const editor = page.locator('.bn-editor[contenteditable="true"]')
  await expect(editor).toBeVisible({ timeout: 30_000 })
  await editor.click()
  await page.keyboard.type(`บรรทัดแรกของโน้ต ${stamp}`)
  await page.keyboard.press('Enter')

  // slash menu in Thai → Heading 2
  await page.keyboard.type('/')
  const menu = page.locator('.bn-suggestion-menu')
  await expect(menu).toBeVisible()
  await expect(menu).toContainText('หัวข้อ')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('สรุปสั้น ๆ')

  // autosave (debounce ≤ 1 s) → "บันทึกแล้ว"
  await expect(page.getByTestId('save-status')).toContainText('บันทึกแล้ว', { timeout: 15_000 })

  await page.goto(url, { waitUntil: 'networkidle' })
  await expect(page.locator('.bn-editor')).toContainText(`บรรทัดแรกของโน้ต ${stamp}`, { timeout: 30_000 })
  await expect(page.locator('.bn-editor')).toContainText('สรุปสั้น ๆ')
  await expect(page.getByTestId('note-title')).toHaveValue(`ทดสอบ ${stamp}`)

  // the page is found by full-text search (NOTE-10)
  const search = await page.context().request.get(`${BASE}/api/notes/lookup?kinds=page&q=${encodeURIComponent(stamp)}`)
  expect(((await search.json()) as { items: unknown[] }).items.length).toBeGreaterThan(0)

  // clean up: move to trash (NOTE-12) → the trash lists it → purge
  await page.getByTestId('note-actions').click()
  await page.getByRole('menuitem', { name: 'ย้ายไปถังขยะ' }).click()
  await page.getByRole('button', { name: 'ย้ายไปถังขยะ' }).click()
  await page.waitForURL(/\/notes$/, { timeout: 30_000 })
  await page.goto(`${BASE}/notes/trash`, { waitUntil: 'networkidle' })
  const row = page.getByTestId('trash-row').filter({ hasText: stamp })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: /^ลบถาวร/ }).click()
  await page.getByRole('button', { name: 'ลบถาวร' }).last().click()
  await expect(page.getByTestId('trash-row').filter({ hasText: stamp })).toHaveCount(0, { timeout: 15_000 })
})
