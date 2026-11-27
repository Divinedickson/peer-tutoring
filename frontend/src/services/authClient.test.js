import test from 'node:test'
import { setImmediate } from 'node:timers'
import assert from 'node:assert/strict'
import { accountInitials, accountName, AuthError, createAuthClient } from './authClient.js'

const account = { id: 7, email: 'learner@example.test', first_name: 'Test', last_name: 'Learner', email_verified: true }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const jwt = (now) => `header.${btoa(JSON.stringify({ exp: Math.floor(now / 1000) + 300 }))}.signature`

function fixture(overrides = {}) {
  let time = 1800000000000
  const state = { signedIn: false, csrf: '', csrfCount: 0, calls: [], user: account, fail: false, badCredentials: false, csrfReject: 0, ...overrides }
  const fetchImpl = async (url, options) => {
    assert.equal(options.referrerPolicy, 'same-origin')
    state.calls.push({ url, method: options.method, credentials: options.credentials, mode: options.mode, cache: options.cache, redirect: options.redirect })
    if (state.fail) throw new TypeError('A private internal connection detail')
    if (url.endsWith('/csrf/')) { state.csrf = `csrf-${++state.csrfCount}`; return json({ csrfToken: state.csrf }) }
    if (options.method === 'POST') {
      if (state.csrfReject-- > 0 || options.headers['X-CSRFToken'] !== state.csrf) return json({ detail: 'CSRF validation failed.' }, 403)
    }
    if (url.endsWith('/login/')) {
      state.loginBody = JSON.parse(options.body)
      if (state.badCredentials) return json({ detail: 'Invalid login credentials.' }, 401)
      state.signedIn = true; state.csrf = 'rotated-after-login'
      return json({ access: jwt(time), user: state.user })
    }
    if (url.endsWith('/refresh/')) {
      if (state.beforeRefresh) await state.beforeRefresh()
      return state.signedIn ? json({ access: jwt(time) }) : json({ detail: 'Invalid refresh credentials.' }, 401)
    }
    if (url.endsWith('/me/')) {
      assert.match(options.headers.Authorization, /^Bearer /)
      return state.signedIn ? json(state.user) : json({ detail: 'Invalid authentication credentials.' }, 401)
    }
    if (url.endsWith('/logout/')) { state.signedIn = false; return new Response(null, { status: 204 }) }
    throw new Error('Unexpected endpoint')
  }
  const events = []
  const client = createAuthClient({ fetchImpl, now: () => time, cookieLock: (task) => task(), onAccountChange: (type) => events.push(type) })
  return { client, state, events, advance: (milliseconds) => { time += milliseconds } }
}

test('sign-in follows the Django CSRF contract and preserves password characters', async () => {
  const { client, state, events } = fixture()
  await client.signIn(' learner@example.test ', ' test password with spaces ')
  assert.deepEqual(state.loginBody, { email: 'learner@example.test', password: ' test password with spaces ' })
  assert.deepEqual(state.calls.map((call) => call.url), ['/api/accounts/csrf/', '/api/accounts/login/'])
  assert(state.calls.every((call) => call.credentials === 'same-origin' && call.mode === 'same-origin' && call.cache === 'no-store' && call.redirect === 'error'))
  assert.equal(client.getSnapshot().phase, 'authenticated')
  assert.deepEqual(client.getSnapshot().user, account)
  assert.deepEqual(events, ['signed-in'])
  const serialized = JSON.stringify(client.getSnapshot())
  assert(!serialized.includes('signature') && !serialized.includes('password'))
})

test('logout gets a fresh CSRF token after login rotates the cookie', async () => {
  const { client, state, events } = fixture()
  await client.signIn(account.email, 'test-only')
  assert.equal(await client.signOut(), true)
  assert.equal(state.csrfCount, 2)
  assert.equal(client.getSnapshot().phase, 'anonymous')
  assert.equal(client.getSnapshot().user, null)
  assert.deepEqual(events, ['signed-in', 'signed-out'])
})

test('startup restores identity through refresh and me, sharing one restore under Strict Mode', async () => {
  const { client, state } = fixture({ signedIn: true })
  const first = client.initialize()
  assert.equal(first, client.initialize())
  await Promise.all([first, client.restore()])
  assert.deepEqual(state.calls.map((call) => call.url), ['/api/accounts/csrf/', '/api/accounts/refresh/', '/api/accounts/me/'])
  assert.deepEqual(client.getSnapshot().user, account)
})

