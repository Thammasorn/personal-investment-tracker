/**
 * NOTE-17 e2e: insert a database with "/ฐานข้อมูล", name it, type a row title in the table, reload (it persists),
 * open the row in the side panel and write its body, then switch to the board and calendar views. Cleans up by
 * moving the page to the trash and purging it.
 *
 *   npx playwright test --project desktop e2e/notes-database.spec.ts
 */
import { expect, test } from '@playwright/test'

test('NOTE-17: a database in a page — table, row panel body, board and calendar', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/notes', { waitUntil: 'networkidle' })
  await page.getByTestId('notes-home-new').click()
  await page.getByRole('dialog').getByTestId('note-type-GENERAL').click()
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 30_000 })
  const url = page.url()
  const stamp = `e2e-db-${Date.now()}`
  await page.getByTestId('note-title').fill(stamp)
  await page.getByTestId('note-title').press('Enter')

  // "/ฐานข้อมูล" → "ฐานข้อมูล – ตาราง"
  const editor = page.locator('.bn-editor[contenteditable="true"]').first()
  await expect(editor).toBeVisible({ timeout: 30_000 })
  await editor.click()
  await page.keyboard.type('/ฐานข้อมูล')
  const menu = page.locator('.bn-suggestion-menu')
  await expect(menu).toContainText('ฐานข้อมูล – ตาราง')
  await menu.getByText('ฐานข้อมูล – ตาราง').click()

  const block = page.getByTestId('db-block').first()
  await expect(block.getByTestId('db-table')).toBeVisible({ timeout: 30_000 })
  // the new database focuses its title
  const title = block.getByTestId('db-title')
  await expect(title).toBeFocused()
  await title.fill('รายการทดสอบ')
  await title.press('Enter')

  // type a row title: a click on the title cell opens its editor, Enter commits
  const firstRow = block.locator('[role="row"][data-row-id]').first()
  await firstRow.locator('.dbt-titleText').click()
  await expect(page.getByTestId('db-cell-editor')).toBeVisible()
  await page.keyboard.type('แถวแรก NVDA')
  await page.keyboard.press('Enter')
  await expect(firstRow).toContainText('แถวแรก NVDA')

  // the page content (database block) autosaves; the row is saved through its own action
  await expect(page.getByTestId('save-status')).toContainText('บันทึกแล้ว', { timeout: 15_000 })
  await page.waitForTimeout(1500)
  await page.goto(url, { waitUntil: 'networkidle' })
  const again = page.getByTestId('db-block').first()
  await expect(again.getByTestId('db-title')).toHaveValue('รายการทดสอบ', { timeout: 30_000 })
  await expect(again.locator('[role="row"][data-row-id]').first()).toContainText('แถวแรก NVDA')

  // open the row in the side panel and write its body
  await again.locator('[role="row"][data-row-id]').first().hover()
  await again.getByTestId('db-open-row').first().click()
  const panel = page.getByTestId('db-row-panel')
  await expect(panel).toBeVisible()
  const body = panel.locator('.bn-editor[contenteditable="true"]')
  await expect(body).toBeVisible({ timeout: 30_000 })
  await body.click()
  await page.keyboard.type('เหตุผลที่สนใจ')
  await expect(panel).toContainText('บันทึกแล้ว', { timeout: 15_000 })
  await panel.getByRole('button', { name: 'ปิด', exact: true }).click()
  await expect(panel).toBeHidden()

  // board and calendar views
  await again.getByTestId('db-add-view').click()
  await page.getByRole('menuitem', { name: 'บอร์ด' }).click()
  await expect(again.getByTestId('db-kanban')).toContainText('แถวแรก NVDA')
  await again.getByTestId('db-add-view').click()
  await page.getByRole('menuitem', { name: 'ปฏิทิน' }).click()
  await expect(again.getByTestId('db-calendar')).toBeVisible()

  // clean up: trash + purge
  await page.getByTestId('note-actions').click()
  await page.getByRole('menuitem', { name: 'ย้ายไปถังขยะ' }).click()
  await page.getByRole('button', { name: 'ย้ายไปถังขยะ' }).click()
  await page.waitForURL(/\/notes$/, { timeout: 30_000 })
  await page.goto('/notes/trash', { waitUntil: 'networkidle' })
  const trashRow = page.getByTestId('trash-row').filter({ hasText: stamp })
  await trashRow.getByRole('button', { name: /^ลบถาวร/ }).click()
  await page.getByRole('button', { name: /ลบถาวร/ }).last().click()
  await expect(page.getByTestId('trash-row').filter({ hasText: stamp })).toHaveCount(0)
})
