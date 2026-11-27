// Driven by Django's disposable PostgreSQL LiveServer test; no live accounts.
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(15000)
  await page.route('**/api/**', async (route) => {
    const original = new URL(route.request().url())
    const response = await route.fetch({ url: process.env.DJANGO_TEST_URL + original.pathname + original.search })
    await route.fulfill({ response })
  })
  const base = process.env.APP_URL || 'http://127.0.0.1:5178'
  await page.goto(base + '/forgot-password')
  await page.getByLabel('Account email').fill('browser-reset@example.com')
  const input = createInterface({ input: process.stdin })
  const linkPromise = once(input, 'line')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await page.getByText('If an account uses that email', { exact: false }).waitFor()
  console.log('RESET_EMAIL_READY')
  const [link] = await linkPromise
  input.close()
  console.log('LINK_RECEIVED')
  const path = new URL(link)
  await page.goto(base + path.pathname + path.search)
  await page.getByLabel('New password', { exact: true }).fill('Browser-changed-582!')
  await page.getByLabel('Confirm new password', { exact: true }).fill('Browser-changed-582!')
  await page.getByRole('button', { name: 'Save new password' }).click()
  await page.getByText('Your password has been reset.', { exact: false }).waitFor()
  assert.equal(await page.locator('.workspace-bar').count(), 0)
  console.log('PASSWORD_SAVED')
  await page.getByRole('link', { name: 'Sign in', exact: true }).last().click()
  await page.getByLabel('Email address', { exact: true }).fill('browser-reset@example.com')
  await page.getByLabel('Password', { exact: true }).fill('Browser-changed-582!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL('**/tutors')
  console.log('PASS real Django reset and new-password browser sign-in')
} finally { await browser.close() }
