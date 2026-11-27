// Run against Vite: PLAYWRIGHT_MODULE may point to an existing Playwright installation.
import assert from 'node:assert/strict'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  for (const [width, approved] of [[1280, false], [390, false], [1280, true], [390, true]]) {
    const context = await browser.newContext({ viewport: { width, height: 850 } })
    const page = await context.newPage()
    const keyWarnings = []
    page.on('console', (message) => { if (/same key|unique.*key/i.test(message.text())) keyWarnings.push(message.text()) })
    let signedIn = false
    let resetPayload
    const user = { id: 1, email: 'fixture@example.com', first_name: 'Test', last_name: 'Student', email_verified: true }
    const access = `fixture.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.fixture`
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      let status = 200, data = []
      if (path.endsWith('/password-reset/confirm/')) { resetPayload = route.request().postDataJSON(); data = { detail: 'Your password has been reset. Sign in with your new password.' } }
      else if (path.endsWith('/password-reset/')) data = { detail: 'If an account uses that email, we will send a password reset link.' }
      else if (path.endsWith('/csrf/')) data = { csrfToken: 'fixture' }
      else if (path.endsWith('/login/')) { signedIn = true; data = { user, access } }
      else if (path.endsWith('/refresh/')) { await new Promise((resolve) => setTimeout(resolve, 250)); status = signedIn ? 200 : 401; data = { access } }
      else if (path.endsWith('/me/')) data = user
      else if (path.endsWith('/logout/')) { signedIn = false; status = 204; data = undefined }
      else if (path.endsWith('/membership/')) data = { university: 1 }
      else if (path.endsWith('/courses/')) data = [{ id: 1, university: 1, university_name: 'Fixture University', code: 'TEST101', title: 'Test course' }]
      else if (path.endsWith('/applications/')) data = approved ? [{ id: 1, course: 1, status: 'approved', grade: 'A', supporting_explanation: 'Fixture', review_note: '', submitted_at: '2026-01-01T00:00:00Z', reviewed_at: '2026-01-02T00:00:00Z' }] : []
      await route.fulfill({ status, contentType: 'application/json', body: data === undefined ? undefined : JSON.stringify(data) })
    })
    await page.goto((process.env.APP_URL || 'http://127.0.0.1:5178') + '/courses')
    await page.getByRole('heading', { name: /courses/i }).waitFor()
    assert.equal(await page.locator('.workspace-bar').count(), 0)
    await page.getByRole('link', { name: 'Sign in', exact: true }).first().click()
    await page.getByLabel('Email address', { exact: true }).fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill('fixture-only')
    assert.equal(await page.getByText('Back to where you left off').count(), 0)
    assert.equal(await page.getByRole('link', { name: 'Forgot password?' }).count(), 1)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL('**/courses')
    await page.locator('.workspace-bar').first().waitFor()
    await page.waitForTimeout(350)
    assert.equal(await page.locator('.workspace-bar').count(), 1, 'one workspace immediately after sign-in without reload')
    assert.equal(await page.getByRole('link', { name: 'Learning', exact: true }).getAttribute('aria-current'), 'page')
    assert.equal(keyWarnings.length, 0, 'no duplicate sibling keys during sign-in transition')
    if (process.env.WORKSPACE_ONLY) { await context.close(); break }
    await page.reload()
    assert.equal(await page.locator('.workspace-bar').count(), 0, 'hidden during restoration')
    await page.locator('.workspace-bar').waitFor()
    assert.equal(await page.locator('.workspace-bar').count(), 1)
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Account menu', exact: true }).click()
    await page.getByRole('link', { name: 'Account Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Delete account', exact: true }).click()
    assert.equal(await page.getByLabel('Current password', { exact: true }).count(), 1)
    assert.equal(await page.getByRole('button', { name: 'Permanently delete account' }).isDisabled(), true)
    await page.goto((process.env.APP_URL || 'http://127.0.0.1:5178') + '/forgot-password')
    await page.getByLabel('Account email').fill(user.email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await page.getByText('If an account uses that email', { exact: false }).waitFor()
    assert.equal(await page.locator('.workspace-bar').count(), 0)
    await page.goto((process.env.APP_URL || 'http://127.0.0.1:5178') + '/reset-password?uid=fixture&token=fixture-reset')
    await page.getByLabel('New password', { exact: true }).fill('fixture-new-password')
    await page.getByLabel('Confirm new password', { exact: true }).fill('fixture-new-password')
    await page.getByRole('button', { name: 'Save new password' }).click()
    await page.getByText('Your password has been reset.', { exact: false }).waitFor()
    assert.equal(resetPayload.uid, 'fixture')
    assert.equal(resetPayload.token, 'fixture-reset')
    assert.equal(await page.locator('.workspace-bar').count(), 0)
    await context.close()
    console.log(`PASS ${width}px ${approved ? 'tutor' : 'student'}: sign-in return, single workspace, restoration, account settings`)
  }
} finally { await browser.close() }