test('an absent or expired refresh cookie means signed out, not a connection error', async () => {
  const { client } = fixture()
  await client.initialize()
  assert.equal(client.getSnapshot().phase, 'anonymous')
  assert.equal(client.getSnapshot().restoreError, '')
})

test('private-window startup, login, restoration and logout override the page referrer policy', async () => {
  const { client, state } = fixture()
  await client.initialize()
  assert.equal(client.getSnapshot().phase, 'anonymous')
  await client.signIn(account.email, 'test-only')
  await client.restore()
  assert.equal(client.getSnapshot().phase, 'authenticated')
  await client.signOut()
  assert.equal(client.getSnapshot().phase, 'anonymous')
  for (const action of ['csrf', 'refresh', 'login', 'me', 'logout']) {
    assert.ok(state.calls.some(({ url }) => url.endsWith(`/${action}/`)))
  }
})

test('an unavailable service can recover without a fake account or leaked backend errors', async () => {
  const { client, state } = fixture({ fail: true })
  await client.initialize()
  assert.equal(client.getSnapshot().phase, 'unavailable')
  assert.equal(client.getSnapshot().user, null)
  assert(!client.getSnapshot().restoreError.includes('private'))
  state.fail = false
  await client.signIn(account.email, 'test-only')
  assert.equal(client.getSnapshot().phase, 'authenticated')
})

test('invalid login credentials cannot create an authenticated account', async () => {
  const { client } = fixture({ badCredentials: true })
  await assert.rejects(client.signIn(account.email, 'test-only'), (error) => error instanceof AuthError && error.code === 'credentials')
  assert.equal(client.getSnapshot().user, null)
})

test('a successful HTTP response still needs a real verified account and valid token expiry', async () => {
  const { client } = fixture({ user: { ...account, email_verified: false } })
  await assert.rejects(client.signIn(account.email, 'test-only'), { code: 'unavailable' })
  assert.equal(client.getSnapshot().phase, 'anonymous')
})

test('CSRF rejection retries once with a fresh token, never indefinitely', async () => {
  const first = fixture({ csrfReject: 1 })
  await first.client.signIn(account.email, 'test-only')
  assert.equal(first.state.csrfCount, 2)
  const second = fixture({ csrfReject: 3 })
  await assert.rejects(second.client.signIn(account.email, 'test-only'), { code: 'csrf' })
  assert.equal(second.state.csrfCount, 2)
})

test('near-expired access refreshes once for concurrent callers', async () => {
  const { client, state, advance } = fixture()
  await client.signIn(account.email, 'test-only')
  const original = await client.getAccessToken()
  advance(275000)
  const tokens = await Promise.all([client.getAccessToken(), client.getAccessToken(), client.getAccessToken()])
  assert(tokens.every((token) => token !== original && token === tokens[0]))
  assert.equal(state.calls.filter((call) => call.url.endsWith('/refresh/')).length, 1)
})

test('an older restoration cannot replace a newer explicit login', async () => {
  let release
  const pending = new Promise((resolve) => { release = resolve })
  const { client, state } = fixture({ signedIn: true, beforeRefresh: () => pending })
  const seen = []
  client.subscribe(() => { if (client.getSnapshot().user) seen.push(client.getSnapshot().user.id) })
  const restoring = client.initialize()
  const signingIn = client.signIn(account.email, 'test-only')
  state.user = { ...account, id: 8 }
  release()
  await Promise.all([restoring, signingIn])
  assert.deepEqual(seen, [8])
})

test('a failed logout remains explicit and does not claim the refresh cookie was revoked', async () => {
  const { client, state } = fixture()
  await client.signIn(account.email, 'test-only')
  state.fail = true
  assert.equal(await client.signOut(), false)
  assert.equal(client.getSnapshot().user.id, account.id)
  assert(client.getSnapshot().logoutError)
  assert.equal(client.getSnapshot().signingOut, false)
  state.fail = false
  assert.equal(await client.signOut(), true)
})

test('cross-tab account events clear stale identity without rebroadcasting credentials', async () => {
  const { client, state, events } = fixture()
  await client.signIn(account.email, 'test-only')
  await client.receiveAccountChange('signed-out')
  assert.equal(client.getSnapshot().user, null)
  state.user = { ...account, id: 9 }
  await client.receiveAccountChange('signed-in')
  assert.equal(client.getSnapshot().user.id, 9)
  assert.deepEqual(events, ['signed-in'])
})

