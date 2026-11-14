import test from 'node:test'
import assert from 'node:assert/strict'
import { createTutorSessionHistory } from './tutorSessionHistory.js'
import { createTutoringApi } from './tutoringApi.js'
import { createAuthClient } from './authClient.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'
import { navigationHref, parseNavigation, safeSignInReturn } from '../utils/navigation.js'

const session = { id: 3, course_code: 'TEST101', course_title: 'Test course', topic: 'Review', session_type: 'group',
  start_at: '2020-01-05T04:30:00Z', end_at: '2020-01-05T05:30:00Z', status: 'scheduled' }
const sessions = [session, { ...session, id: 2, status: 'expired' }, { ...session, id: 1, status: 'cancelled' }]
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
function deferred() {
  let resolve
  const promise = new Promise((yes) => { resolve = yes })
  return { promise, resolve }
}

test('tutor history uses only authenticated sessions/mine and preserves all server statuses and old records', async () => {
  const calls = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push(path)
    assert.equal(options.method, 'GET')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.body, undefined)
    return json(sessions)
  } })
  const result = await api.mySessions(7)
  assert.deepEqual(calls, ['/api/tutoring/sessions/mine/'])
  assert.deepEqual(result, sessions)
  assert.equal(result[0].status, 'scheduled') // An old start does not mean expired.
  assert.equal(result[1].id, 2)
  assert.equal(result[1].status, 'expired')
  assert.equal(result[2].status, 'cancelled')
})

test('empty tutor history is empty and malformed results produce controlled errors instead of preview data', async () => {
  assert.deepEqual(await createTutoringApi({ auth, fetchImpl: async () => json([]) }).mySessions(7), [])
  for (const data of [{ results: [] }, [null], [{ ...session, id: 'sample' }], [{ ...session, status: 'completed' }], [{ ...session, start_at: '2027-01-01T10:00' }]]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => json(data) }).mySessions(7), { code: 'contract' })
  }
})

test('history keeps only displayed fields and uses server start/end instants in the selected browser timezone', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async () => json([{ ...session, meeting_url: 'private-field', capacity: 4, tutor: 7 }]) })
  const [row] = await api.mySessions(7)
  assert.deepEqual(row, session)
  assert.equal(formatLiveSessionTime(row.start_at, 'America/New_York'), 'Jan 4, 2020, 11:30 PM')
  assert.equal(formatLiveSessionTime(row.end_at, 'America/New_York'), 'Jan 5, 2020, 12:30 AM')
})

test('expired sign-in, permission and unavailable errors are distinguished for owner history', async () => {
  for (const [status, code] of [[401, 'signin'], [403, 'permission'], [503, 'unavailable']]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => json({ detail: 'Unavailable' }, status) }).mySessions(7), { code })
  }
  await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => new Response('<html>internal detail</html>', { status: 500 }) }).mySessions(7), { code: 'unavailable' })
  await assert.rejects(createTutoringApi({ auth: { ...auth, getAccessToken: async () => { throw Object.assign(new Error(), { code: 'expired' }) } } }).mySessions(7), { code: 'signin' })
})

test('account changes during token refresh or response arrival cannot load another account history', async () => {
  let id = 7, calls = 0
  const api = createTutoringApi({ auth: {
    getSnapshot: () => ({ user: { id } }), getAccessToken: async () => { id = 8; return 'test-access' },
  }, fetchImpl: async () => { calls++; return json(sessions) } })
  await assert.rejects(api.mySessions(7), { code: 'signin' })
  assert.equal(calls, 0)
  id = 7
  const late = createTutoringApi({ auth: { ...auth, getSnapshot: () => ({ user: { id } }) }, fetchImpl: async () => {
    id = 8
    return json(sessions)
  } })
  await assert.rejects(late.mySessions(7), { code: 'signin' })
})

