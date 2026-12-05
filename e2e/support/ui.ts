/** Small UI helpers shared by the specs. */
import { expect, type Page } from '@playwright/test'

/** Next.js dev error overlay / issues badge (rendered in the `nextjs-portal` shadow root, which CSS locators pierce). */
export async function expectNoNextError(page: Page): Promise<void> {
  await expect(page.locator('[data-nextjs-dialog], [data-nextjs-dialog-overlay]'), 'Next.js error overlay').toHaveCount(0)
  await expect(page.locator('html#__next_error__'), 'Next.js error page').toHaveCount(0)
}

/** Collects uncaught page errors; call `.check()` at the end of a test. */
export function trackPageErrors(page: Page): { errors: string[]; check: () => void } {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`${e.name}: ${e.message}`))
  return {
    errors,
    check: () => expect(errors, 'uncaught page errors').toEqual([]),
  }
}

/** Waits for a sonner toast containing `text`. */
export async function expectToast(page: Page, text: string | RegExp): Promise<void> {
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: text }).first()).toBeVisible()
}

/** Unique, recognisable name for data a spec creates (and deletes). */
export function stamp(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}