test('timeouts and caller cancellation release the request without storing credentials', async () => {
  const fetchImpl = (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))
  const client = createAuthClient({ fetchImpl, timeoutMs: 5, cookieLock: (task) => task() })
  await assert.rejects(client.signIn(account.email, 'test-only'), { code: 'unavailable' })
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(client.signIn(account.email, 'test-only', { signal: controller.signal }), { code: 'aborted' })
  assert.equal(client.getSnapshot().user, null)
})

test('HTML error pages and malformed login responses are never displayed as API details', async () => {
  for (const response of [new Response('<h1>private server detail</h1>', { status: 500 }), json({ csrfToken: 'token' })]) {
    const client = createAuthClient({ fetchImpl: async () => response.clone(), cookieLock: (task) => task() })
    await assert.rejects(client.signIn(account.email, 'test-only'), (error) => error.code === 'unavailable' && !error.message.includes('private'))
  }
})

test('header identity comes from the returned account, including empty names', () => {
  assert.equal(accountName(account), 'Test Learner')
  assert.equal(accountInitials(account), 'TL')
  assert.equal(accountName({ email: 'person@example.test' }), 'person@example.test')
  assert.equal(accountInitials({ email: 'person@example.test' }), 'PE')
})


test('account deletion sends only password and confirmation, deduplicates, clears auth after success', async () => {
  let resolveDeletion
  let deletes = 0
  const events = []
  const now = 1800000000000
  const client = createAuthClient({ now: () => now, cookieLock: (task) => task(), onAccountChange: (type) => events.push(type), fetchImpl: async (path, options) => {
    if (path.endsWith('/csrf/')) return json({ csrfToken: 'test-csrf' })
    if (path.endsWith('/login/')) return json({ access: jwt(now), user: account })
    assert.equal(path, '/api/accounts/delete/')
    assert.match(options.headers.Authorization, /^Bearer /)
    assert.deepEqual(JSON.parse(options.body), { password: ' exact password ', confirm: true })
    deletes++
    return new Promise((resolve) => { resolveDeletion = resolve })
  } })
  await client.signIn('test@example.com', 'test')
  const first = client.deleteAccount(7, ' exact password ', true)
  const second = client.deleteAccount(7, ' exact password ', true)
  assert.equal(first, second)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(client.getSnapshot().user.id, 7)
  resolveDeletion(new Response(null, { status: 204 }))
  assert.equal(await first, true)
  assert.equal(deletes, 1)
  assert.equal(client.getSnapshot().user, null)
  assert.equal(events.at(-1), 'signed-out')
})

test('failed deletion keeps sign-in and never accepts a different account or missing confirmation', async () => {
  const now = 1800000000000
  let deletes = 0
  const client = createAuthClient({ now: () => now, cookieLock: (task) => task(), fetchImpl: async (path) => {
    if (path.endsWith('/csrf/')) return json({ csrfToken: 'csrf' })
    if (path.endsWith('/login/')) return json({ access: jwt(now), user: account })
    deletes++
    return json({ password: ['Incorrect.'] }, 400)
  } })
  await client.signIn('test@example.com', 'test')
  await assert.rejects(client.deleteAccount(8, 'test', true), { code: 'validation' })
  await assert.rejects(client.deleteAccount(7, 'test', false), { code: 'validation' })
  await assert.rejects(client.deleteAccount(7, 'test', true), { code: 'validation' })
  assert.equal(deletes, 1)
  assert.equal(client.getSnapshot().user.id, 7)
})

test('late deletion response cannot clear a switched account or report success for it', async () => {
  const now = 1800000000000
  let resolveDeletion
  const client = createAuthClient({ now: () => now, cookieLock: (task) => task(), fetchImpl: async (path) => {
    if (path.endsWith('/csrf/')) return json({ csrfToken: 'csrf' })
    if (path.endsWith('/login/')) return json({ access: jwt(now), user: account })
    return new Promise((resolve) => { resolveDeletion = resolve })
  } })
  await client.signIn('test@example.com', 'test')
  const pending = client.deleteAccount(7, 'test', true)
  await new Promise((resolve) => setImmediate(resolve))
  await client.receiveAccountChange('signed-out')
  resolveDeletion(new Response(null, { status: 204 }))
  assert.equal(await pending, false)
})
