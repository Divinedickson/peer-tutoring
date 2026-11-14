import test from 'node:test'
import assert from 'node:assert/strict'
import { createBookingHistory } from './bookingHistory.js'
import { createTutoringApi } from './tutoringApi.js'
import { createAuthClient } from './authClient.js'
import { navigationHref, parseNavigation, safeSignInReturn } from '../utils/navigation.js'

const booking = { id: 2, session: 3, status: 'confirmed', session_status: 'scheduled', course_code: 'TEST101',
  course_title: 'Test course', topic: 'Practice', tutor_name: 'Test tutor', session_type: 'group',
  start_at: '2020-01-01T15:00:00Z', end_at: '2020-01-01T16:00:00Z' }
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('history uses only the authenticated mine endpoint and retains historical/cancelled statuses', async () => {
  const calls = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push(path)
    assert.equal(options.method, 'GET')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.body, undefined)
    return json([booking, { ...booking, id: 4, status: 'cancelled', session_status: 'cancelled' }])
  } })
  const history = await api.myBookings(7)
  assert.deepEqual(calls, ['/api/tutoring/bookings/mine/'])
  assert.deepEqual(history.map((row) => row.status), ['confirmed', 'cancelled'])
  assert.equal(history[0].start_at, booking.start_at)
  assert.equal(history[0].session_status, 'scheduled')
  assert.equal(history[1].session_status, 'cancelled')
})

test('meeting access comes only from the current history response, with no status or time inference', async () => {
  const link = 'https://meet.google.com/format-only'
  const api = createTutoringApi({ auth, fetchImpl: async () => json([
    { ...booking, meeting_url: link, email: 'unused', capacity: 4 },
    { ...booking, id: 4 }, // Even a confirmed booking may have no meeting access.
    { ...booking, id: 5, status: 'cancelled' },
  ]) })
  const rows = await api.myBookings(7)
  assert.equal(rows[0].meeting_url, link) // Past date alone must not hide supplied access.
  assert.equal(Object.hasOwn(rows[0], 'email'), false)
  assert.equal(Object.hasOwn(rows[0], 'capacity'), false)
  assert.equal(Object.hasOwn(rows[1], 'meeting_url'), false)
  assert.equal(Object.hasOwn(rows[2], 'meeting_url'), false)
})

test('unsafe or malformed URLs cannot become Join meeting links', async () => {
  for (const meeting_url of [undefined, null, '', 'javascript:alert(1)', '//example.test/meeting', 'http://example.test/meeting', 'https://user:pass@example.test/meeting']) {
    const api = createTutoringApi({ auth, fetchImpl: async () => json([{ ...booking, meeting_url }]) })
    const rows = await api.myBookings(7)
    assert.equal(Object.hasOwn(rows[0], 'meeting_url'), false)
  }
})

test('empty history stays empty and malformed responses are controlled errors', async () => {
  assert.deepEqual(await createTutoringApi({ auth, fetchImpl: async () => json([]) }).myBookings(7), [])
  for (const body of [{ results: [] }, [null], [{ ...booking, id: 'preview' }], [{ ...booking, start_at: 'invalid' }]]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => json(body) }).myBookings(7), { code: 'contract' })
  }
})

test('history handles expired sign-in, server permission errors and unavailable service', async () => {
  for (const [status, code] of [[401, 'signin'], [403, 'permission'], [503, 'unavailable']]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => json({ detail: 'Unavailable' }, status) }).myBookings(7), { code })
  }
  await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => new Response('<html>internal detail</html>', { status: 500 }) }).myBookings(7), { code: 'unavailable' })
})

test('late history responses are rejected when the authenticated identity has changed', async () => {
  let userId = 7
  const api = createTutoringApi({ auth: { ...auth, getSnapshot: () => ({ user: { id: userId } }) }, fetchImpl: async () => {
    userId = 8
    return json([booking])
  } })
  await assert.rejects(api.myBookings(7), { code: 'signin' })
})

