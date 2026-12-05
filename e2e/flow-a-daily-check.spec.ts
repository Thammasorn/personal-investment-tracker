/**
 * Flow A — daily check (requirements §5): DASH-01 total, DASH-02 portfolio cards with their traffic
 * light, DASH-03 "สิ่งที่ต้องทำวันนี้", DASH-08 privacy mode, and one inbox item opened from the
 * dashboard → เลื่อน (snooze) → seen under "เลื่อนไว้" → reopened (state restored).
 */
import { expect, test } from '@playwright/test'
import { dashboardMessages } from '@/modules/dashboard/messages'
import { actionStatus, closeDb, reopenAction } from './support/db'
import { expectNoNextError, expectToast, trackPageErrors } from './support/ui'

const t = dashboardMessages.th
/** BR-05 labels of <StatusChip> (src/ui/Chips.tsx) */
const STATUS_LABELS = /ตามแผน|ควรดู|ต้องตัดสินใจ/

test.afterAll(closeDb)

test('DASH-01/DASH-02/DASH-03: dashboard shows the total, portfolio traffic lights and today’s to-dos', async ({ page }) => {
  const errors = trackPageErrors(page)
  await page.goto('/')
  await expect(page.getByTestId('dashboard')).toBeVisible()
  await expectNoNextError(page)

  // DASH-01 — headline net worth in baht, plus today / MTD / YTD tiles
  const hero = page.getByTestId('hero-card')
  await expect(hero).toContainText(t.hero.title)
  await expect(hero.locator('.tnum').first()).toHaveText(/^−?฿[\d,]+(\.\d+)?$/)
  await expect(hero).toContainText(t.hero.mtd)
  await expect(hero).toContainText(t.hero.ytd)

  // DASH-02 — one card per portfolio, each with a status chip
  await expect(page.getByRole('heading', { name: t.portfolios.title })).toBeVisible()
  const cards = page.getByTestId('portfolio-card')
  await expect(cards.first()).toBeVisible()
  const n = await cards.count()
  expect(n).toBeGreaterThan(1)
  for (let i = 0; i < n; i++) await expect(cards.nth(i)).toContainText(STATUS_LABELS)

  // DASH-03 — the to-do card lists the open action items (the demo data has several)
  const todo = page.locator('#todo')
  await expect(todo).toContainText(t.todo.title)
  await expect(todo.getByTestId('action-row').first()).toBeVisible()
  errors.check()
})

test('DASH-08: privacy toggle masks every amount with •••• and back', async ({ page }) => {
  await page.goto('/')
  const total = page.getByTestId('hero-card').locator('.tnum').first()
  await expect(total).toHaveText(/฿/)
  const firstCardAmount = page.getByTestId('portfolio-card').first().locator('.tnum').first()
  await expect(firstCardAmount).toHaveText(/฿/)

  await page.getByTestId('privacy-toggle').click()
  await expect(total).toHaveText('••••')
  await expect(firstCardAmount).toHaveText('••••')
  await expect(page.locator('html')).toHaveClass(/pt-privacy/)

  // remembered across a reload (cookie)
  await page.reload()
  await expect(page.getByTestId('hero-card').locator('.tnum').first()).toHaveText('••••')

  await page.getByTestId('privacy-toggle').click()
  await expect(page.getByTestId('hero-card').locator('.tnum').first()).toHaveText(/฿[\d,]+/)
  await expect(page.locator('html')).not.toHaveClass(/pt-privacy/)
})

test('DASH-03 / Flow A: open an inbox item from the dashboard, snooze it, find it under เลื่อนไว้, reopen it', async ({ page }) => {
  const errors = trackPageErrors(page)
  await page.goto('/')
  const row = page.locator('#todo').getByTestId('action-row').first()
  await expect(row).toBeVisible()
  const href = (await row.getAttribute('href')) ?? ''
  const id = new URL(href, 'http://x').searchParams.get('action')
  expect(id, 'action-row links to /inbox?action=<id>').toMatch(/^[0-9a-f-]{36}$/)
  expect(await actionStatus(id!)).toBe('OPEN')

  try {
    await row.click()
    await page.waitForURL(/\/inbox\?action=/)
    const detail = page.getByTestId('action-detail')
    await expect(detail).toBeVisible()
    await expect(detail.getByTestId('decision-bar')).toBeVisible()

    // เลื่อน → 1 สัปดาห์
    await detail.getByTestId('decide-snooze').click()
    await expect(page.getByTestId('snooze-WEEK')).toContainText(t.inbox.decide.snoozePreset.WEEK)
    await page.getByTestId('snooze-WEEK').click()
    await expectToast(page, t.inbox.toast.SNOOZE('').trim())
    await expect(page.getByTestId('action-detail')).toBeHidden()
    await expect.poll(() => actionStatus(id!)).toBe('SNOOZED')

    // it now lives under the "เลื่อนไว้" tab
    await page.getByTestId('inbox-tab-snoozed').click()
    const card = page.locator(`[data-testid="inbox-card"][data-action-id="${id}"]`)
    await expect(card).toBeVisible()
    await expect(card).toContainText(t.inbox.status.SNOOZED)

    // reopen ("นำกลับมาทำตอนนี้") → back to OPEN under "ต้องทำ"
    await card.click()
    await expect(page.getByTestId('action-detail')).toBeVisible()
    await page.getByTestId('decide-unsnooze').click()
    await expectToast(page, t.inbox.toast.REOPEN)
    await expect.poll(() => actionStatus(id!)).toBe('OPEN')
    await page.getByTestId('inbox-tab-todo').click()
    await expect(page.locator(`[data-testid="inbox-card"][data-action-id="${id}"]`)).toBeVisible()
    await expectNoNextError(page)
    errors.check()
  } finally {
    await reopenAction(id!)
  }
})