test('fresh auth clients restore sign-in before owner history loads, including repeated page loads', async () => {
  for (let load = 0; load < 2; load++) {
    const calls = [], now = 1800000000000
    const access = `header.${btoa(JSON.stringify({ exp: now / 1000 + 300 }))}.signature`
    const fetchImpl = async (path, options) => {
      calls.push(path)
      if (path === '/api/accounts/csrf/') return json({ csrfToken: 'test-csrf' })
      if (path === '/api/accounts/refresh/') return json({ access })
      if (path === '/api/accounts/me/') return json({ id: 7, email: 'tutor@example.test', email_verified: true })
      assert.equal(path, '/api/tutoring/sessions/mine/')
      assert.equal(options.headers.Authorization, `Bearer ${access}`)
      return json(sessions)
    }
    const client = createAuthClient({ fetchImpl, now: () => now, cookieLock: (task) => task(), onAccountChange: () => {} })
    assert.equal(client.getSnapshot().user, null)
    await client.initialize()
    const history = createTutorSessionHistory(client.getSnapshot().user.id, createTutoringApi({ auth: client, fetchImpl }))
    await history.start()
    assert.deepEqual(history.getSnapshot().sessions, sessions)
    assert.deepEqual(calls, ['/api/accounts/csrf/', '/api/accounts/refresh/', '/api/accounts/me/', '/api/tutoring/sessions/mine/'])
    history.stop()
  }
})

test('refresh clears old records, honors new server status, and removes stale data on failure', async () => {
  let count = 0
  const next = deferred(), failure = new Error('Offline')
  const history = createTutorSessionHistory(7, { mySessions: async () => {
    count++
    if (count === 1) return [session]
    if (count === 2) return next.promise
    if (count === 3) throw failure
    return []
  } })
  await history.start()
  const refresh = history.refresh()
  assert.equal(history.getSnapshot().phase, 'loading')
  assert.deepEqual(history.getSnapshot().sessions, [])
  next.resolve([{ ...session, status: 'expired' }])
  await refresh
  assert.equal(history.getSnapshot().sessions[0].status, 'expired')
  await history.refresh()
  assert.equal(history.getSnapshot().phase, 'error')
  assert.equal(history.getSnapshot().error, failure)
  assert.deepEqual(history.getSnapshot().sessions, [])
  await history.refresh()
  assert.equal(history.getSnapshot().phase, 'ready')
  assert.equal(history.getSnapshot().error, null)
  assert.deepEqual(history.getSnapshot().sessions, [])
  history.stop()
})

test('sign-out/account teardown clears sessions and ignores pending previous-account replies', async () => {
  const next = deferred()
  let count = 0, signal
  const history = createTutorSessionHistory(7, { mySessions: async (id, incoming) => {
    assert.equal(id, 7)
    signal = incoming
    return ++count === 1 ? sessions : next.promise
  } })
  await history.start()
  const pending = history.refresh()
  history.stop()
  assert.equal(signal.aborted, true)
  next.resolve(sessions)
  await pending
  assert.deepEqual(history.getSnapshot().sessions, [])
  const other = createTutorSessionHistory(8, { mySessions: async (id) => { assert.equal(id, 8); return [] } })
  await other.start()
  assert.deepEqual(other.getSnapshot().sessions, [])
  other.stop()
})

test('Strict Mode restart and superseded requests ignore stale history', async () => {
  const first = deferred(), second = deferred()
  let count = 0
  const history = createTutorSessionHistory(7, { mySessions: async () => ++count === 1 ? first.promise : second.promise })
  const old = history.start()
  history.stop()
  const fresh = history.start()
  second.resolve(sessions)
  await fresh
  first.resolve([{ ...session, id: 99 }])
  await old
  assert.deepEqual(history.getSnapshot().sessions, sessions)
  history.stop()
})

test('live tutor route supports restoration and safe sign-in return while My Bookings stays intact', () => {
  assert.equal(parseNavigation('/my-sessions/').activePage, 'mySessions')
  assert.equal(navigationHref(parseNavigation('/my-sessions?examples=1&tutor=99')), '/my-sessions')
  assert.equal(safeSignInReturn('/my-sessions'), '/my-sessions')
  assert.equal(parseNavigation('/sign-in?next=%2Fmy-sessions').signInReturnTo, '/my-sessions')
  assert.equal(parseNavigation('/my-bookings').activePage, 'myBookings')
  assert.equal(navigationHref(parseNavigation('/my-bookings')), '/my-bookings')
  assert.equal(parseNavigation('/sessions').activePage, 'sessions')
})