test('a fresh auth client restores sign-in before loading the same saved booking on reload', async () => {
  // Exercise real auth-client orchestration with HTTP mocks, not live Django.
  for (let pageLoad = 0; pageLoad < 2; pageLoad++) {
    const calls = []
    const now = 1800000000000
    const access = `header.${btoa(JSON.stringify({ exp: now / 1000 + 300 }))}.signature`
    const fetchImpl = async (path, options) => {
      calls.push(path)
      if (path === '/api/accounts/csrf/') return json({ csrfToken: 'test-csrf' })
      if (path === '/api/accounts/refresh/') return json({ access })
      if (path === '/api/accounts/me/') return json({ id: 7, email: 'student@example.test', email_verified: true })
      assert.equal(path, '/api/tutoring/bookings/mine/')
      assert.equal(options.headers.Authorization, `Bearer ${access}`)
      return json([booking])
    }
    const client = createAuthClient({ fetchImpl, now: () => now, cookieLock: (task) => task(), onAccountChange: () => {} })
    assert.equal(client.getSnapshot().user, null)
    await client.initialize()
    const history = createBookingHistory(client.getSnapshot().user.id, createTutoringApi({ auth: client, fetchImpl }))
    await history.start()
    assert.equal(history.getSnapshot().bookings[0].id, 2)
    assert.equal(history.getSnapshot().bookings[0].status, 'confirmed')
    assert.deepEqual(calls, ['/api/accounts/csrf/', '/api/accounts/refresh/', '/api/accounts/me/', '/api/tutoring/bookings/mine/'])
    history.stop()
  }
})

test('history refresh removes stale meeting access and honors links omitted in the new response', async () => {
  const next = deferred()
  let count = 0
  const history = createBookingHistory(7, { myBookings: async () => ++count === 1 ? [{ ...booking, meeting_url: 'https://meet.google.com/format-only' }] : next.promise })
  await history.start()
  assert.ok(history.getSnapshot().bookings[0].meeting_url)
  const refresh = history.refresh()
  assert.deepEqual(history.getSnapshot().bookings, [])
  assert.equal(history.getSnapshot().phase, 'loading')
  next.resolve([booking])
  await refresh
  assert.equal(history.getSnapshot().bookings[0].meeting_url, undefined)
  history.stop()
})

test('failed refresh clears history and provides a recoverable error rather than an empty success', async () => {
  let count = 0
  const failure = new Error('Offline')
  const history = createBookingHistory(7, { myBookings: async () => { if (++count === 2) throw failure; return count === 1 ? [booking] : [] } })
  await history.start()
  await history.refresh()
  assert.equal(history.getSnapshot().phase, 'error')
  assert.equal(history.getSnapshot().error, failure)
  assert.deepEqual(history.getSnapshot().bookings, [])
  await history.refresh()
  assert.equal(history.getSnapshot().phase, 'ready')
  assert.equal(history.getSnapshot().error, null)
  assert.deepEqual(history.getSnapshot().bookings, [])
  history.stop()
})

test('account teardown clears history and ignores pending replies from the previous account', async () => {
  const pending = deferred()
  let signal, count = 0
  const old = createBookingHistory(7, { myBookings: async (_id, incoming) => {
    signal = incoming
    return ++count === 1 ? [booking] : pending.promise
  } })
  await old.start()
  const request = old.refresh()
  old.stop()
  assert.equal(signal.aborted, true)
  pending.resolve([booking])
  await request
  assert.deepEqual(old.getSnapshot().bookings, [])
  const current = createBookingHistory(8, { myBookings: async (id) => { assert.equal(id, 8); return [] } })
  await current.start()
  assert.deepEqual(current.getSnapshot().bookings, [])
  current.stop()
})

test('superseded requests and Strict Mode restarts cannot restore stale history', async () => {
  const first = deferred(), second = deferred()
  let count = 0
  const history = createBookingHistory(7, { myBookings: async () => ++count === 1 ? first.promise : second.promise })
  const old = history.start()
  history.stop()
  const current = history.start()
  second.resolve([booking])
  await current
  first.resolve([{ ...booking, id: 99 }])
  await old
  assert.equal(history.getSnapshot().bookings[0].id, 2)
  history.stop()
})

test('My Bookings has its own safe route, including sign-in return and no preview query state', () => {
  assert.equal(parseNavigation('/my-bookings').activePage, 'myBookings')
  assert.equal(navigationHref(parseNavigation('/my-bookings?examples=1&student=99')), '/my-bookings')
  assert.equal(safeSignInReturn('/my-bookings'), '/my-bookings')
  assert.equal(parseNavigation('/sign-in?next=%2Fmy-bookings').signInReturnTo, '/my-bookings')
  assert.equal(parseNavigation('/sessions').activePage, 'sessions')
})
